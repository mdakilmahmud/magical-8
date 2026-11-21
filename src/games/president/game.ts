/**
 * President. Get rid of your cards by beating the cards on the table with the
 * same number of higher cards. First out is President, last is the Scum, and
 * the Scum hands over their best cards before the next deal.
 */
import type { Rank } from "../../shared/types";
import { makeDeck, names, plural, shuffle, take, texts } from "../kit/cards";
import { turnLine } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

interface PresidentPlayer {
  id: string;
  name: string;
  hand: KitCard[];
  score: number;
  /** Title from the last deal. */
  title?: string;
  /** Cards this player still has to hand back in the exchange. */
  owes?: { to: number; count: number };
}

export interface PresidentState {
  players: PresidentPlayer[];
  rounds: number;
  round: number;
  dealer: number;
  stage: "exchange" | "play" | "roundEnd" | "done";
  turn: number;
  /** The cards to beat. Empty when the next player leads. */
  pile: KitCard[];
  lastPlayer: number;
  passes: number;
  /** Seats in the order they went out this deal. */
  finished: number[];
  summary?: KitSummary;
  winnerIds?: string[];
}

const ORDER: Rank[] = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2"];

/** Threes are low and twos are high. */
export const presidentValue = (rank: Rank): number => ORDER.indexOf(rank);

const sortHand = (cards: KitCard[]): KitCard[] => [...cards].sort((a, b) => presidentValue(a.rank) - presidentValue(b.rank) || a.suit.localeCompare(b.suit));

export function presidentTitles(players: number): string[] {
  if (players <= 3) return ["President", ...Array<string>(players - 2).fill("Citizen"), "Scum"];
  return ["President", "Vice-President", ...Array<string>(players - 4).fill("Citizen"), "Vice-Scum", "Scum"];
}

function subsets(cards: KitCard[], size: number): KitCard[][] {
  if (size === 0) return [[]];
  if (cards.length < size) return [];
  const [first, ...rest] = cards;
  return [...subsets(rest, size - 1).map((set) => [first, ...set]), ...subsets(rest, size)];
}

/** Every play open to a hand: any equal cards to lead, or the same number of higher cards. */
export function presidentPlays(hand: KitCard[], pile: KitCard[]): KitCard[][] {
  const plays: KitCard[][] = [];
  const byRank = new Map<Rank, KitCard[]>();
  for (const card of hand) byRank.set(card.rank, [...(byRank.get(card.rank) ?? []), card]);

  for (const [rank, cards] of byRank) {
    if (pile.length === 0) {
      for (let size = 1; size <= cards.length; size += 1) plays.push(...subsets(cards, size));
    } else if (presidentValue(rank) > presidentValue(pile[0].rank)) {
      plays.push(...subsets(cards, pile.length));
    }
  }
  return plays;
}

const holding = (state: PresidentState): number[] => state.players.flatMap((player, index) => (player.hand.length > 0 ? [index] : []));

function nextHolder(state: PresidentState, from: number): number {
  const count = state.players.length;
  for (let step = 1; step <= count; step += 1) {
    const seat = (from + step) % count;
    if (state.players[seat].hand.length > 0) return seat;
  }
  return from;
}

function deal(state: PresidentState, ctx: KitCtx): void {
  const deck = shuffle(makeDeck(), ctx.rng);
  const count = state.players.length;
  // The cards go round one at a time from the dealer's left; some players may get one more.
  for (const player of state.players) player.hand = [];
  deck.forEach((card, index) => state.players[(state.dealer + 1 + index) % count].hand.push(card));
  for (const player of state.players) {
    player.hand = sortHand(player.hand);
    player.owes = undefined;
  }

  state.pile = [];
  state.passes = 0;
  state.summary = undefined;
  const order = state.finished;
  state.finished = [];

  if (order.length !== count) {
    state.stage = "play";
    state.turn = (state.dealer + 1) % count;
    state.lastPlayer = state.turn;
    return;
  }

  // The losers give their best cards up; the winners choose what to give back.
  const swaps = count >= 4 ? [[order[count - 1], order[0], 2], [order[count - 2], order[1], 1]] : [[order[count - 1], order[0], 1]];
  for (const [low, top, cards] of swaps) {
    const giver = state.players[low];
    const receiver = state.players[top];
    const best = giver.hand.splice(giver.hand.length - cards, cards);
    receiver.hand = sortHand([...receiver.hand, ...best]);
    receiver.owes = { to: low, count: cards };
    ctx.say(`${giver.name} gave ${receiver.name} their ${cards === 1 ? "best card" : `${cards} best cards`}.`);
  }
  state.stage = "exchange";
  state.turn = order[0];
  state.lastPlayer = order[0];
}

function endDeal(state: PresidentState, ctx: KitCtx): void {
  const count = state.players.length;
  const titles = presidentTitles(count);
  state.finished.forEach((seat, place) => {
    const player = state.players[seat];
    player.title = titles[place];
    if (place === 0) player.score += 2;
    if (place === 1 && count >= 4) player.score += 1;
  });

  const last = state.round >= state.rounds;
  const best = Math.max(...state.players.map((player) => player.score));
  const top = state.players.filter((player) => player.score === best);
  state.summary = {
    title: last ? "Game over" : `Deal ${state.round} of ${state.rounds} over`,
    lines: [
      `${state.players[state.finished[0]].name} is President and ${state.players[state.finished[count - 1]].name} is the Scum.`,
      ...(last ? [`${names(top.map((player) => player.name))} ${top.length === 1 ? "wins" : "tie"} with ${plural(best, "point")}.`] : []),
    ],
    columns: ["Rank", "Points"],
    rows: state.finished.map((seat) => ({ name: state.players[seat].name, cells: [state.players[seat].title ?? "", String(state.players[seat].score)] })),
  };

  if (last) {
    state.stage = "done";
    state.winnerIds = top.map((player) => player.id);
    ctx.say(state.summary.lines[1], "win");
  } else {
    state.stage = "roundEnd";
    ctx.say(state.summary.lines[0], "win");
  }
}

/** Moves on after a play or a pass. */
function advance(state: PresidentState, seat: number, ctx: KitCtx): void {
  const left = holding(state);
  if (left.length <= 1) {
    if (left.length === 1) {
      state.players[left[0]].hand = [];
      state.finished.push(left[0]);
    }
    return endDeal(state, ctx);
  }

  const others = left.filter((holder) => holder !== state.lastPlayer).length;
  if (state.passes >= others) {
    // Everyone else passed: the cards are cleared and the last to play leads.
    state.pile = [];
    state.passes = 0;
    state.turn = state.players[state.lastPlayer].hand.length > 0 ? state.lastPlayer : nextHolder(state, state.lastPlayer);
    ctx.say(`${state.players[state.turn].name} leads.`);
    return;
  }
  state.turn = nextHolder(state, seat);
}

function play(state: PresidentState, seat: number, ids: string[], ctx: KitCtx): string | void {
  const player = state.players[seat];
  const key = [...ids].sort().join(",");
  if (!presidentPlays(player.hand, state.pile).some((set) => set.map((card) => card.id).sort().join(",") === key)) {
    return state.pile.length === 0 ? "Lead one card, or two or more of the same rank." : `Play ${plural(state.pile.length, "higher card")} of one rank, or pass.`;
  }

  const cards = take(player.hand, ids)!;
  state.pile = cards;
  state.lastPlayer = seat;
  state.passes = 0;
  ctx.say(`${player.name} played ${texts(cards)}.`, "play");

  if (player.hand.length === 0) {
    state.finished.push(seat);
    ctx.say(`${player.name} is out of cards${state.finished.length === 1 ? " and will be President" : ""}.`, "win");
  }
  advance(state, seat, ctx);
}

function pass(state: PresidentState, seat: number, ctx: KitCtx): string | void {
  if (state.pile.length === 0) return "You are leading, so you must play.";
  state.passes += 1;
  ctx.say(`${state.players[seat].name} passed.`);
  advance(state, seat, ctx);
}

function give(state: PresidentState, seat: number, ids: string[], ctx: KitCtx): string | void {
  const player = state.players[seat];
  if (!player.owes) return "You have nothing to give.";
  if (ids.length !== player.owes.count) return `Choose ${plural(player.owes.count, "card")} to give.`;
  const cards = take(player.hand, ids);
  if (!cards) return "Choose cards from your hand.";
  const receiver = state.players[player.owes.to];
  receiver.hand = sortHand([...receiver.hand, ...cards]);
  ctx.say(`${player.name} gave ${plural(cards.length, "card")} to ${receiver.name}.`);
  player.owes = undefined;
  if (state.players.every((each) => !each.owes)) state.stage = "play";
}

export const president: KitModule<PresidentState> = {
  id: "president",

  create(seats, options, ctx) {
    const state: PresidentState = {
      players: seats.map((seat) => ({ ...seat, hand: [], score: 0 })),
      rounds: Number(options.rounds ?? 5),
      round: 1,
      dealer: 0,
      stage: "play",
      turn: 0,
      pile: [],
      lastPlayer: 0,
      passes: 0,
      finished: [],
    };
    deal(state, ctx);
    return state;
  },

  actors(state) {
    if (state.stage === "exchange") return state.players.filter((player) => player.owes).map((player) => player.id);
    return state.stage === "play" ? [state.players[state.turn].id] : [];
  },

  act(state, playerId, action, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (state.stage === "exchange" && action.action === "give") return give(state, seat, action.cards ?? [], ctx);
    if (state.stage !== "play") return "That is not possible right now.";
    if (action.action === "play") return play(state, seat, action.cards ?? [], ctx);
    if (action.action === "pass") return pass(state, seat, ctx);
    return "That is not possible right now.";
  },

  auto(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const player = state.players[seat];
    if (state.stage === "exchange") {
      // The lowest cards go back.
      give(state, seat, player.hand.slice(0, player.owes?.count ?? 0).map((card) => card.id), ctx);
      return;
    }
    const plays = presidentPlays(player.hand, state.pile);
    if (state.pile.length > 0 || plays.length === 0) pass(state, seat, ctx);
    else play(state, seat, [plays[0][0].id], ctx);
  },

  status(state) {
    if (state.stage === "done") return { phase: "finished", winnerIds: state.winnerIds ?? [] };
    if (state.stage === "roundEnd") return { phase: "roundEnd", delayMs: 15_000 };
    return { phase: "playing" };
  },

  nextRound(state, ctx) {
    state.round += 1;
    // The Scum deals, so the President is not the one to shuffle.
    state.dealer = state.finished[state.finished.length - 1] ?? (state.dealer + 1) % state.players.length;
    deal(state, ctx);
  },

  view(state, playerId): KitViewBody {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const me = state.players[seat];
    const acting = this.actors(state);
    const actor = state.stage === "play" ? state.players[state.turn] : undefined;
    const myTurn = acting.includes(playerId);
    const controls: KitViewBody["controls"] = [];
    let hint: string | undefined;

    if (state.stage === "exchange") {
      const waiting = state.players.filter((player) => player.owes);
      hint = me?.owes ? `Give ${plural(me.owes.count, "card")} of your choice to ${state.players[me.owes.to].name}.` : `${names(waiting.map((player) => player.name))} ${waiting.length === 1 ? "is" : "are"} choosing cards to give back.`;
      if (me?.owes) controls.push({ kind: "button", action: "give", label: `Give ${plural(me.owes.count, "card")}`, tone: "primary", cards: { min: me.owes.count, max: me.owes.count } });
    } else if (myTurn && me) {
      const plays = presidentPlays(me.hand, state.pile);
      hint = state.pile.length === 0 ? "Lead one card, or several of the same rank." : `Beat it with ${plural(state.pile.length, "higher card")} of one rank, or pass.`;
      if (plays.length > 0) controls.push({ kind: "button", action: "play", label: "Play", tone: "primary", cards: { min: 1, max: 4, sets: plays.map((set) => set.map((card) => card.id)) } });
      if (state.pile.length > 0) controls.push({ kind: "button", action: "pass", label: "Pass", tone: "plain" });
    }

    return {
      headline: state.stage === "exchange" ? "Card exchange" : actor ? turnLine(actor, playerId) : state.summary?.title ?? "",
      hint,
      seats: state.players.map((player, index) => ({
        id: player.id,
        name: player.name,
        count: player.hand.length,
        score: plural(player.score, "point"),
        tags: [...(player.title ? [player.title] : []), ...(state.finished.includes(index) && state.stage === "play" ? ["Out"] : [])],
        acting: acting.includes(player.id),
      })),
      zones: [{ id: "pile", label: state.pile.length > 0 ? `To beat · ${state.players[state.lastPlayer].name}` : "Lead any cards", cards: state.pile }],
      info: [`Deal ${state.round} of ${state.rounds}`, "2 is high, 3 is low"],
      hand: me ? me.hand : [],
      playable: [],
      controls,
      summary: state.stage === "roundEnd" || state.stage === "done" ? state.summary : undefined,
      standings: [...state.players].sort((a, b) => b.score - a.score).map((player) => ({ id: player.id, name: player.name, value: plural(player.score, "point") })),
    };
  },
};
