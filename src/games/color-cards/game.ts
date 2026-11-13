import type {
  ActionResult,
  ColorCardsAction,
  GameEvent,
  PlayingCard,
  Suit,
} from "../../shared/types";
import type {
  ColorCardsConfig,
  ColorCardsPlayer,
  ColorCardsPlayerView,
  ColorCardsState,
} from "./types";
import { createDeck, deckCountForPlayers, shuffleDeck } from "./deck";
import { canPlayCard, handScore } from "./rules";

const SUITS: Suit[] = ["clubs", "diamonds", "hearts", "spades"];

function cloneState(state: ColorCardsState): ColorCardsState {
  return {
    ...state,
    players: state.players.map((player) => ({
      ...player,
      hand: player.hand.map((card) => ({ ...card })),
    })),
    drawPile: state.drawPile.map((card) => ({ ...card })),
    discardPile: state.discardPile.map((card) => ({ ...card })),
  };
}

function nextActiveIndex(
  players: ColorCardsPlayer[],
  fromIndex: number,
  direction: 1 | -1,
): number {
  for (let step = 1; step <= players.length; step += 1) {
    const index =
      (fromIndex + direction * step + players.length * 2) % players.length;

    if (players[index].status === "active") {
      return index;
    }
  }

  return fromIndex;
}

function reshuffleDiscards(state: ColorCardsState, rng: () => number): void {
  if (state.drawPile.length > 0 || state.discardPile.length <= 1) {
    return;
  }

  const topCard = state.discardPile.pop()!;
  state.drawPile = shuffleDeck(state.discardPile, rng);
  state.discardPile = [topCard];
}

function drawOne(state: ColorCardsState, rng: () => number): PlayingCard | null {
  reshuffleDiscards(state, rng);
  return state.drawPile.pop() ?? null;
}

function finishRound(
  state: ColorCardsState,
  winner: ColorCardsPlayer,
  events: GameEvent[],
): void {
  const pointsFromActivePlayers = state.players
    .filter(
      (player) =>
        player.id !== winner.id && player.status === "active",
    )
    .reduce((total, player) => total + handScore(player.hand), 0);

  winner.score += pointsFromActivePlayers;
  state.roundWinnerId = winner.id;

  if (winner.score >= state.targetScore) {
    state.matchWinnerId = winner.id;
  }

  events.push({
    type: "roundWon",
    playerId: winner.id,
    score: winner.score,
    matchWinnerId: state.matchWinnerId,
  });
}

export function createColorCardsGame(
  config: ColorCardsConfig,
  rng: () => number,
): ColorCardsState {
  if (config.players.length < 2 || config.players.length > 8) {
    throw new Error("A game requires 2 to 8 players.");
  }

  const uniqueIds = new Set(config.players.map((player) => player.id));

  if (uniqueIds.size !== config.players.length) {
    throw new Error("Player IDs must be unique.");
  }

  const players: ColorCardsPlayer[] = config.players.map((player) => ({
    ...player,
    hand: [],
    status: "active",
    score: 0,
  }));

  const deckCount = deckCountForPlayers(players.length);
  const deck = shuffleDeck(createDeck(deckCount), rng);

  for (let card = 0; card < 7; card += 1) {
    for (const player of players) {
      player.hand.push(deck.pop()!);
    }
  }

  let firstDiscard = deck.pop()!;

  while (firstDiscard.rank === "8") {
    deck.unshift(firstDiscard);
    firstDiscard = deck.pop()!;
  }

  const startingIndex = config.startingPlayerId
    ? players.findIndex((player) => player.id === config.startingPlayerId)
    : Math.floor(rng() * players.length);

  if (startingIndex < 0) {
    throw new Error("Starting player must be in the game.");
  }

  return {
    gameStateId: 1,
    players,
    drawPile: deck,
    discardPile: [firstDiscard],
    activeSuit: firstDiscard.suit,
    currentPlayerIndex: startingIndex,
    direction: 1,
    roundNumber: 1,
    targetScore: config.targetScore ?? 200,
    drawnCardId: undefined,
  };
}

export function startNextColorCardsRound(
  currentState: ColorCardsState,
  rng: () => number,
): ColorCardsState {
  if (!currentState.roundWinnerId) {
    throw new Error("The current round is not finished.");
  }

  if (currentState.matchWinnerId) {
    throw new Error("The match is already over.");
  }

  const activePlayers = currentState.players.filter(
    (player) => player.status === "active",
  );

  if (activePlayers.length < 2) {
    throw new Error("At least two active players are required.");
  }

  const startingIndex = currentState.players.findIndex(
    (player) => player.id === currentState.roundWinnerId,
  );

  if (
    startingIndex < 0 ||
    currentState.players[startingIndex].status !== "active"
  ) {
    throw new Error("The previous round winner is not active.");
  }

  const state = cloneState(currentState);
  const playersInRound = state.players.filter(
    (player) => player.status === "active",
  );

  for (const player of playersInRound) {
    player.hand = [];
  }

  const deckCount = deckCountForPlayers(playersInRound.length);
  const deck = shuffleDeck(createDeck(deckCount), rng);

  for (let card = 0; card < 7; card += 1) {
    for (const player of playersInRound) {
      player.hand.push(deck.pop()!);
    }
  }

  let firstDiscard = deck.pop()!;

  while (firstDiscard.rank === "8") {
    deck.unshift(firstDiscard);
    firstDiscard = deck.pop()!;
  }

  state.drawPile = deck;
  state.discardPile = [firstDiscard];
  state.activeSuit = firstDiscard.suit;
  state.currentPlayerIndex = startingIndex;
  state.direction = 1;
  state.roundNumber += 1;
  state.roundWinnerId = undefined;
  state.drawnCardId = undefined;
  state.gameStateId += 1;

  return state;
}

export function applyColorCardsAction(
  currentState: ColorCardsState,
  playerId: string,
  action: ColorCardsAction,
  rng: () => number,
): ActionResult<ColorCardsState> | { error: string } {
  if (currentState.matchWinnerId) {
    return { error: "The match is over." };
  }

  if (currentState.roundWinnerId) {
    return { error: "The round is over. Start the next round to continue." };
  }

  const currentPlayer = currentState.players[currentState.currentPlayerIndex];

  if (
    !currentPlayer ||
    currentPlayer.id !== playerId ||
    currentPlayer.status !== "active"
  ) {
    return { error: "It is not this player's turn." };
  }

  const state = cloneState(currentState);
  const player = state.players[state.currentPlayerIndex];
  const topDiscard = state.discardPile[state.discardPile.length - 1];

  if (!topDiscard) {
    return { error: "The discard pile is empty." };
  }

  const events: GameEvent[] = [];

  if (action.type === "playCard") {
    const cardIndex = player.hand.findIndex(
      (card) => card.id === action.cardId,
    );

    if (cardIndex < 0) {
      return { error: "That card is not in your hand." };
    }

    const card = player.hand[cardIndex];

    if (state.drawnCardId && card.id !== state.drawnCardId) {
      return { error: "You may only play the card you just drew." };
    }

    if (!canPlayCard(card, topDiscard, state.activeSuit)) {
      return { error: "That card cannot be played." };
    }

    if (card.rank === "8") {
      if (!action.declaredSuit || !SUITS.includes(action.declaredSuit)) {
        return { error: "Choose a suit when playing an 8." };
      }

      state.activeSuit = action.declaredSuit;
    } else {
      if (action.declaredSuit) {
        return { error: "Only an 8 can declare a suit." };
      }

      state.activeSuit = card.suit;
    }

    player.hand.splice(cardIndex, 1);
    state.drawnCardId = undefined;
    state.discardPile.push(card);

    events.push({
      type: "cardPlayed",
      playerId,
      cardId: card.id,
      declaredSuit: card.rank === "8" ? action.declaredSuit : undefined,
    });

    if (player.hand.length === 0) {
      finishRound(state, player, events);
    } else {
      state.currentPlayerIndex = nextActiveIndex(
        state.players,
        state.currentPlayerIndex,
        state.direction,
      );
    }
  } else if (action.type === "endTurn") {
    if (!state.drawnCardId) {
      return { error: "There is no drawn playable card to pass on." };
    }

    state.drawnCardId = undefined;
    state.currentPlayerIndex = nextActiveIndex(
      state.players,
      state.currentPlayerIndex,
      state.direction,
    );

    events.push({ type: "turnEnded", playerId });
  } else if (action.type === "drawCard") {
    if (state.drawnCardId) {
      return { error: "You can draw only once per turn." };
    }

    const hasPlayableCard = player.hand.some((card) =>
      canPlayCard(card, topDiscard, state.activeSuit),
    );

    if (hasPlayableCard) {
      return {
        error: "You must play a card when you have a legal play.",
      };
    }

    const card = drawOne(state, rng);

    if (!card) {
      state.currentPlayerIndex = nextActiveIndex(
        state.players,
        state.currentPlayerIndex,
        state.direction,
      );
      events.push({ type: "turnEnded", playerId });
    } else {
      player.hand.push(card);
      events.push({ type: "cardDrawn", playerId, cardId: card.id });

      if (canPlayCard(card, topDiscard, state.activeSuit)) {
        state.drawnCardId = card.id;
      } else {
        state.currentPlayerIndex = nextActiveIndex(
          state.players,
          state.currentPlayerIndex,
          state.direction,
        );
        events.push({ type: "turnEnded", playerId });
      }
    }
  } else if (action.type === "timeoutDrawCard") {
    // A timeout after an earlier draw ends the turn without drawing twice.
    if (!state.drawnCardId) {
      const card = drawOne(state, rng);

      if (card) {
        player.hand.push(card);
        events.push({ type: "cardDrawn", playerId, cardId: card.id });
      }
    }

    state.drawnCardId = undefined;
    state.currentPlayerIndex = nextActiveIndex(
      state.players,
      state.currentPlayerIndex,
      state.direction,
    );
    events.push({ type: "turnEnded", playerId });
  }

  state.gameStateId += 1;
  return { state, events };
}

/**
 * Called by the room server when a player leaves during a round.
 * This is not a client-submitted game action.
 */
export function playerLeavesColorCardsGame(
  currentState: ColorCardsState,
  playerId: string,
): { state: ColorCardsState; events: GameEvent[] } | { error: string } {
  if (currentState.roundWinnerId || currentState.matchWinnerId) {
    return { error: "The round is already over." };
  }

  const playerIndex = currentState.players.findIndex(
    (player) => player.id === playerId,
  );

  if (playerIndex < 0) {
    return { error: "Player is not in this game." };
  }

  const currentPlayer = currentState.players[playerIndex];

  if (currentPlayer.status !== "active") {
    return { error: "Player is not active." };
  }

  const activePlayersBeforeLeave = currentState.players.filter(
    (player) => player.status === "active",
  );

  if (activePlayersBeforeLeave.length <= 1) {
    return { error: "At least one active player must remain." };
  }

  const state = cloneState(currentState);
  const player = state.players[playerIndex];
  const cardsMoved = player.hand.length;

  // Cards are drawn with pop(), so unshift places departing cards at the bottom.
  state.drawPile.unshift(...player.hand);
  player.hand = [];
  player.status = "left";

  const events: GameEvent[] = [
    { type: "playerLeft", playerId, cardsMoved },
  ];

  const remainingPlayers = state.players.filter(
    (candidate) => candidate.status === "active",
  );

  if (remainingPlayers.length === 1) {
    const lastPlayer = remainingPlayers[0];
    state.currentPlayerIndex = state.players.findIndex(
      (candidate) => candidate.id === lastPlayer.id,
    );
    state.drawnCardId = undefined;
    finishRound(state, lastPlayer, events);
  } else if (state.players[state.currentPlayerIndex].id === playerId) {
    state.currentPlayerIndex = nextActiveIndex(
      state.players,
      state.currentPlayerIndex,
      state.direction,
    );
    state.drawnCardId = undefined;
  }

  state.gameStateId += 1;
  return { state, events };
}

export function viewForColorCards(
  state: ColorCardsState,
  playerId: string,
): ColorCardsPlayerView {
  const you = state.players.find((player) => player.id === playerId);

  if (!you) {
    throw new Error("Player is not in this game.");
  }

  const topDiscard = state.discardPile[state.discardPile.length - 1];

  if (!topDiscard) {
    throw new Error("The discard pile is empty.");
  }

  const currentPlayer = state.players[state.currentPlayerIndex];
  const legal = legalActionsForColorCards(state, playerId);

  return {
    game: "colorCards",
    gameStateId: state.gameStateId,
    you: {
      id: you.id,
      name: you.name,
      hand: you.hand.map((card) => ({ ...card })),
      score: you.score,
      status: you.status,
    },
    others: state.players
      .filter((player) => player.id !== playerId)
      .map((player) => ({
        id: player.id,
        name: player.name,
        cardCount: player.hand.length,
        score: player.score,
        status: player.status,
      })),
    topDiscard: { ...topDiscard },
    activeSuit: state.activeSuit,
    currentTurnPlayerId: currentPlayer.id,
    direction: state.direction,
    roundNumber: state.roundNumber,
    targetScore: state.targetScore,
    roundWinnerId: state.roundWinnerId,
    matchWinnerId: state.matchWinnerId,
    drawPileCount: state.drawPile.length,
    playableCardIds: legal
      .filter((action) => action.type === "playCard")
      .map((action) => (action as { cardId: string }).cardId),
    canDraw: legal.some((action) => action.type === "drawCard"),
    canEndTurn: legal.some((action) => action.type === "endTurn"),
    drawnCardId: currentPlayer.id === playerId ? state.drawnCardId : undefined,
    roundSummary: state.roundWinnerId
      ? state.players
          .filter((player) => player.status !== "left")
          .map((player) => ({
            playerId: player.id,
            hand: player.hand.map((card) => ({ ...card })),
            points: handScore(player.hand),
          }))
      : undefined,
  };
}

/**
 * Called by the room server to pass the turn of an away player without
 * drawing. This is not a client-submitted game action.
 */
export function skipColorCardsTurn(
  currentState: ColorCardsState,
  playerId: string,
): { state: ColorCardsState; events: GameEvent[] } | { error: string } {
  const current = currentState.players[currentState.currentPlayerIndex];

  if (
    !current ||
    current.id !== playerId ||
    currentState.roundWinnerId ||
    currentState.matchWinnerId
  ) {
    return { error: "It is not this player's turn." };
  }

  const state = cloneState(currentState);
  state.drawnCardId = undefined;
  state.currentPlayerIndex = nextActiveIndex(
    state.players,
    state.currentPlayerIndex,
    state.direction,
  );
  state.gameStateId += 1;

  return { state, events: [{ type: "turnSkipped", playerId }] };
}

export function legalActionsForColorCards(
  state: ColorCardsState,
  playerId: string,
): ColorCardsAction[] {
  const player = state.players[state.currentPlayerIndex];

  if (!player || player.id !== playerId || player.status !== "active") {
    return [];
  }

  if (state.roundWinnerId || state.matchWinnerId) {
    return [];
  }

  if (state.drawnCardId) {
    return [
      { type: "playCard", cardId: state.drawnCardId },
      { type: "endTurn" },
    ];
  }

  const topDiscard = state.discardPile[state.discardPile.length - 1];

  if (!topDiscard) {
    return [];
  }

  const playableCards = player.hand.filter((card) =>
    canPlayCard(card, topDiscard, state.activeSuit),
  );

  if (playableCards.length > 0) {
    return playableCards.map((card) => ({
      type: "playCard",
      cardId: card.id,
    }));
  }

  return [{ type: "drawCard" }];
}

export function timeoutActionForColorCards(): ColorCardsAction {
  return { type: "timeoutDrawCard" };
}
/**
 * Called by the room server when a player leaves between rounds. Their seat
 * is marked as left, and if they won the last round the lead for the next
 * round passes to the next active player.
 */
export function playerLeavesColorCardsBetweenRounds(
  currentState: ColorCardsState,
  playerId: string,
): { state: ColorCardsState; events: GameEvent[] } | { error: string } {
  if (!currentState.roundWinnerId || currentState.matchWinnerId) {
    return { error: "The round is still being played." };
  }

  const index = currentState.players.findIndex(
    (player) => player.id === playerId,
  );

  if (index < 0 || currentState.players[index].status !== "active") {
    return { error: "Player is not active." };
  }

  const state = cloneState(currentState);
  state.players[index].status = "left";
  state.players[index].hand = [];

  if (state.roundWinnerId === playerId) {
    const nextIndex = nextActiveIndex(state.players, index, state.direction);
    if (state.players[nextIndex].status === "active") {
      state.roundWinnerId = state.players[nextIndex].id;
    }
  }

  state.gameStateId += 1;
  return { state, events: [{ type: "playerLeft", playerId, cardsMoved: 0 }] };
}
