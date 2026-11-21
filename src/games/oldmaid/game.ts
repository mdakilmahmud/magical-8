/**
 * Old Maid. One queen is removed, pairs are thrown out, and players take turns
 * drawing an unseen card from a neighbour. Whoever is left with the odd queen loses.
 */
import { high, makeDeck, names, shuffle, sortCards, text } from "../kit/cards";
import { turnLine } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

interface OldMaidPlayer {
  id: string;
  name: string;
  hand: KitCard[];
  pairs: number;
  gone?: boolean;
}

export interface OldMaidState {
  players: OldMaidPlayer[];
  stage: "play" | "done";
  turn: number;
  /** The last pair thrown out, for the table to see. */
  lastPair: KitCard[];
  summary?: KitSummary;
  winnerIds?: string[];
}

const sameColour = (a: KitCard, b: KitCard): boolean => ["hearts", "diamonds"].includes(a.suit) === ["hearts", "diamonds"].includes(b.suit);

/** Throws out every pair of one rank. Returns the pairs removed. */
export function discardPairs(hand: KitCard[]): KitCard[][] {
  const pairs: KitCard[][] = [];

  for (;;) {
    let found = false;
    for (let first = 0; first < hand.length && !found; first += 1) {
      // Prefer the same colour, as at the table, when three of a rank are held.
      const partners = hand.map((card, index) => ({ card, index })).filter(({ card, index }) => index > first && card.rank === hand[first].rank);
      const partner = partners.find(({ card }) => sameColour(card, hand[first])) ?? partners[0];
      if (!partner) continue;
      pairs.push([hand[first], partner.card]);
      hand.splice(partner.index, 1);
      hand.splice(first, 1);
      found = true;
    }
    if (!found) return pairs;
  }
}

const holding = (state: OldMaidState): number[] => state.players.flatMap((player, index) => (player.hand.length > 0 ? [index] : []));

function seatFrom(state: OldMaidState, from: number, direction: 1 | -1): number {
  const count = state.players.length;
  for (let step = 1; step <= count; step += 1) {
    const seat = (from + direction * step + count * count) % count;
    if (state.players[seat].hand.length > 0) return seat;
  }
  return from;
}

/** The player whose cards the current player draws from: the one before them. */
export const drawFrom = (state: OldMaidState): number => seatFrom(state, state.turn, -1);

function finishIfOver(state: OldMaidState, ctx: KitCtx): boolean {
  const left = holding(state);
  if (left.length > 1) return false;
  const loser = state.players[left[0]];
  const winners = state.players.filter((player) => player !== loser && !player.gone);
  state.stage = "done";
  state.winnerIds = winners.map((player) => player.id);
  state.summary = {
    title: "Game over",
    lines: [loser ? `${loser.name} is left holding ${loser.hand.map(text).join(" ")}: the old maid.` : "Every card was paired."],
    columns: ["Pairs"],
    rows: state.players.map((player) => ({ name: player.name, cells: [String(player.pairs)] })),
  };
  ctx.say(loser ? `${loser.name} is the old maid.` : `${names(winners.map((player) => player.name))} won.`, "win");
  return true;
}

function draw(state: OldMaidState, seat: number, position: number, ctx: KitCtx): string | void {
  const source = state.players[drawFrom(state)];
  if (!Number.isInteger(position) || position < 1 || position > source.hand.length) return "Pick one of the cards.";
  const player = state.players[seat];
  const [card] = source.hand.splice(position - 1, 1);
  player.hand.push(card);
  const pairs = discardPairs(player.hand);
  player.pairs += pairs.length;
  player.hand = sortCards(player.hand);
  // The neighbour mixes their hand, so a position tells nobody anything.
  source.hand = shuffle(source.hand, ctx.rng);

  if (pairs.length > 0) {
    state.lastPair = pairs[0];
    ctx.say(`${player.name} drew from ${source.name} and paired ${pairs[0].map(text).join(" ")}.`, "play");
  } else {
    ctx.say(`${player.name} drew a card from ${source.name}.`, "draw");
  }

  if (!finishIfOver(state, ctx)) state.turn = seatFrom(state, seat, 1);
}

export const oldMaid: KitModule<OldMaidState> = {
  id: "oldMaid",

  create(seats, _options, ctx) {
    const deck = shuffle(makeDeck().filter((card) => card.id !== "Qc"), ctx.rng);
    const state: OldMaidState = {
      players: seats.map((seat, index) => ({ ...seat, hand: deck.filter((_, position) => position % seats.length === index), pairs: 0 })),
      stage: "play",
      turn: 0,
      lastPair: [],
    };

    for (const player of state.players) {
      player.pairs = discardPairs(player.hand).length;
      player.hand = shuffle(player.hand, ctx.rng);
    }
    ctx.say("Everyone threw out their pairs.");
    state.turn = seatFrom(state, 0, 1);
    finishIfOver(state, ctx);
    return state;
  },

  actors(state) {
    return state.stage === "play" ? [state.players[state.turn].id] : [];
  },

  act(state, playerId, action, ctx) {
    if (state.stage !== "play" || action.action !== "draw") return "That is not possible right now.";
    return draw(state, state.players.findIndex((player) => player.id === playerId), Number(action.value), ctx);
  },

  auto(state, playerId, ctx) {
    const source = state.players[drawFrom(state)];
    draw(state, state.players.findIndex((player) => player.id === playerId), 1 + Math.floor(ctx.rng() * source.hand.length), ctx);
  },

  /** A leaver's cards are dealt round to the others, who pair what they can. */
  leave(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (seat < 0 || state.stage === "done") return;
    const player = state.players[seat];
    const cards = player.hand.splice(0);
    player.gone = true;
    const others = state.players.filter((each) => each !== player && !each.gone);
    if (others.length === 0) return;

    cards.forEach((card, index) => others[index % others.length].hand.push(card));
    for (const other of others) {
      other.pairs += discardPairs(other.hand).length;
      other.hand = shuffle(other.hand, ctx.rng);
    }
    if (!finishIfOver(state, ctx) && state.players[state.turn].hand.length === 0) state.turn = seatFrom(state, state.turn, 1);
  },

  status(state) {
    return state.stage === "done" ? { phase: "finished", winnerIds: state.winnerIds ?? [] } : { phase: "playing" };
  },

  nextRound() {},

  view(state, playerId): KitViewBody {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const me = state.players[seat];
    const actor = state.stage === "play" ? state.players[state.turn] : undefined;
    const myTurn = actor?.id === playerId;
    const source = state.stage === "play" ? state.players[drawFrom(state)] : undefined;

    return {
      headline: actor ? turnLine(actor, playerId) : state.summary?.title ?? "",
      hint: actor && source ? (myTurn ? `Draw one of ${source.name}’s cards. You cannot see them.` : `${actor.name} draws from ${source.name}.`) : undefined,
      seats: state.players.map((player) => ({
        id: player.id,
        name: player.name,
        count: player.hand.length,
        line: `${player.pairs} pairs`,
        acting: player.id === actor?.id,
        out: player.gone,
        tags: player.gone ? ["Left"] : player.hand.length === 0 ? ["Safe"] : undefined,
        cards: state.stage === "done" && player.hand.length > 0 ? player.hand : undefined,
      })),
      zones: [{ id: "pairs", label: "Last pair", cards: state.lastPair }],
      info: [`${state.players.reduce((sum, player) => sum + player.pairs, 0)} of 25 pairs out`],
      hand: me ? sortCards(me.hand, high) : [],
      playable: [],
      controls: myTurn && source
        ? [{ kind: "choice", action: "draw", label: `Draw from ${source.name}`, options: source.hand.map((_, index) => ({ value: index + 1, label: `Card ${index + 1}` })) }]
        : [],
      summary: state.stage === "done" ? state.summary : undefined,
      standings: [...state.players].sort((a, b) => a.hand.length - b.hand.length || b.pairs - a.pairs).map((player) => ({ id: player.id, name: player.name, value: player.hand.length === 0 ? "Safe" : `${player.hand.length} left` })),
    };
  },
};
