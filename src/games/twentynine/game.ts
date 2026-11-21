/**
 * Twenty-Nine. Four players in two partnerships with 32 cards (7 to ace).
 * Jack and nine are the top cards. The highest bidder picks a hidden trump.
 */
import type { Rank, Suit } from "../../shared/types";
import { makeDeck, shuffle, sortCards, SUIT_NAME, SUIT_SYMBOL, SUITS, take, text } from "../kit/cards";
import { trickWinner, turnLine, type TrickPlay } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

const ORDER: Rank[] = ["7", "8", "Q", "K", "10", "A", "9", "J"];
const POINTS: Partial<Record<Rank, number>> = { J: 3, "9": 2, A: 1, "10": 1 };
export const MIN_BID = 16;
export const MAX_BID = 28;

export const power = (rank: Rank): number => ORDER.indexOf(rank);
export const cardPoints = (card: KitCard): number => POINTS[card.rank] ?? 0;

interface Player {
  id: string;
  name: string;
  hand: KitCard[];
  passed: boolean;
}

export interface TwentyNineState {
  players: Player[];
  /** Game points needed to win; the same number below zero loses. */
  target: number;
  round: number;
  dealer: number;
  stage: "bid" | "trump" | "play" | "roundEnd" | "done";
  turn: number;
  /** Cards kept back until the trump is chosen. */
  stock: KitCard[];
  bid: number;
  bidder: number;
  /** Points the bidding side needs, after any pair. */
  goal: number;
  trump?: Suit;
  trumpShown: boolean;
  pairBy?: number;
  trick: TrickPlay[];
  lastTrick?: { plays: TrickPlay[]; winner: number };
  points: [number, number];
  game: [number, number];
  summary?: KitSummary;
  winnerIds?: string[];
}

const team = (seat: number): number => seat % 2;

function teamName(state: TwentyNineState, side: number): string {
  return `${state.players[side].name} & ${state.players[side + 2].name}`;
}

function deal(state: TwentyNineState, ctx: KitCtx): void {
  const deck = shuffle(makeDeck(1, ORDER), ctx.rng);
  state.players.forEach((player, index) => {
    player.hand = sortCards(deck.slice(index * 4, (index + 1) * 4), power);
    player.passed = false;
  });
  state.stock = deck.slice(16);
  state.stage = "bid";
  state.turn = (state.dealer + 1) % 4;
  state.bid = 0;
  state.bidder = -1;
  state.goal = 0;
  state.trump = undefined;
  state.trumpShown = false;
  state.pairBy = undefined;
  state.trick = [];
  state.lastTrick = undefined;
  state.points = [0, 0];
  state.summary = undefined;
}

function nextBidder(state: TwentyNineState, from: number): number {
  for (let step = 1; step <= 4; step += 1) {
    const seat = (from + step) % 4;
    if (!state.players[seat].passed) return seat;
  }
  return from;
}

function endAuction(state: TwentyNineState, ctx: KitCtx): void {
  state.goal = state.bid;
  state.stage = "trump";
  state.turn = state.bidder;
  ctx.say(`${state.players[state.bidder].name} won the bidding at ${state.bid} and chooses the trump.`);
}

function bid(state: TwentyNineState, seat: number, value: number, ctx: KitCtx): string | void {
  const least = Math.max(MIN_BID, state.bid + 1);
  if (!Number.isInteger(value) || value < least || value > MAX_BID) return `Bid from ${least} to ${MAX_BID}, or pass.`;
  state.bid = value;
  state.bidder = seat;
  ctx.say(`${state.players[seat].name} bid ${value}.`);
  const next = nextBidder(state, seat);
  if (next === seat || value === MAX_BID) endAuction(state, ctx);
  else state.turn = next;
}

/** The dealer may not pass when the other three already have. */
function mustBid(state: TwentyNineState, seat: number): boolean {
  return state.bidder < 0 && state.players.filter((player, index) => index !== seat && player.passed).length === 3;
}

function pass(state: TwentyNineState, seat: number, ctx: KitCtx): string | void {
  if (mustBid(state, seat)) return `Everyone else passed, so you must bid ${MIN_BID}.`;
  state.players[seat].passed = true;
  ctx.say(`${state.players[seat].name} passed.`);
  const left = state.players.filter((player) => !player.passed).length;
  if (state.bidder >= 0 && left === 1) endAuction(state, ctx);
  else state.turn = nextBidder(state, seat);
}

function chooseTrump(state: TwentyNineState, seat: number, suit: string, ctx: KitCtx): string | void {
  if (!SUITS.includes(suit as Suit)) return "Choose one of the four suits.";
  state.trump = suit as Suit;
  ctx.say(`${state.players[seat].name} chose a trump and kept it hidden.`);
  state.players.forEach((player, index) => {
    player.hand = sortCards([...player.hand, ...state.stock.slice(index * 4, (index + 1) * 4)], power);
  });
  state.stock = [];
  state.stage = "play";
  state.turn = (state.dealer + 1) % 4;
}

export function twentyNineLegal(state: TwentyNineState, seat: number): KitCard[] {
  const hand = state.players[seat].hand;
  if (state.trick.length === 0) return hand;
  const following = hand.filter((card) => card.suit === state.trick[0].card.suit);
  return following.length > 0 ? following : hand;
}

/** The first player who cannot follow suit has the trump shown before they play. */
function showTrumpIfNeeded(state: TwentyNineState, ctx: KitCtx): void {
  if (state.trumpShown || state.trick.length === 0 || !state.trump) return;
  const player = state.players[state.turn];
  if (player.hand.some((card) => card.suit === state.trick[0].card.suit)) return;
  state.trumpShown = true;
  ctx.say(`${player.name} cannot follow suit. The trump is ${SUIT_NAME[state.trump]}.`, "alert");
}

/** King and queen of trumps in one hand, declared once that side has won a trick. */
function declarePair(state: TwentyNineState, winningSide: number, ctx: KitCtx): void {
  if (!state.trumpShown || state.pairBy !== undefined) return;

  for (const seat of [winningSide, winningSide + 2]) {
    const hand = state.players[seat].hand;
    const holds = (rank: Rank) => hand.some((card) => card.suit === state.trump && card.rank === rank);
    if (!holds("K") || !holds("Q")) continue;

    state.pairBy = seat;
    const own = team(seat) === team(state.bidder);
    state.goal = own ? Math.max(MIN_BID, state.goal - 4) : Math.min(MAX_BID, state.goal + 4);
    ctx.say(`${state.players[seat].name} declared the pair. The bid is now ${state.goal}.`, "alert");
    return;
  }
}

function finishRound(state: TwentyNineState, ctx: KitCtx): void {
  const side = team(state.bidder);
  const made = state.points[side] >= state.goal;
  state.game[side] += made ? 1 : -1;

  const lines = [
    `${teamName(state, side)} needed ${state.goal} and took ${state.points[side]}: ${made ? "made it, +1" : "failed, −1"}.`,
  ];
  let winner: number | undefined;
  for (const candidate of [0, 1]) {
    if (state.game[candidate] >= state.target) winner = candidate;
    if (state.game[candidate] <= -state.target) winner = 1 - candidate;
  }

  if (winner !== undefined) {
    state.winnerIds = [state.players[winner].id, state.players[winner + 2].id];
    state.stage = "done";
    lines.push(`${teamName(state, winner)} win the game.`);
    ctx.say(`${teamName(state, winner)} win the game.`, "win");
  } else {
    state.stage = "roundEnd";
    ctx.say(lines[0], "win");
  }

  state.summary = {
    title: winner !== undefined ? "Game over" : `Deal ${state.round} over`,
    lines,
    columns: ["Card points", "Game points"],
    rows: [0, 1].map((index) => ({ name: teamName(state, index), cells: [String(state.points[index]), String(state.game[index])] })),
  };
}

function playCard(state: TwentyNineState, seat: number, cardId: string, ctx: KitCtx): string | void {
  const card = twentyNineLegal(state, seat).find((candidate) => candidate.id === cardId);
  if (!card) return "You cannot play that card now.";

  const player = state.players[seat];
  take(player.hand, [cardId]);
  state.trick.push({ seat, card });
  ctx.say(`${player.name} played ${text(card)}.`, "play");

  if (state.trick.length < 4) {
    state.turn = (seat + 1) % 4;
    showTrumpIfNeeded(state, ctx);
    return;
  }

  const winner = trickWinner(state.trick, state.trumpShown ? state.trump : undefined, power).seat;
  const points = state.trick.reduce((sum, play) => sum + cardPoints(play.card), 0);
  state.points[team(winner)] += points;
  ctx.say(`${state.players[winner].name} took the trick${points > 0 ? ` (${points})` : ""}.`);
  state.lastTrick = { plays: state.trick, winner };
  state.trick = [];
  state.turn = winner;
  declarePair(state, team(winner), ctx);
  if (player.hand.length === 0) finishRound(state, ctx);
}

export const twentyNine: KitModule<TwentyNineState> = {
  id: "twentyNine",

  create(seats, options, ctx) {
    const state: TwentyNineState = {
      players: seats.map((seat) => ({ ...seat, hand: [], passed: false })),
      target: Number(options.target ?? 6),
      round: 1,
      dealer: 0,
      stage: "bid",
      turn: 1,
      stock: [],
      bid: 0,
      bidder: -1,
      goal: 0,
      trumpShown: false,
      trick: [],
      points: [0, 0],
      game: [0, 0],
    };
    deal(state, ctx);
    return state;
  },

  actors(state) {
    return state.stage === "bid" || state.stage === "trump" || state.stage === "play" ? [state.players[state.turn].id] : [];
  },

  act(state, playerId, action, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (state.stage === "bid" && action.action === "bid") return bid(state, seat, Number(action.value), ctx);
    if (state.stage === "bid" && action.action === "pass") return pass(state, seat, ctx);
    if (state.stage === "trump" && action.action === "trump") return chooseTrump(state, seat, String(action.value), ctx);
    if (state.stage === "play" && action.action === "play") return playCard(state, seat, action.cards?.[0] ?? "", ctx);
    return "That is not possible right now.";
  },

  auto(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const hand = state.players[seat].hand;

    if (state.stage === "bid") {
      if (mustBid(state, seat)) bid(state, seat, MIN_BID, ctx);
      else pass(state, seat, ctx);
    } else if (state.stage === "trump") {
      const best = [...SUITS].sort((a, b) => hand.filter((card) => card.suit === b).length - hand.filter((card) => card.suit === a).length)[0];
      chooseTrump(state, seat, best, ctx);
    } else {
      const legal = [...twentyNineLegal(state, seat)].sort((a, b) => power(a.rank) - power(b.rank));
      playCard(state, seat, legal[0].id, ctx);
    }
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
    const live = state.stage === "bid" || state.stage === "trump" || state.stage === "play";
    const actor = live ? state.players[state.turn] : undefined;
    const myTurn = actor?.id === playerId;
    const shown = state.trick.length > 0 ? state.trick : state.lastTrick?.plays ?? [];
    const least = Math.max(MIN_BID, state.bid + 1);
    const controls: KitViewBody["controls"] = [];

    if (myTurn && state.stage === "bid") {
      controls.push({
        kind: "choice",
        action: "bid",
        label: "Your bid",
        options: Array.from({ length: MAX_BID - least + 1 }, (_, index) => ({ value: least + index, label: String(least + index) })),
      });
      if (!mustBid(state, seat)) controls.push({ kind: "button", action: "pass", label: "Pass", tone: "plain" });
    }

    if (myTurn && state.stage === "trump") {
      controls.push({ kind: "choice", action: "trump", label: "Choose the trump", options: SUITS.map((suit) => ({ value: suit, label: `${SUIT_SYMBOL[suit]} ${SUIT_NAME[suit]}` })) });
    }

    const trumpLine = !state.trump
      ? undefined
      : state.trumpShown
        ? `Trump ${SUIT_SYMBOL[state.trump]} ${SUIT_NAME[state.trump]}`
        : seat === state.bidder
          ? `Your hidden trump ${SUIT_SYMBOL[state.trump]} ${SUIT_NAME[state.trump]}`
          : "Trump hidden";

    return {
      headline: actor
        ? turnLine(actor, playerId, state.stage === "bid" ? "Your bid" : state.stage === "trump" ? "Choose the trump" : "Your turn")
        : state.summary?.title ?? "",
      hint: !myTurn
        ? undefined
        : state.stage === "bid"
          ? `Bid the card points your side will take, out of ${MAX_BID}.`
          : state.stage === "trump"
            ? "Only you will know the trump until someone cannot follow suit."
            : state.trick.length === 0 ? "Lead a card." : "Follow suit if you can.",
      seats: state.players.map((player, index) => ({
        id: player.id,
        name: player.name,
        team: team(index),
        count: player.hand.length,
        score: `${state.game[team(index)]} game pts`,
        line: state.stage === "bid" ? (player.passed ? "Passed" : index === state.bidder ? `Bid ${state.bid}` : undefined) : `${state.points[team(index)]} card pts`,
        acting: actor?.id === player.id,
        tags: [index === state.dealer ? "Dealer" : "", index === state.bidder && state.stage !== "bid" ? `Bidder ${state.goal}` : "", index === state.pairBy ? "Pair" : ""].filter(Boolean),
      })),
      zones: [
        {
          id: "trick",
          label: state.trick.length > 0 || !state.lastTrick ? "Trick" : `Last trick · ${state.players[state.lastTrick.winner].name} took it`,
          cards: shown.map((play) => play.card),
          owners: shown.map((play) => state.players[play.seat].name),
        },
      ],
      info: [`Deal ${state.round}`, `First to ${state.target}`, state.bidder >= 0 ? `Bid ${state.goal || state.bid}` : "No bid yet", trumpLine ?? ""].filter(Boolean),
      hand: me ? me.hand : [],
      playable: state.stage === "play" && myTurn ? twentyNineLegal(state, seat).map((card) => card.id) : [],
      controls,
      summary: state.stage === "roundEnd" || state.stage === "done" ? state.summary : undefined,
      standings: [0, 1]
        .sort((a, b) => state.game[b] - state.game[a])
        .flatMap((side) => [state.players[side], state.players[side + 2]].map((player) => ({ id: player.id, name: player.name, value: `${state.game[side]} game pts` }))),
    };
  },
};
