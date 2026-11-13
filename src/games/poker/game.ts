import type { GameEvent, PlayingCard } from "../../shared/types";
import { compareHands, evaluateBestHand } from "./hand-ranking";
import { createPokerDeck, shufflePokerDeck } from "./deck";
import type {
  PokerAction,
  PokerConfig,
  PokerLegalActions,
  PokerPlayer,
  PokerPlayerView,
  PokerState,
} from "./types";

function cloneState(state: PokerState): PokerState {
  return {
    ...state,
    players: state.players.map((player) => ({
      ...player,
      holeCards: player.holeCards.map((card) => ({ ...card })),
    })),
    board: state.board.map((card) => ({ ...card })),
    deck: state.deck.map((card) => ({ ...card })),
    pendingPlayerIds: [...state.pendingPlayerIds],
    actedAtBet: Object.fromEntries(
      Object.entries(state.actedAtBet).map(([id, acted]) => [id, { ...acted }]),
    ),
    winnerIds: [...state.winnerIds],
    winnings: state.winnings ? { ...state.winnings } : undefined,
    revealed: state.revealed
      ? Object.fromEntries(
          Object.entries(state.revealed).map(([id, entry]) => [
            id,
            { ...entry, holeCards: entry.holeCards.map((card) => ({ ...card })) },
          ]),
        )
      : undefined,
    leftPlayerIds: state.leftPlayerIds ? [...state.leftPlayerIds] : undefined,
  };
}

const HAND_NAMES: Record<string, string> = {
  highCard: "High card",
  onePair: "Pair",
  twoPair: "Two pair",
  threeOfAKind: "Three of a kind",
  straight: "Straight",
  flush: "Flush",
  fullHouse: "Full house",
  fourOfAKind: "Four of a kind",
  straightFlush: "Straight flush",
};

function handNameFor(cards: PlayingCard[]): string | undefined {
  if (cards.length < 5) return undefined;
  return HAND_NAMES[evaluateBestHand(cards).category];
}

function isInHand(player: PokerPlayer): boolean {
  return player.status === "active" || player.status === "allIn";
}

function canAct(player: PokerPlayer): boolean {
  return player.status === "active" && player.chips > 0;
}

function clockwiseIndices(
  players: PokerPlayer[],
  buttonIndex: number,
  predicate: (player: PokerPlayer) => boolean,
): number[] {
  const indices: number[] = [];

  for (let step = 1; step <= players.length; step += 1) {
    const index = (buttonIndex + step) % players.length;
    if (predicate(players[index])) indices.push(index);
  }

  return indices;
}

function orderedPlayerIds(
  state: PokerState,
  afterIndex: number,
  predicate: (player: PokerPlayer) => boolean,
): string[] {
  const ids: string[] = [];

  for (let step = 1; step <= state.players.length; step += 1) {
    const index = (afterIndex + step) % state.players.length;
    const player = state.players[index];
    if (predicate(player)) ids.push(player.id);
  }

  return ids;
}

function postBlind(player: PokerPlayer, requested: number): number {
  const paid = Math.min(player.chips, requested);
  player.chips -= paid;
  player.betThisStreet += paid;
  player.committedThisHand += paid;

  if (player.chips === 0) {
    player.status = "allIn";
  }

  return paid;
}

function drawCard(state: PokerState): PlayingCard | undefined {
  return state.deck.pop();
}

function dealBoardCard(state: PokerState): void {
  const card = drawCard(state);
  if (card) state.board.push(card);
}

function burnCard(state: PokerState): void {
  drawCard(state);
}

function awardUncontestedPot(
  state: PokerState,
  winner: PokerPlayer,
  events: GameEvent[],
): void {
  winner.chips += state.pot;
  state.winnings = { [winner.id]: state.pot };
  state.revealed = undefined;
  state.winnerIds = [winner.id];
  state.pot = 0;
  state.street = "showdown";
  state.pendingPlayerIds = [];
  state.message = `${winner.name} wins the pot; all other players folded.`;
  events.push({ type: "potAwarded", winnerIds: [...state.winnerIds] });
}

function awardShowdownPots(state: PokerState, events: GameEvent[]): void {
  const levels = [
    ...new Set(
      state.players
        .map((player) => player.committedThisHand)
        .filter((amount) => amount > 0),
    ),
  ].sort((a, b) => a - b);

  const winnings = new Map<string, number>();
  let previousLevel = 0;

  for (const level of levels) {
    const contributors = state.players.filter(
      (player) => player.committedThisHand >= level,
    );
    const amount = (level - previousLevel) * contributors.length;
    previousLevel = level;

    const eligible = contributors.filter(isInHand);
    if (amount <= 0 || eligible.length === 0) continue;

    const ranked = eligible
      .map((player) => ({
        player,
        hand: evaluateBestHand([...player.holeCards, ...state.board]),
      }))
      .sort((a, b) => compareHands(b.hand, a.hand));

    const bestHand = ranked[0].hand;
    const winners = ranked.filter(
      (entry) => compareHands(entry.hand, bestHand) === 0,
    );

    const share = Math.floor(amount / winners.length);
    let oddChips = amount - share * winners.length;

    for (const winner of winners) {
      winnings.set(
        winner.player.id,
        (winnings.get(winner.player.id) ?? 0) + share,
      );
    }

    // Award odd chips in order to the left of the dealer button.
    const winnerIds = new Set(winners.map((entry) => entry.player.id));
    const oddChipOrder = orderedPlayerIds(
      state,
      state.buttonIndex,
      (player) => winnerIds.has(player.id),
    );

    for (const id of oddChipOrder) {
      if (oddChips === 0) break;
      winnings.set(id, (winnings.get(id) ?? 0) + 1);
      oddChips -= 1;
    }
  }

  for (const player of state.players) {
    player.chips += winnings.get(player.id) ?? 0;
  }

  state.winnerIds = [...winnings.entries()]
    .filter(([, amount]) => amount > 0)
    .map(([id]) => id);
  state.winnings = Object.fromEntries(
    [...winnings.entries()].filter(([, amount]) => amount > 0),
  );
  state.revealed = Object.fromEntries(
    state.players.filter(isInHand).map((player) => [
      player.id,
      {
        holeCards: player.holeCards.map((card) => ({ ...card })),
        handName: handNameFor([...player.holeCards, ...state.board]) ?? "",
      },
    ]),
  );
  state.pot = 0;
  state.street = "showdown";
  state.pendingPlayerIds = [];
  state.message = "Showdown complete.";
  events.push({ type: "showdown", winnerIds: [...state.winnerIds] });
}

function resolveHand(state: PokerState, events: GameEvent[]): void {
  const contenders = state.players.filter(isInHand);

  if (contenders.length === 1) {
    awardUncontestedPot(state, contenders[0], events);
  } else {
    awardShowdownPots(state, events);
  }
}

function runOutBoard(state: PokerState, events: GameEvent[]): void {
  while (state.board.length < 5) {
    if (state.board.length === 0) {
      state.street = "preflop";
      burnCard(state);
      dealBoardCard(state);
      dealBoardCard(state);
      dealBoardCard(state);
      state.street = "flop";
      events.push({ type: "flopDealt" });
    } else if (state.board.length === 3) {
      burnCard(state);
      dealBoardCard(state);
      state.street = "turn";
      events.push({ type: "turnDealt" });
    } else if (state.board.length === 4) {
      burnCard(state);
      dealBoardCard(state);
      state.street = "river";
      events.push({ type: "riverDealt" });
    }
  }

  resolveHand(state, events);
}

function beginBettingStreet(
  state: PokerState,
  firstToActIndex: number | undefined,
): void {
  state.pendingPlayerIds = firstToActIndex === undefined
    ? []
    : orderedPlayerIds(
        state,
        firstToActIndex - 1,
        canAct,
      );

  if (firstToActIndex !== undefined && state.pendingPlayerIds.length > 0) {
    state.currentPlayerIndex = state.players.findIndex(
      (player) => player.id === state.pendingPlayerIds[0],
    );
  }

  state.actedAtBet = {};
}

function advanceStreet(state: PokerState, events: GameEvent[]): void {
  for (const player of state.players) {
    player.betThisStreet = 0;
  }

  state.currentBet = 0;
  state.lastFullRaiseSize = state.bigBlind;

  if (state.street === "preflop") {
    burnCard(state);
    dealBoardCard(state);
    dealBoardCard(state);
    dealBoardCard(state);
    state.street = "flop";
    events.push({ type: "flopDealt" });
  } else if (state.street === "flop") {
    burnCard(state);
    dealBoardCard(state);
    state.street = "turn";
    events.push({ type: "turnDealt" });
  } else if (state.street === "turn") {
    burnCard(state);
    dealBoardCard(state);
    state.street = "river";
    events.push({ type: "riverDealt" });
  } else {
    resolveHand(state, events);
    return;
  }

  const eligible = state.players.filter(canAct);

  if (eligible.length <= 1) {
    runOutBoard(state, events);
    return;
  }

  const firstToAct = clockwiseIndices(
    state.players,
    state.buttonIndex,
    canAct,
  )[0];

  beginBettingStreet(state, firstToAct);
}

function progressAfterAction(
  state: PokerState,
  lastActorIndex: number,
  events: GameEvent[],
): void {
  const contenders = state.players.filter(isInHand);

  if (contenders.length === 1) {
    awardUncontestedPot(state, contenders[0], events);
    return;
  }

  if (state.pendingPlayerIds.length === 0) {
    const owingPlayers = state.players.filter(
      (player) =>
        canAct(player) && player.betThisStreet < state.currentBet,
    );

    if (owingPlayers.length > 0) {
      state.pendingPlayerIds = orderedPlayerIds(
        state,
        lastActorIndex,
        (player) =>
          canAct(player) && player.betThisStreet < state.currentBet,
      );
    } else {
      advanceStreet(state, events);
      return;
    }
  }

  const nextId = state.pendingPlayerIds[0];

  if (nextId) {
    state.currentPlayerIndex = state.players.findIndex(
      (player) => player.id === nextId,
    );
  }
}

function beginHand(
  state: PokerState,
  rng: () => number,
  events: GameEvent[],
  rotateButton: boolean,
): void {
  state.winnings = undefined;
  state.revealed = undefined;

  for (const player of state.players) {
    if (state.leftPlayerIds?.includes(player.id)) player.chips = 0;
    player.status = player.chips > 0 ? "active" : "eliminated";
    player.holeCards = [];
    player.committedThisHand = 0;
    player.betThisStreet = 0;
  }

  const activeIndices = state.players
    .map((player, index) => (player.chips > 0 ? index : -1))
    .filter((index) => index >= 0);

  if (activeIndices.length <= 1) {
    state.winnerIds =
      activeIndices.length === 1
        ? [state.players[activeIndices[0]].id]
        : [];
    state.street = "showdown";
    state.pendingPlayerIds = [];
    state.message = "The match is over.";
    events.push({ type: "matchEnded", winnerIds: [...state.winnerIds] });
    return;
  }

  if (rotateButton) {
    const nextButton = orderedPlayerIds(
      state,
      state.buttonIndex,
      (player) => player.chips > 0,
    )[0];

    if (nextButton) {
      state.buttonIndex = state.players.findIndex(
        (player) => player.id === nextButton,
      );
    }
  }

  state.deck = shufflePokerDeck(createPokerDeck(), rng);
  state.board = [];
  state.pot = 0;
  state.currentBet = 0;
  state.lastFullRaiseSize = state.bigBlind;
  state.winnerIds = [];
  state.message = undefined;
  state.street = "preflop";

  const dealOrder = orderedPlayerIds(
    state,
    state.buttonIndex,
    (player) => player.chips > 0,
  );

  for (let round = 0; round < 2; round += 1) {
    for (const id of dealOrder) {
      const card = drawCard(state);
      if (card) {
        state.players.find((player) => player.id === id)!.holeCards.push(card);
      }
    }
  }

  const blindOrder = clockwiseIndices(
    state.players,
    state.buttonIndex,
    (player) => player.chips > 0,
  );
  const smallBlindIndex =
    blindOrder.length === 2 ? state.buttonIndex : blindOrder[0];
  const bigBlindIndex =
    blindOrder.length === 2 ? blindOrder[0] : blindOrder[1];

  state.pot += postBlind(state.players[smallBlindIndex], state.smallBlind);
  state.pot += postBlind(state.players[bigBlindIndex], state.bigBlind);
  state.currentBet = Math.max(
    state.players[smallBlindIndex].betThisStreet,
    state.players[bigBlindIndex].betThisStreet,
  );

  const firstToAct =
    blindOrder.length === 2
      ? state.buttonIndex
      : clockwiseIndices(
          state.players,
          bigBlindIndex,
          canAct,
        )[0];

  state.pendingPlayerIds =
    firstToAct === undefined
      ? []
      : orderedPlayerIds(state, firstToAct - 1, canAct);

  if (state.pendingPlayerIds.length > 0) {
    state.currentPlayerIndex = state.players.findIndex(
      (player) => player.id === state.pendingPlayerIds[0],
    );
  } else {
    state.currentPlayerIndex = firstToAct ?? state.buttonIndex;
  }

  state.actedAtBet = {};
  events.push({
    type: "handStarted",
    buttonIndex: state.buttonIndex,
    smallBlindPlayerId: state.players[smallBlindIndex].id,
    bigBlindPlayerId: state.players[bigBlindIndex].id,
  });

  // If the blinds put every remaining player all-in, there is no action to
  // wait for. Deal the board and settle the hand rather than leaving it stuck
  // in pre-flop with an empty action queue.
  if (state.pendingPlayerIds.length === 0) {
    runOutBoard(state, events);
  }
}

export function createPokerGame(
  config: PokerConfig,
  rng: () => number,
): PokerState {
  if (config.players.length < 2 || config.players.length > 8) {
    throw new Error("A Poker game requires 2 to 8 players.");
  }

  if (new Set(config.players.map((player) => player.id)).size !== config.players.length) {
    throw new Error("Player IDs must be unique.");
  }

  const startingChips = config.startingChips ?? 1000;
  const smallBlind = config.smallBlind ?? 10;
  const bigBlind = config.bigBlind ?? 20;
  const buttonIndex = config.buttonIndex ?? 0;
  const handsCompleted = config.completedHands ?? 0;

  if (
    !Number.isInteger(startingChips) ||
    startingChips <= 0 ||
    !Number.isInteger(smallBlind) ||
    smallBlind <= 0 ||
    !Number.isInteger(bigBlind) ||
    bigBlind < smallBlind
  ) {
    throw new Error(
      "Chips and blinds must be positive integers, with big blind at least small blind.",
    );
  }

  if (
    !Number.isInteger(buttonIndex) ||
    buttonIndex < 0 ||
    buttonIndex >= config.players.length
  ) {
    throw new Error("Button index must refer to a seated player.");
  }

  if (!Number.isInteger(handsCompleted) || handsCompleted < 0) {
    throw new Error("Completed hands must be a non-negative integer.");
  }

  const players: PokerPlayer[] = config.players.map((player) => {
    const chips = player.chips ?? startingChips;

    if (!Number.isInteger(chips) || chips < 0) {
      throw new Error("Player chips must be a non-negative integer.");
    }

    return {
      id: player.id,
      name: player.name,
      chips,
      status: chips > 0 ? "active" : "eliminated",
      holeCards: [],
      committedThisHand: 0,
      betThisStreet: 0,
    };
  });

  const fundedPlayerCount = players.filter((player) => player.chips > 0).length;
  if (fundedPlayerCount >= 2 && players[buttonIndex].chips === 0) {
    throw new Error("Button index must refer to a seated player with chips.");
  }

  const state: PokerState = {
    gameStateId: 1,
    players,
    board: [],
    deck: [],
    pot: 0,
    currentBet: 0,
    lastFullRaiseSize: bigBlind,
    street: "showdown",
    buttonIndex,
    currentPlayerIndex: buttonIndex,
    smallBlind,
    bigBlind,
    handsCompleted,
    pendingPlayerIds: [],
    actedAtBet: {},
    winnerIds: [],
  };

  const events: GameEvent[] = [];
  beginHand(state, rng, events, false);
  return state;
}

export function applyPokerAction(
  currentState: PokerState,
  playerId: string,
  action: PokerAction,
): { state: PokerState; events: GameEvent[] } | { error: string } {
  if (currentState.street === "showdown") {
    return { error: "The hand is over." };
  }

  const currentPlayer = currentState.players[currentState.currentPlayerIndex];

  if (
    !currentPlayer ||
    currentPlayer.id !== playerId ||
    !canAct(currentPlayer) ||
    currentState.pendingPlayerIds[0] !== playerId
  ) {
    return { error: "It is not this player's turn." };
  }

  const state = cloneState(currentState);
  const player = state.players[state.currentPlayerIndex];
  const actorIndex = state.currentPlayerIndex;
  const toCall = Math.max(0, state.currentBet - player.betThisStreet);
  const events: GameEvent[] = [];

  if (action.type === "fold") {
    player.status = "folded";
    state.pendingPlayerIds.shift();
    state.actedAtBet[playerId] = {
      bet: state.currentBet,
      minRaise: state.lastFullRaiseSize,
    };
    events.push({ type: "playerFolded", playerId });
  } else if (action.type === "check") {
    if (toCall > 0) {
      return { error: "You cannot check while facing a bet." };
    }

    state.pendingPlayerIds.shift();
    state.actedAtBet[playerId] = {
      bet: state.currentBet,
      minRaise: state.lastFullRaiseSize,
    };
    events.push({ type: "playerChecked", playerId });
  } else if (action.type === "call") {
    if (toCall <= 0) {
      return { error: "There is no bet to call; check instead." };
    }

    const paid = Math.min(player.chips, toCall);
    player.chips -= paid;
    player.betThisStreet += paid;
    player.committedThisHand += paid;
    state.pot += paid;

    if (player.chips === 0) player.status = "allIn";

    state.pendingPlayerIds.shift();
    state.actedAtBet[playerId] = {
      bet: state.currentBet,
      minRaise: state.lastFullRaiseSize,
    };
    events.push({ type: "playerCalled", playerId, amount: paid });
  } else if (action.type === "raise") {
    if (!Number.isInteger(action.amount) || action.amount <= state.currentBet) {
      return {
        error: "Raise amount must be an integer greater than the current bet.",
      };
    }

    const priorAction = state.actedAtBet[playerId];
    if (
      priorAction &&
      state.currentBet - priorAction.bet < priorAction.minRaise
    ) {
      return {
        error: "Betting has not reopened for this player.",
      };
    }

    const additional = action.amount - player.betThisStreet;

    if (additional > player.chips) {
      return { error: "Raise amount exceeds the player's chips." };
    }

    const raiseSize = action.amount - state.currentBet;
    const isAllIn = additional === player.chips;

    if (raiseSize < state.lastFullRaiseSize && !isAllIn) {
      return { error: "Raise is smaller than the minimum raise." };
    }

    player.chips -= additional;
    player.betThisStreet += additional;
    player.committedThisHand += additional;
    state.pot += additional;

    if (player.chips === 0) player.status = "allIn";

    state.currentBet = action.amount;
    state.pendingPlayerIds = orderedPlayerIds(
      state,
      actorIndex,
      (candidate) =>
        candidate.id !== playerId &&
        canAct(candidate) &&
        candidate.betThisStreet < state.currentBet,
    );

    const isFullRaise = raiseSize >= state.lastFullRaiseSize;

    if (isFullRaise) {
      state.lastFullRaiseSize = raiseSize;
      state.actedAtBet = {};
    }
    state.actedAtBet[playerId] = {
      bet: state.currentBet,
      minRaise: state.lastFullRaiseSize,
    };

    events.push({
      type: "playerRaised",
      playerId,
      amount: action.amount,
      fullRaise: isFullRaise,
    });
  } else {
    if (player.chips <= 0) {
      return { error: "This player has no chips to go all-in." };
    }

    const additional = player.chips;
    const allInTotal = player.betThisStreet + additional;
    const priorAction = state.actedAtBet[playerId];

    if (
      allInTotal > state.currentBet &&
      priorAction &&
      state.currentBet - priorAction.bet < priorAction.minRaise
    ) {
      return { error: "Betting has not reopened for this player." };
    }

    player.chips = 0;
    player.betThisStreet = allInTotal;
    player.committedThisHand += additional;
    player.status = "allIn";
    state.pot += additional;

    if (allInTotal > state.currentBet) {
      const raiseSize = allInTotal - state.currentBet;
      const isFullRaise = raiseSize >= state.lastFullRaiseSize;
      state.currentBet = allInTotal;

      if (isFullRaise) {
        state.lastFullRaiseSize = raiseSize;
        state.actedAtBet = {};
        state.pendingPlayerIds = orderedPlayerIds(
          state,
          actorIndex,
          (candidate) =>
            candidate.id !== playerId && canAct(candidate),
        );
      } else {
        state.pendingPlayerIds = orderedPlayerIds(
          state,
          actorIndex,
          (candidate) =>
            candidate.id !== playerId &&
            canAct(candidate) &&
            candidate.betThisStreet < state.currentBet,
        );
      }

      state.actedAtBet[playerId] = {
        bet: state.currentBet,
        minRaise: state.lastFullRaiseSize,
      };
      events.push({
        type: "playerAllIn",
        playerId,
        amount: additional,
        fullRaise: isFullRaise,
      });
    } else {
      state.pendingPlayerIds.shift();
      state.actedAtBet[playerId] = {
        bet: state.currentBet,
        minRaise: state.lastFullRaiseSize,
      };
      events.push({ type: "playerAllIn", playerId, amount: additional });
    }
  }

  progressAfterAction(state, actorIndex, events);
  state.gameStateId += 1;

  return { state, events };
}

export function startNextPokerHand(
  currentState: PokerState,
  rng: () => number,
): PokerState {
  if (currentState.street !== "showdown") {
    throw new Error("The current hand is not finished.");
  }

  const state = cloneState(currentState);
  state.handsCompleted += 1;

  if (state.handsCompleted % 10 === 0) {
    state.smallBlind *= 2;
    state.bigBlind *= 2;
  }

  const events: GameEvent[] = [];
  beginHand(state, rng, events, true);
  state.gameStateId += 1;
  return state;
}

export function viewForPoker(
  state: PokerState,
  playerId: string,
): PokerPlayerView {
  const you = state.players.find((player) => player.id === playerId);

  if (!you) {
    throw new Error("Player is not in this Poker game.");
  }

  return {
    game: "poker",
    gameStateId: state.gameStateId,
    you: {
      id: you.id,
      name: you.name,
      chips: you.chips,
      status: you.status,
      holeCards: you.holeCards.map((card) => ({ ...card })),
      betThisStreet: you.betThisStreet,
      committedThisHand: you.committedThisHand,
    },
    others: state.players
      .filter((player) => player.id !== playerId)
      .map((player) => ({
        id: player.id,
        name: player.name,
        chips: player.chips,
        status: player.status,
        cardCount: player.holeCards.length,
        betThisStreet: player.betThisStreet,
        committedThisHand: player.committedThisHand,
        ...(state.revealed?.[player.id]
          ? {
              holeCards: state.revealed[player.id].holeCards.map((card) => ({
                ...card,
              })),
              handName: state.revealed[player.id].handName,
            }
          : {}),
      })),
    board: state.board.map((card) => ({ ...card })),
    pot: state.pot,
    currentBet: state.currentBet,
    toCall: Math.max(0, state.currentBet - you.betThisStreet),
    street: state.street,
    buttonPlayerId: state.players[state.buttonIndex].id,
    currentPlayerId:
      state.street === "showdown"
        ? undefined
        : state.players[state.currentPlayerIndex]?.id,
    smallBlind: state.smallBlind,
    bigBlind: state.bigBlind,
    handsCompleted: state.handsCompleted,
    winnerIds: [...state.winnerIds],
    message: state.message,
    winnings: state.winnings ? { ...state.winnings } : undefined,
    yourHandName:
      you.holeCards.length === 2
        ? handNameFor([...you.holeCards, ...state.board])
        : undefined,
    legal: legalActionsForPoker(state, playerId),
  };
}

export function legalActionsForPoker(
  state: PokerState,
  playerId: string,
): PokerLegalActions | undefined {
  if (state.street === "showdown") return undefined;

  const player = state.players[state.currentPlayerIndex];

  if (
    !player ||
    player.id !== playerId ||
    !canAct(player) ||
    state.pendingPlayerIds[0] !== playerId
  ) {
    return undefined;
  }

  const toCall = Math.max(0, state.currentBet - player.betThisStreet);
  const maxRaiseTo = player.betThisStreet + player.chips;
  const priorAction = state.actedAtBet[playerId];
  const reopened =
    !priorAction || state.currentBet - priorAction.bet >= priorAction.minRaise;
  // Raising only makes sense when someone else can still respond or call.
  const othersCanRespond = state.players.some(
    (candidate) => candidate.id !== playerId && canAct(candidate),
  );
  const canRaise = reopened && othersCanRespond && maxRaiseTo > state.currentBet;

  return {
    canFold: true,
    canCheck: toCall === 0,
    callAmount: Math.min(toCall, player.chips),
    canRaise,
    minRaiseTo: Math.min(state.currentBet + state.lastFullRaiseSize, maxRaiseTo),
    maxRaiseTo,
    canAllIn: player.chips > 0 && (maxRaiseTo <= state.currentBet || canRaise),
  };
}

/** Timeout rule: check when checking is free, otherwise fold. */
export function timeoutActionForPoker(
  state: PokerState,
  playerId: string,
): PokerAction {
  const player = state.players.find((candidate) => candidate.id === playerId);
  const toCall = player
    ? Math.max(0, state.currentBet - player.betThisStreet)
    : 0;

  return toCall === 0 ? { type: "check" } : { type: "fold" };
}

/**
 * Called by the room server when a player leaves the match for good.
 * Their live hand is folded and their chips leave the game before the next hand.
 */
export function playerLeavesPokerGame(
  currentState: PokerState,
  playerId: string,
): { state: PokerState; events: GameEvent[] } | { error: string } {
  const index = currentState.players.findIndex(
    (player) => player.id === playerId,
  );

  if (index < 0) return { error: "Player is not in this game." };
  if (currentState.leftPlayerIds?.includes(playerId)) {
    return { error: "Player already left." };
  }

  const state = cloneState(currentState);
  const player = state.players[index];
  const events: GameEvent[] = [{ type: "playerLeft", playerId }];
  state.leftPlayerIds = [...(state.leftPlayerIds ?? []), playerId];

  if (state.street === "showdown") {
    player.chips = 0;
    player.status = "eliminated";
  } else if (player.status === "active") {
    const wasCurrent = state.pendingPlayerIds[0] === playerId;
    player.status = "folded";
    player.chips = 0;
    state.pendingPlayerIds = state.pendingPlayerIds.filter(
      (id) => id !== playerId,
    );
    events.push({ type: "playerFolded", playerId });

    const contenders = state.players.filter(isInHand);

    if (contenders.length === 1) {
      awardUncontestedPot(state, contenders[0], events);
    } else if (wasCurrent || state.pendingPlayerIds.length === 0) {
      progressAfterAction(state, index, events);
    }
  }

  state.gameStateId += 1;
  return { state, events };
}

/** True when the finished hand leaves at most one player with chips. */
export function pokerMatchWinnerIds(state: PokerState): string[] | undefined {
  if (state.street !== "showdown") return undefined;

  const funded = state.players.filter(
    (player) => player.chips > 0 && !state.leftPlayerIds?.includes(player.id),
  );

  return funded.length <= 1 ? funded.map((player) => player.id) : undefined;
}

/** Chip leaders, used when a hand-limit match ends. Ties share the win. */
export function pokerChipLeaderIds(state: PokerState): string[] {
  const candidates = state.players.filter(
    (player) => !state.leftPlayerIds?.includes(player.id),
  );
  const best = Math.max(0, ...candidates.map((player) => player.chips));

  return candidates
    .filter((player) => player.chips === best && best > 0)
    .map((player) => player.id);
}
