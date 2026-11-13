import type { GameEvent } from "../../../shared/types";
import {
  ACTION_COLORS,
  actionRuleset,
  buildActionDeck,
  shuffleActionDeck,
} from "./ruleset";
import type {
  ActionCard,
  ActionModeAction,
  ActionModeConfig,
  ActionModePlayerView,
  ActionModeResult,
  ActionModeState,
  ActionPlayer,
} from "./types";

const rules = actionRuleset;

function cloneState(state: ActionModeState): ActionModeState {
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

function activePlayers(state: ActionModeState): ActionPlayer[] {
  return state.players.filter((player) => player.status === "active");
}

function nextActiveIndex(state: ActionModeState, fromIndex: number): number {
  const count = state.players.length;

  for (let step = 1; step <= count; step += 1) {
    const index = (fromIndex + state.direction * step + count * 2) % count;
    if (state.players[index].status === "active") return index;
  }

  return fromIndex;
}

function advance(state: ActionModeState, steps = 1): void {
  for (let step = 0; step < steps; step += 1) {
    state.currentPlayerIndex = nextActiveIndex(state, state.currentPlayerIndex);
  }

  state.drawnCardId = undefined;
}

function drawOne(state: ActionModeState, rng: () => number): ActionCard | null {
  if (state.drawPile.length === 0 && state.discardPile.length > 1) {
    const top = state.discardPile.pop()!;
    state.drawPile = shuffleActionDeck(state.discardPile, rng);
    state.discardPile = [top];
  }

  return state.drawPile.pop() ?? null;
}

function topCard(state: ActionModeState): ActionCard {
  return state.discardPile[state.discardPile.length - 1];
}

function playContext(state: ActionModeState) {
  return {
    activeColor: state.activeColor,
    pendingDraw: state.pendingDraw,
    pendingDrawValue: state.pendingDrawValue,
    stacking: state.stacking,
  };
}

function isPlayable(state: ActionModeState, card: ActionCard): boolean {
  return rules.canPlay(card, topCard(state), playContext(state));
}

function finish(
  state: ActionModeState,
  winner: ActionPlayer,
  events: GameEvent[],
): void {
  state.winnerId = winner.id;
  state.pendingDraw = 0;
  state.drawnCardId = undefined;
  events.push({ type: "roundWon", playerId: winner.id, matchWinnerId: winner.id });
}

/** Knocks a player out at the card limit. Returns true when the game ended. */
function checkKnockOut(
  state: ActionModeState,
  player: ActionPlayer,
  events: GameEvent[],
): boolean {
  if (player.hand.length < state.cardLimit) return false;

  // Cards are drawn with pop(), so unshift puts them at the bottom.
  state.drawPile.unshift(...player.hand);
  player.hand = [];
  player.status = "eliminated";
  events.push({ type: "playerKnockedOut", playerId: player.id });

  const remaining = activePlayers(state);
  if (remaining.length === 1) finish(state, remaining[0], events);

  return true;
}

function drawMany(
  state: ActionModeState,
  player: ActionPlayer,
  count: number,
  rng: () => number,
): number {
  let drawn = 0;

  while (drawn < count && player.hand.length < state.cardLimit) {
    const card = drawOne(state, rng);
    if (!card) break;
    player.hand.push(card);
    drawn += 1;
  }

  return drawn;
}

export function createActionModeGame(
  config: ActionModeConfig,
  rng: () => number,
): ActionModeState {
  if (config.players.length < 2 || config.players.length > 8) {
    throw new Error("A game requires 2 to 8 players.");
  }

  if (new Set(config.players.map((player) => player.id)).size !== config.players.length) {
    throw new Error("Player IDs must be unique.");
  }

  const players: ActionPlayer[] = config.players.map((player) => ({
    id: player.id,
    name: player.name,
    hand: [],
    status: "active",
  }));

  const deck = shuffleActionDeck(buildActionDeck(rules), rng);

  for (let card = 0; card < rules.handSize; card += 1) {
    for (const player of players) player.hand.push(deck.pop()!);
  }

  // The first discard is always a plain number card.
  let first = deck.pop()!;

  while (first.kind !== "number") {
    deck.unshift(first);
    first = deck.pop()!;
  }

  const startingIndex = config.startingPlayerId
    ? players.findIndex((player) => player.id === config.startingPlayerId)
    : Math.floor(rng() * players.length);

  if (startingIndex < 0) throw new Error("Starting player must be in the game.");

  return {
    gameStateId: 1,
    players,
    drawPile: deck,
    discardPile: [first],
    activeColor: first.color as ActionModeState["activeColor"],
    currentPlayerIndex: startingIndex,
    direction: 1,
    pendingDraw: 0,
    pendingDrawValue: 0,
    stacking: config.stacking ?? "sameValue",
    cardLimit: rules.cardLimit,
  };
}

export function applyActionModeAction(
  currentState: ActionModeState,
  playerId: string,
  action: ActionModeAction,
  rng: () => number,
): ActionModeResult {
  if (currentState.winnerId) return { error: "The game is over." };

  const current = currentState.players[currentState.currentPlayerIndex];

  if (!current || current.id !== playerId || current.status !== "active") {
    return { error: "It is not this player's turn." };
  }

  const state = cloneState(currentState);
  const player = state.players[state.currentPlayerIndex];
  const events: GameEvent[] = [];

  if (action.type === "playCard") {
    const cardIndex = player.hand.findIndex((card) => card.id === action.cardId);
    if (cardIndex < 0) return { error: "That card is not in your hand." };

    const card = player.hand[cardIndex];

    if (state.drawnCardId && card.id !== state.drawnCardId) {
      return { error: "You may only play the card you just drew." };
    }

    if (!isPlayable(state, card)) {
      return {
        error:
          state.pendingDraw > 0
            ? "Stack a matching draw card or draw the penalty."
            : "That card cannot be played.",
      };
    }

    if (card.color === "wild") {
      if (!action.declaredColor || !ACTION_COLORS.includes(action.declaredColor)) {
        return { error: "Choose a color when playing a wild card." };
      }

      state.activeColor = action.declaredColor;
    } else {
      if (action.declaredColor) {
        return { error: "Only a wild card can declare a color." };
      }

      state.activeColor = card.color;
    }

    player.hand.splice(cardIndex, 1);
    state.discardPile.push(card);
    state.drawnCardId = undefined;
    events.push({
      type: "cardPlayed",
      playerId,
      card: { ...card },
      declaredColor: card.color === "wild" ? action.declaredColor : undefined,
    });

    const effect = rules.cardEffects[card.kind] ?? {};

    if (effect.sweep) {
      const swept = player.hand.filter((held) => held.color === card.color);
      player.hand = player.hand.filter((held) => held.color !== card.color);
      // Swept cards go under the played card so it stays on top.
      state.discardPile.splice(state.discardPile.length - 1, 0, ...swept);
      events.push({ type: "cardsSwept", playerId, count: swept.length });
    }

    if (player.hand.length === 0) {
      finish(state, player, events);
    } else if (effect.draw) {
      state.pendingDraw += effect.draw;
      state.pendingDrawValue = effect.draw;
      advance(state);
    } else if (effect.spin) {
      advance(state);
      const target = state.players[state.currentPlayerIndex];
      let drawn = 0;

      while (target.hand.length < state.cardLimit) {
        const next = drawOne(state, rng);
        if (!next) break;
        target.hand.push(next);
        drawn += 1;
        if (next.color === state.activeColor) break;
      }

      events.push({ type: "cardsDrawn", playerId: target.id, count: drawn });
      const out = checkKnockOut(state, target, events);
      if (!state.winnerId) {
        advance(state);
        if (out) state.drawnCardId = undefined;
      }
    } else if (effect.skip === "all") {
      events.push({ type: "everyoneSkipped", playerId });
    } else if (effect.skip === "next" || (effect.reverse && activePlayers(state).length === 2)) {
      const skippedIndex = nextActiveIndex(state, state.currentPlayerIndex);
      events.push({ type: "playerSkipped", playerId: state.players[skippedIndex].id });
      advance(state, 2);
    } else if (effect.reverse) {
      state.direction = state.direction === 1 ? -1 : 1;
      events.push({ type: "directionChanged", direction: state.direction });
      advance(state);
    } else {
      advance(state);
    }
  } else if (action.type === "endTurn") {
    if (!state.drawnCardId) {
      return { error: "There is no drawn playable card to pass on." };
    }

    advance(state);
    events.push({ type: "turnEnded", playerId });
  } else if (state.pendingDraw > 0) {
    // drawCard or timeout while facing a draw stack: take the whole penalty.
    const drawn = drawMany(state, player, state.pendingDraw, rng);
    state.pendingDraw = 0;
    state.pendingDrawValue = 0;
    events.push({ type: "cardsDrawn", playerId, count: drawn, penalty: true });
    checkKnockOut(state, player, events);
    if (!state.winnerId) advance(state);
  } else if (action.type === "drawCard") {
    if (state.drawnCardId) return { error: "You already drew this turn." };

    if (player.hand.some((card) => isPlayable(state, card))) {
      return { error: "You must play a card when you have a legal play." };
    }

    // Draw until a playable card turns up.
    let drawn = 0;
    let playable: ActionCard | undefined;

    while (player.hand.length < state.cardLimit) {
      const card = drawOne(state, rng);
      if (!card) break;
      player.hand.push(card);
      drawn += 1;

      if (isPlayable(state, card)) {
        playable = card;
        break;
      }
    }

    events.push({ type: "cardsDrawn", playerId, count: drawn });

    if (checkKnockOut(state, player, events)) {
      if (!state.winnerId) advance(state);
    } else if (playable) {
      state.drawnCardId = playable.id;
    } else {
      advance(state);
      events.push({ type: "turnEnded", playerId });
    }
  } else {
    // Timeout: draw a single card (never a long run) and pass.
    if (!state.drawnCardId) {
      const drawn = drawMany(state, player, 1, rng);
      events.push({ type: "cardsDrawn", playerId, count: drawn });
      checkKnockOut(state, player, events);
    }

    if (!state.winnerId) {
      advance(state);
      events.push({ type: "turnEnded", playerId });
    }
  }

  state.gameStateId += 1;
  return { state, events };
}

/** Server-only: pass an away player's turn without drawing. */
export function skipActionModeTurn(
  currentState: ActionModeState,
  playerId: string,
): ActionModeResult {
  const current = currentState.players[currentState.currentPlayerIndex];

  if (!current || current.id !== playerId || currentState.winnerId) {
    return { error: "It is not this player's turn." };
  }

  const state = cloneState(currentState);
  advance(state);
  state.gameStateId += 1;
  return { state, events: [{ type: "turnSkipped", playerId }] };
}

/** Server-only: a player leaves the game for good. */
export function playerLeavesActionModeGame(
  currentState: ActionModeState,
  playerId: string,
): ActionModeResult {
  if (currentState.winnerId) return { error: "The game is already over." };

  const index = currentState.players.findIndex((player) => player.id === playerId);
  if (index < 0) return { error: "Player is not in this game." };
  if (currentState.players[index].status !== "active") {
    return { error: "Player is not active." };
  }

  const state = cloneState(currentState);
  const player = state.players[index];
  const wasCurrent = state.currentPlayerIndex === index;
  const events: GameEvent[] = [
    { type: "playerLeft", playerId, cardsMoved: player.hand.length },
  ];

  state.drawPile.unshift(...player.hand);
  player.hand = [];
  player.status = "left";

  const remaining = activePlayers(state);

  if (remaining.length === 1) {
    finish(state, remaining[0], events);
  } else if (wasCurrent) {
    advance(state);
  }

  state.gameStateId += 1;
  return { state, events };
}

export function legalActionsForActionMode(
  state: ActionModeState,
  playerId: string,
): ActionModeAction[] {
  const player = state.players[state.currentPlayerIndex];

  if (!player || player.id !== playerId || player.status !== "active" || state.winnerId) {
    return [];
  }

  if (state.drawnCardId) {
    return [{ type: "playCard", cardId: state.drawnCardId }, { type: "endTurn" }];
  }

  const plays: ActionModeAction[] = player.hand
    .filter((card) => isPlayable(state, card))
    .map((card) => ({ type: "playCard", cardId: card.id }));

  if (state.pendingDraw > 0) return [...plays, { type: "drawCard" }];

  return plays.length > 0 ? plays : [{ type: "drawCard" }];
}

export function timeoutActionForActionMode(): ActionModeAction {
  return { type: "timeoutDrawCard" };
}

export function viewForActionMode(
  state: ActionModeState,
  playerId: string,
): ActionModePlayerView {
  const you = state.players.find((player) => player.id === playerId);
  if (!you) throw new Error("Player is not in this game.");

  const legal = legalActionsForActionMode(state, playerId);
  const current = state.players[state.currentPlayerIndex];

  return {
    game: "colorAction",
    gameStateId: state.gameStateId,
    you: {
      id: you.id,
      name: you.name,
      hand: you.hand.map((card) => ({ ...card })),
      status: you.status,
    },
    others: state.players
      .filter((player) => player.id !== playerId)
      .map((player) => ({
        id: player.id,
        name: player.name,
        cardCount: player.hand.length,
        status: player.status,
      })),
    topDiscard: { ...topCard(state) },
    activeColor: state.activeColor,
    currentTurnPlayerId: current.id,
    direction: state.direction,
    pendingDraw: state.pendingDraw,
    stacking: state.stacking,
    cardLimit: state.cardLimit,
    drawPileCount: state.drawPile.length,
    playableCardIds: legal
      .filter((action) => action.type === "playCard")
      .map((action) => (action as { cardId: string }).cardId),
    canDraw: legal.some((action) => action.type === "drawCard"),
    canEndTurn: legal.some((action) => action.type === "endTurn"),
    drawnCardId: current.id === playerId ? state.drawnCardId : undefined,
    winnerId: state.winnerId,
  };
}
