/**
 * Rummy (basic). Draw a card, lay down sets and runs, add to melds on the
 * table, then discard. The first player with no cards wins the hand and scores
 * the cards left in the other hands.
 */
import { low, makeDeck, shuffle, take, text } from "../kit/cards";
import { turnLine } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";
import { allMelds, cardValue, handValue, isMeld, orderMeld } from "./melds";

interface RummyPlayer {
  id: string;
  name: string;
  hand: KitCard[];
  score: number;
}

export interface RummyState {
  players: RummyPlayer[];
  target: number;
  round: number;
  dealer: number;
  stage: "draw" | "meld" | "roundEnd" | "done";
  turn: number;
  stock: KitCard[];
  discard: KitCard[];
  melds: KitCard[][];
  /** The card taken from the discard pile this turn; it cannot be discarded again. */
  taken?: string;
  /** How many times the discard pile has been turned over to make a new stock. */
  turnovers: number;
  summary?: KitSummary;
  winnerIds?: string[];
}

export function rummyHandSize(players: number): number {
  return players === 2 ? 10 : players <= 4 ? 7 : 6;
}

function sortHand(cards: KitCard[]): KitCard[] {
  return [...cards].sort((a, b) => a.suit.localeCompare(b.suit) || low(a.rank) - low(b.rank));
}

function deal(state: RummyState, ctx: KitCtx): void {
  const deck = shuffle(makeDeck(), ctx.rng);
  const size = rummyHandSize(state.players.length);
  state.players.forEach((player, index) => {
    player.hand = sortHand(deck.slice(index * size, (index + 1) * size));
  });
  const rest = deck.slice(state.players.length * size);
  state.discard = [rest[0]];
  state.stock = rest.slice(1);
  state.melds = [];
  state.taken = undefined;
  state.turnovers = 0;
  state.stage = "draw";
  state.turn = (state.dealer + 1) % state.players.length;
  state.summary = undefined;
}

/** Where a card can be added to a meld on the table, or -1. */
export function layOffTarget(state: RummyState, card: KitCard): number {
  return state.melds.findIndex((meld) => isMeld([...meld, card]));
}

function finishRound(state: RummyState, winner: number, blocked: boolean, ctx: KitCtx): void {
  const counts = state.players.map((player) => handValue(player.hand));
  const gained = blocked
    ? counts.reduce((sum, count) => sum + count - counts[winner], 0)
    : counts.reduce((sum, count) => sum + count, 0);
  const player = state.players[winner];
  player.score += gained;

  const lines = [
    blocked
      ? `The stock ran out twice. ${player.name} holds the fewest points and scores ${gained}.`
      : `${player.name} went out and scores ${gained}.`,
  ];
  const over = player.score >= state.target;

  if (over) {
    state.winnerIds = [player.id];
    state.stage = "done";
    lines.push(`${player.name} wins the game.`);
  } else {
    state.stage = "roundEnd";
  }

  ctx.say(lines[lines.length - 1], "win");
  state.summary = {
    title: over ? "Game over" : `Hand ${state.round} over`,
    lines,
    columns: ["Left in hand", "Total"],
    rows: state.players.map((entry, index) => ({ name: entry.name, cells: [String(counts[index]), String(entry.score)] })),
  };
}

function endTurn(state: RummyState): void {
  state.taken = undefined;
  state.stage = "draw";
  state.turn = (state.turn + 1) % state.players.length;
}

function drawStock(state: RummyState, seat: number, ctx: KitCtx): string | void {
  const player = state.players[seat];

  if (state.stock.length === 0) {
    if (state.turnovers >= 1 || state.discard.length < 2) {
      const counts = state.players.map((entry) => handValue(entry.hand));
      finishRound(state, counts.indexOf(Math.min(...counts)), true, ctx);
      return;
    }

    // Turn the pile over without shuffling; its top card starts the new pile.
    const top = state.discard.pop()!;
    state.stock = state.discard.reverse();
    state.discard = [top];
    state.turnovers += 1;
    ctx.say("The discard pile was turned over to make a new stock.");
  }

  player.hand = sortHand([...player.hand, state.stock.pop()!]);
  state.stage = "meld";
  ctx.say(`${player.name} drew from the stock.`, "draw");
}

function takeDiscard(state: RummyState, seat: number, ctx: KitCtx): string | void {
  const card = state.discard.pop();
  if (!card) return "The discard pile is empty.";
  const player = state.players[seat];
  player.hand = sortHand([...player.hand, card]);
  state.taken = card.id;
  state.stage = "meld";
  ctx.say(`${player.name} took ${text(card)} from the discard pile.`, "draw");
}

function meld(state: RummyState, seat: number, ids: string[], ctx: KitCtx): string | void {
  const player = state.players[seat];
  const cards = ids.map((id) => player.hand.find((card) => card.id === id));
  if (cards.some((card) => !card) || new Set(ids).size !== ids.length) return "Those cards are not in your hand.";
  if (!isMeld(cards as KitCard[])) return "A meld is three or four of a kind, or three or more in a row in one suit.";

  const picked = take(player.hand, ids)!;
  state.melds.push(orderMeld(picked));
  ctx.say(`${player.name} melded ${orderMeld(picked).map(text).join(" ")}.`, "play");
  if (player.hand.length === 0) finishRound(state, seat, false, ctx);
}

function layOff(state: RummyState, seat: number, id: string, ctx: KitCtx): string | void {
  const player = state.players[seat];
  const card = player.hand.find((candidate) => candidate.id === id);
  if (!card) return "That card is not in your hand.";
  const target = layOffTarget(state, card);
  if (target < 0) return "That card does not fit any meld on the table.";

  take(player.hand, [id]);
  state.melds[target] = orderMeld([...state.melds[target], card]);
  ctx.say(`${player.name} laid off ${text(card)}.`, "play");
  if (player.hand.length === 0) finishRound(state, seat, false, ctx);
}

function discard(state: RummyState, seat: number, id: string, ctx: KitCtx): string | void {
  const player = state.players[seat];
  if (id === state.taken && player.hand.length > 1) return "You cannot discard the card you just took from the pile.";
  const picked = take(player.hand, [id]);
  if (!picked) return "That card is not in your hand.";
  state.discard.push(picked[0]);
  ctx.say(`${player.name} discarded ${text(picked[0])}.`, "play");
  if (player.hand.length === 0) finishRound(state, seat, false, ctx);
  else endTurn(state);
}

export const rummy: KitModule<RummyState> = {
  id: "rummy",

  create(seats, options, ctx) {
    const state: RummyState = {
      players: seats.map((seat) => ({ ...seat, hand: [], score: 0 })),
      target: Number(options.target ?? 100),
      round: 1,
      dealer: 0,
      stage: "draw",
      turn: 0,
      stock: [],
      discard: [],
      melds: [],
      turnovers: 0,
    };
    deal(state, ctx);
    return state;
  },

  actors(state) {
    return state.stage === "draw" || state.stage === "meld" ? [state.players[state.turn].id] : [];
  },

  act(state, playerId, action, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const cards = action.cards ?? [];

    if (state.stage === "draw") {
      if (action.action === "stock") return drawStock(state, seat, ctx);
      if (action.action === "pile") return takeDiscard(state, seat, ctx);
    }

    if (state.stage === "meld") {
      if (action.action === "meld") return meld(state, seat, cards, ctx);
      if (action.action === "layoff" && cards.length === 1) return layOff(state, seat, cards[0], ctx);
      if (action.action === "discard" && cards.length === 1) return discard(state, seat, cards[0], ctx);
    }

    return "That is not possible right now.";
  },

  /** Plays the whole turn: draw, lay down what fits, discard the highest card. */
  auto(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const player = state.players[seat];
    const live = () => state.stage === "meld" && state.turn === seat;

    if (state.stage === "draw") drawStock(state, seat, ctx);

    while (live()) {
      const found = allMelds(player.hand)[0];
      if (!found) break;
      meld(state, seat, found.map((card) => card.id), ctx);
    }

    while (live()) {
      const fits = player.hand.find((card) => layOffTarget(state, card) >= 0);
      if (!fits) break;
      layOff(state, seat, fits.id, ctx);
    }

    if (live()) {
      const choices = player.hand.filter((card) => card.id !== state.taken).sort((a, b) => cardValue(b) - cardValue(a));
      discard(state, seat, (choices[0] ?? player.hand[0]).id, ctx);
    }
  },

  status(state) {
    if (state.stage === "done") return { phase: "finished", winnerIds: state.winnerIds ?? [] };
    if (state.stage === "roundEnd") return { phase: "roundEnd", delayMs: 20_000 };
    return { phase: "playing" };
  },

  nextRound(state, ctx) {
    state.round += 1;
    state.dealer = (state.dealer + 1) % state.players.length;
    deal(state, ctx);
  },

  view(state, playerId): KitViewBody {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const me = state.players[seat];
    const live = state.stage === "draw" || state.stage === "meld";
    const actor = live ? state.players[state.turn] : undefined;
    const myTurn = actor?.id === playerId;
    const top = state.discard[state.discard.length - 1];
    const controls: KitViewBody["controls"] = [];

    if (myTurn && state.stage === "draw") {
      controls.push({ kind: "button", action: "stock", label: "Draw from the stock", tone: "primary" });
      if (top) controls.push({ kind: "button", action: "pile", label: `Take ${text(top)}`, tone: "plain" });
    }

    if (myTurn && state.stage === "meld") {
      const melds = allMelds(me.hand).map((cards) => cards.map((card) => card.id));
      const fitting = me.hand.filter((card) => layOffTarget(state, card) >= 0).map((card) => [card.id]);
      if (melds.length > 0) controls.push({ kind: "button", action: "meld", label: "Meld", tone: "primary", cards: { min: 3, max: 13, sets: melds } });
      if (fitting.length > 0) controls.push({ kind: "button", action: "layoff", label: "Lay off", tone: "plain", cards: { min: 1, max: 1, sets: fitting } });
      controls.push({
        kind: "button",
        action: "discard",
        label: "Discard",
        tone: melds.length > 0 ? "plain" : "primary",
        cards: { min: 1, max: 1, sets: me.hand.filter((card) => card.id !== state.taken || me.hand.length === 1).map((card) => [card.id]) },
      });
    }

    return {
      headline: actor ? turnLine(actor, playerId) : state.summary?.title ?? "",
      hint: !myTurn ? undefined : state.stage === "draw" ? "Draw a card to start your turn." : "Tap cards to meld or lay off, then tap one card and discard it.",
      seats: state.players.map((player, index) => ({
        id: player.id,
        name: player.name,
        count: player.hand.length,
        score: `${player.score} pts`,
        acting: actor?.id === player.id,
        tags: index === state.dealer ? ["Dealer"] : undefined,
      })),
      zones: [
        { id: "stock", label: "Stock", cards: [], count: state.stock.length },
        { id: "discard", label: "Discard pile", cards: top ? [top] : [] },
        ...state.melds.map((cards, index) => ({ id: `meld${index}`, cards })),
      ],
      info: [`Hand ${state.round}`, `Play to ${state.target}`],
      hand: me ? me.hand : [],
      playable: [],
      controls,
      summary: state.stage === "roundEnd" || state.stage === "done" ? state.summary : undefined,
      standings: [...state.players].sort((a, b) => b.score - a.score).map((player) => ({ id: player.id, name: player.name, value: `${player.score} pts` })),
    };
  },
};

