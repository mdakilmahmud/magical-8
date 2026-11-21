/**
 * Call Bridge. Four players, each for themselves, spades always trump.
 * Call your tricks, then win that many or one more.
 */
import { high, makeDeck, shuffle, sortCards, take, text } from "../kit/cards";
import { trickWinner, turnLine, type TrickPlay } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

interface CallPlayer {
  id: string;
  name: string;
  hand: KitCard[];
  call?: number;
  tricks: number;
  score: number;
}

export interface CallBridgeState {
  players: CallPlayer[];
  deals: number;
  round: number;
  dealer: number;
  stage: "call" | "play" | "roundEnd" | "done";
  turn: number;
  trick: TrickPlay[];
  lastTrick?: { plays: TrickPlay[]; winner: number };
  summary?: KitSummary;
  winnerIds?: string[];
}

export const MIN_CALL = 2;
export const BONUS_CALL = 8;
export const BONUS_SCORE = 13;

function deal(state: CallBridgeState, ctx: KitCtx): void {
  const deck = shuffle(makeDeck(), ctx.rng);
  state.players.forEach((player, index) => {
    player.hand = sortCards(deck.slice(index * 13, (index + 1) * 13));
    player.call = undefined;
    player.tricks = 0;
  });
  state.stage = "call";
  state.turn = (state.dealer + 1) % 4;
  state.trick = [];
  state.lastTrick = undefined;
  state.summary = undefined;
}

export function callBridgeLegal(state: CallBridgeState, seat: number): KitCard[] {
  const hand = state.players[seat].hand;
  if (state.trick.length === 0) return hand;

  const led = state.trick[0].card.suit;
  const following = hand.filter((card) => card.suit === led);
  if (following.length > 0) return following;

  // Out of the suit led: trump if you can beat the spades already played.
  const top = Math.max(-1, ...state.trick.filter((play) => play.card.suit === "spades").map((play) => high(play.card.rank)));
  const winning = hand.filter((card) => card.suit === "spades" && high(card.rank) > top);
  return winning.length > 0 ? winning : hand;
}

/** The change to a player's score for one deal. */
export function callBridgeScore(call: number, tricks: number): number {
  if (tricks !== call && tricks !== call + 1) return -call;
  return call >= BONUS_CALL ? BONUS_SCORE : call;
}

function finishRound(state: CallBridgeState, ctx: KitCtx): void {
  const gained = state.players.map((player) => callBridgeScore(player.call ?? MIN_CALL, player.tricks));
  state.players.forEach((player, index) => {
    player.score += gained[index];
  });

  const lines: string[] = [];
  const over = state.round >= state.deals;

  if (over) {
    const best = Math.max(...state.players.map((player) => player.score));
    const winners = state.players.filter((player) => player.score === best);
    state.winnerIds = winners.map((player) => player.id);
    state.stage = "done";
    lines.push(`${winners.map((player) => player.name).join(" and ")} ${winners.length === 1 ? "wins" : "win"} with ${best}.`);
    ctx.say(lines[0], "win");
  } else {
    state.stage = "roundEnd";
    ctx.say(`Deal ${state.round} is over.`, "win");
  }

  state.summary = {
    title: over ? "Game over" : `Deal ${state.round} of ${state.deals} over`,
    lines,
    columns: ["Call", "Tricks", "This deal", "Total"],
    rows: state.players.map((player, index) => ({
      name: player.name,
      cells: [String(player.call), String(player.tricks), `${gained[index] >= 0 ? "+" : "−"}${Math.abs(gained[index])}`, String(player.score)],
    })),
  };
}

function call(state: CallBridgeState, seat: number, value: number, ctx: KitCtx): string | void {
  if (!Number.isInteger(value) || value < MIN_CALL || value > 13) return `Call a number from ${MIN_CALL} to 13.`;
  const player = state.players[seat];
  player.call = value;
  ctx.say(`${player.name} called ${value}.`);
  state.turn = (seat + 1) % 4;
  if (state.players.every((candidate) => candidate.call !== undefined)) {
    state.stage = "play";
    state.turn = (state.dealer + 1) % 4;
  }
}

function playCard(state: CallBridgeState, seat: number, cardId: string, ctx: KitCtx): string | void {
  const card = callBridgeLegal(state, seat).find((candidate) => candidate.id === cardId);
  if (!card) return "You cannot play that card now.";

  const player = state.players[seat];
  take(player.hand, [cardId]);
  state.trick.push({ seat, card });
  ctx.say(`${player.name} played ${text(card)}.`, "play");

  if (state.trick.length < 4) {
    state.turn = (seat + 1) % 4;
    return;
  }

  const winner = trickWinner(state.trick, "spades").seat;
  state.players[winner].tricks += 1;
  ctx.say(`${state.players[winner].name} took the trick.`);
  state.lastTrick = { plays: state.trick, winner };
  state.trick = [];
  state.turn = winner;
  if (player.hand.length === 0) finishRound(state, ctx);
}

export const callBridge: KitModule<CallBridgeState> = {
  id: "callBridge",

  create(seats, options, ctx) {
    const state: CallBridgeState = {
      players: seats.map((seat) => ({ ...seat, hand: [], tricks: 0, score: 0 })),
      deals: Number(options.rounds ?? 5),
      round: 1,
      dealer: 0,
      stage: "call",
      turn: 1,
      trick: [],
    };
    deal(state, ctx);
    return state;
  },

  actors(state) {
    return state.stage === "call" || state.stage === "play" ? [state.players[state.turn].id] : [];
  },

  act(state, playerId, action, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (state.stage === "call" && action.action === "call") return call(state, seat, Number(action.value), ctx);
    if (state.stage === "play" && action.action === "play") return playCard(state, seat, action.cards?.[0] ?? "", ctx);
    return "That is not possible right now.";
  },

  auto(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);

    if (state.stage === "call") {
      const hand = state.players[seat].hand;
      const count = hand.filter((card) => card.rank === "A" || (card.suit === "spades" && high(card.rank) >= high("J"))).length;
      call(state, seat, Math.max(MIN_CALL, Math.min(13, count)), ctx);
      return;
    }

    const legal = [...callBridgeLegal(state, seat)].sort((a, b) => high(a.rank) - high(b.rank));
    playCard(state, seat, legal[0].id, ctx);
  },

  status(state) {
    if (state.stage === "done") return { phase: "finished", winnerIds: state.winnerIds ?? [] };
    if (state.stage === "roundEnd") return { phase: "roundEnd", delayMs: 20_000 };
    return { phase: "playing" };
  },

  nextRound(state, ctx) {
    state.round += 1;
    state.dealer = (state.dealer + 1) % 4;
    deal(state, ctx);
  },

  view(state, playerId): KitViewBody {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const me = state.players[seat];
    const actor = state.stage === "call" || state.stage === "play" ? state.players[state.turn] : undefined;
    const myTurn = actor?.id === playerId;
    const shown = state.trick.length > 0 ? state.trick : state.lastTrick?.plays ?? [];

    return {
      headline: actor ? turnLine(actor, playerId, state.stage === "call" ? "Your call" : "Your turn") : state.summary?.title ?? "",
      hint: !myTurn
        ? undefined
        : state.stage === "call"
          ? "Win exactly your call, or one more. Calls of 8 or more score 13."
          : state.trick.length === 0
            ? "Lead any card."
            : "Follow suit. If you cannot, you must trump with a spade that wins.",
      seats: state.players.map((player, index) => ({
        id: player.id,
        name: player.name,
        count: player.hand.length,
        score: `${player.score} pts`,
        line: player.call === undefined ? undefined : `Called ${player.call} · Won ${player.tricks}`,
        acting: actor?.id === player.id,
        tags: index === state.dealer ? ["Dealer"] : undefined,
      })),
      zones: [
        {
          id: "trick",
          label: state.trick.length > 0 || !state.lastTrick ? "Trick" : `Last trick · ${state.players[state.lastTrick.winner].name} took it`,
          cards: shown.map((play) => play.card),
          owners: shown.map((play) => state.players[play.seat].name),
        },
      ],
      info: [`Deal ${state.round} of ${state.deals}`, "Spades are trump"],
      hand: me ? me.hand : [],
      playable: state.stage === "play" && myTurn ? callBridgeLegal(state, seat).map((card) => card.id) : [],
      controls:
        state.stage === "call" && myTurn
          ? [{ kind: "choice", action: "call", label: "Your call", options: Array.from({ length: 14 - MIN_CALL }, (_, index) => ({ value: index + MIN_CALL, label: String(index + MIN_CALL) })) }]
          : [],
      summary: state.stage === "roundEnd" || state.stage === "done" ? state.summary : undefined,
      standings: [...state.players].sort((a, b) => b.score - a.score).map((player) => ({ id: player.id, name: player.name, value: `${player.score} pts` })),
    };
  },
};
