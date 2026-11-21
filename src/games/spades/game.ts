/**
 * Spades. Four players in two partnerships, spades always trump.
 * Each player bids tricks; partners' bids are added into one contract.
 */
import { high, makeDeck, shuffle, sortCards, take, text } from "../kit/cards";
import { trickWinner, turnLine, type TrickPlay } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

interface SpadesPlayer {
  id: string;
  name: string;
  hand: KitCard[];
  bid?: number;
  tricks: number;
}

export interface SpadesState {
  players: SpadesPlayer[];
  target: number;
  round: number;
  dealer: number;
  stage: "bid" | "play" | "roundEnd" | "done";
  turn: number;
  trick: TrickPlay[];
  lastTrick?: { plays: TrickPlay[]; winner: number };
  broken: boolean;
  scores: [number, number];
  bags: [number, number];
  summary?: KitSummary;
  winnerIds?: string[];
}

export const LOSING_SCORE = -200;
const team = (seat: number): number => seat % 2;

function deal(state: SpadesState, ctx: KitCtx): void {
  const deck = shuffle(makeDeck(), ctx.rng);
  state.players.forEach((player, index) => {
    player.hand = sortCards(deck.slice(index * 13, (index + 1) * 13));
    player.bid = undefined;
    player.tricks = 0;
  });
  state.stage = "bid";
  state.turn = (state.dealer + 1) % 4;
  state.trick = [];
  state.lastTrick = undefined;
  state.broken = false;
  state.summary = undefined;
}

export function spadesLegal(state: SpadesState, seat: number): KitCard[] {
  const hand = state.players[seat].hand;

  if (state.trick.length === 0) {
    const others = hand.filter((card) => card.suit !== "spades");
    return state.broken || others.length === 0 ? hand : others;
  }

  const following = hand.filter((card) => card.suit === state.trick[0].card.suit);
  return following.length > 0 ? following : hand;
}

function teamName(state: SpadesState, side: number): string {
  return `${state.players[side].name} & ${state.players[side + 2].name}`;
}

function finishRound(state: SpadesState, ctx: KitCtx): void {
  const rows: KitSummary["rows"] = [];
  const lines: string[] = [];

  for (const side of [0, 1]) {
    const members = [state.players[side], state.players[side + 2]];
    let gained = 0;
    let contract = 0;
    let made = 0;
    let bags = 0;

    for (const member of members) {
      if (member.bid === 0) {
        if (member.tricks === 0) {
          gained += 100;
          lines.push(`${member.name} made nil: +100.`);
        } else {
          gained -= 100;
          // Tricks from a failed nil do not help the contract, but they are bags.
          bags += member.tricks;
          lines.push(`${member.name} failed nil: −100.`);
        }
      } else {
        contract += member.bid ?? 0;
        made += member.tricks;
      }
    }

    if (contract > 0) {
      if (made >= contract) {
        gained += contract * 10;
        bags += made - contract;
      } else {
        gained -= contract * 10;
      }
    }

    gained += bags;
    state.bags[side] += bags;

    if (state.bags[side] >= 10) {
      state.bags[side] -= 10;
      gained -= 100;
      lines.push(`${teamName(state, side)} collected ten bags: −100.`);
    }

    state.scores[side] += gained;
    rows.push({
      name: teamName(state, side),
      cells: [String(contract), String(members[0].tricks + members[1].tricks), `${gained >= 0 ? "+" : "−"}${Math.abs(gained)}`, String(state.scores[side])],
    });
  }

  const [a, b] = state.scores;
  // Reaching the target wins; falling to −200 loses.
  const over = (Math.max(a, b) >= state.target || Math.min(a, b) <= LOSING_SCORE) && a !== b;

  if (over) {
    const side = a > b ? 0 : 1;
    state.winnerIds = [state.players[side].id, state.players[side + 2].id];
    state.stage = "done";
    lines.push(`${teamName(state, side)} win the game.`);
    ctx.say(`${teamName(state, side)} win the game.`, "win");
  } else {
    state.stage = "roundEnd";
    ctx.say(`Hand ${state.round} is over.`, "win");
  }

  state.summary = { title: over ? "Game over" : `Hand ${state.round} over`, lines, columns: ["Bid", "Tricks", "This hand", "Total"], rows };
}

function bid(state: SpadesState, seat: number, value: number, ctx: KitCtx): string | void {
  if (!Number.isInteger(value) || value < 0 || value > 13) return "Bid a number from nil to 13.";
  const player = state.players[seat];
  player.bid = value;
  ctx.say(`${player.name} bid ${value === 0 ? "nil" : value}.`);
  state.turn = (seat + 1) % 4;
  if (state.players.every((candidate) => candidate.bid !== undefined)) {
    state.stage = "play";
    state.turn = (state.dealer + 1) % 4;
  }
}

function playCard(state: SpadesState, seat: number, cardId: string, ctx: KitCtx): string | void {
  const card = spadesLegal(state, seat).find((candidate) => candidate.id === cardId);
  if (!card) return "You cannot play that card now.";

  const player = state.players[seat];
  take(player.hand, [cardId]);
  state.trick.push({ seat, card });
  if (card.suit === "spades" && !state.broken) {
    state.broken = true;
    ctx.say("Spades are broken.");
  }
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

export const spades: KitModule<SpadesState> = {
  id: "spades",

  create(seats, options, ctx) {
    const state: SpadesState = {
      players: seats.map((seat) => ({ ...seat, hand: [], tricks: 0 })),
      target: Number(options.target ?? 500),
      round: 1,
      dealer: 0,
      stage: "bid",
      turn: 1,
      trick: [],
      broken: false,
      scores: [0, 0],
      bags: [0, 0],
    };
    deal(state, ctx);
    return state;
  },

  actors(state) {
    return state.stage === "bid" || state.stage === "play" ? [state.players[state.turn].id] : [];
  },

  act(state, playerId, action, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (state.stage === "bid" && action.action === "bid") return bid(state, seat, Number(action.value), ctx);
    if (state.stage === "play" && action.action === "play") return playCard(state, seat, action.cards?.[0] ?? "", ctx);
    return "That is not possible right now.";
  },

  auto(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);

    if (state.stage === "bid") {
      // A cautious count: aces, kings and long spades.
      const hand = state.players[seat].hand;
      const count = hand.filter((card) => card.rank === "A" || card.rank === "K").length + Math.max(0, hand.filter((card) => card.suit === "spades").length - 3);
      bid(state, seat, Math.max(1, Math.min(13, count)), ctx);
      return;
    }

    const legal = [...spadesLegal(state, seat)].sort((a, b) => high(a.rank) - high(b.rank));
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
    const actor = state.stage === "bid" || state.stage === "play" ? state.players[state.turn] : undefined;
    const myTurn = actor?.id === playerId;
    const shown = state.trick.length > 0 ? state.trick : state.lastTrick?.plays ?? [];

    return {
      headline: actor ? turnLine(actor, playerId, state.stage === "bid" ? "Your bid" : "Your turn") : state.summary?.title ?? "",
      hint: !myTurn
        ? undefined
        : state.stage === "bid"
          ? "How many tricks will you take? Nil means none at all."
          : state.trick.length === 0
            ? state.broken ? "Lead a card." : "Lead a card. Spades cannot be led until they are broken."
            : "Follow suit if you can.",
      seats: state.players.map((player, index) => ({
        id: player.id,
        name: player.name,
        team: team(index),
        count: player.hand.length,
        score: `${state.scores[team(index)]} pts`,
        line: player.bid === undefined ? undefined : `Bid ${player.bid === 0 ? "nil" : player.bid} · Won ${player.tricks}`,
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
      info: [
        `Hand ${state.round}`,
        `Play to ${state.target}`,
        `Bags ${state.bags[0]} / ${state.bags[1]}`,
        state.broken ? "Spades broken" : "Spades not broken",
      ],
      hand: me ? me.hand : [],
      playable: state.stage === "play" && myTurn ? spadesLegal(state, seat).map((card) => card.id) : [],
      controls:
        state.stage === "bid" && myTurn
          ? [{ kind: "choice", action: "bid", label: "Your bid", options: Array.from({ length: 14 }, (_, value) => ({ value, label: value === 0 ? "Nil" : String(value) })) }]
          : [],
      summary: state.stage === "roundEnd" || state.stage === "done" ? state.summary : undefined,
      standings: [0, 1]
        .sort((a, b) => state.scores[b] - state.scores[a])
        .flatMap((side) => [state.players[side], state.players[side + 2]].map((player) => ({ id: player.id, name: player.name, value: `${state.scores[side]} pts` }))),
    };
  },
};
