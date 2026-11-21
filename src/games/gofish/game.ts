/**
 * Go Fish. Ask another player for a rank you hold. Get cards and go again;
 * get none and draw from the pool. Four of a rank is a book; most books wins.
 */
import type { Rank } from "../../shared/types";
import { high, makeDeck, names, plural, shuffle } from "../kit/cards";
import { turnLine } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";
import { rankWord } from "../bluff/game";

interface FishPlayer {
  id: string;
  name: string;
  hand: KitCard[];
  books: Rank[];
}

export interface GoFishState {
  players: FishPlayer[];
  stage: "play" | "done";
  turn: number;
  pool: KitCard[];
  summary?: KitSummary;
  winnerIds?: string[];
}

export const goFishHandSize = (players: number): number => (players <= 3 ? 7 : 5);

const sortHand = (cards: KitCard[]): KitCard[] => [...cards].sort((a, b) => high(a.rank) - high(b.rank) || a.suit.localeCompare(b.suit));

/** Lays down any complete set of four. */
function layBooks(player: FishPlayer, ctx: KitCtx): void {
  for (const rank of [...new Set(player.hand.map((card) => card.rank))]) {
    if (player.hand.filter((card) => card.rank === rank).length < 4) continue;
    player.hand = player.hand.filter((card) => card.rank !== rank);
    player.books.push(rank);
    ctx.say(`${player.name} laid down a book of ${rankWord(rank)}.`, "win");
  }
  player.hand = sortHand(player.hand);
}

function finish(state: GoFishState, ctx: KitCtx): void {
  const best = Math.max(...state.players.map((player) => player.books.length));
  const top = state.players.filter((player) => player.books.length === best);
  state.stage = "done";
  state.winnerIds = top.map((player) => player.id);
  state.summary = {
    title: "Game over",
    lines: [`${names(top.map((player) => player.name))} ${top.length === 1 ? "wins" : "tie"} with ${plural(best, "book")}.`],
    columns: ["Books"],
    rows: state.players.map((player) => ({ name: player.name, cells: [String(player.books.length)] })),
  };
  ctx.say(state.summary.lines[0], "win");
}

/** Finds the next player who can take a turn, refilling an empty hand from the pool. */
function settleTurn(state: GoFishState, from: number, ctx: KitCtx): void {
  if (state.players.reduce((sum, player) => sum + player.books.length, 0) === 13) return finish(state, ctx);
  const count = state.players.length;

  for (let step = 0; step < count; step += 1) {
    const seat = (from + step) % count;
    const player = state.players[seat];
    if (player.hand.length === 0 && state.pool.length > 0) {
      player.hand.push(state.pool.pop()!);
      ctx.say(`${player.name} had no cards and drew one.`, "draw");
    }
    if (player.hand.length > 0) {
      state.turn = seat;
      return;
    }
  }
  finish(state, ctx);
}

const askable = (state: GoFishState, seat: number): FishPlayer[] => state.players.filter((player, index) => index !== seat && player.hand.length > 0);

function fish(state: GoFishState, seat: number, wanted: Rank | undefined, ctx: KitCtx): void {
  const player = state.players[seat];
  const card = state.pool.pop();
  if (card) player.hand.push(card);
  const lucky = card !== undefined && card.rank === wanted;
  if (lucky) ctx.say(`${player.name} fished the ${rankWord(card.rank).replace(/s$/, "")} they asked for and goes again.`, "draw");
  else if (card) ctx.say(`${player.name} went fishing.`, "draw");
  layBooks(player, ctx);
  settleTurn(state, lucky ? seat : (seat + 1) % state.players.length, ctx);
}

function ask(state: GoFishState, seat: number, targetId: string, cardId: string, ctx: KitCtx): string | void {
  const player = state.players[seat];
  const card = player.hand.find((candidate) => candidate.id === cardId);
  if (!card) return "Tap a card of the rank you want to ask for.";
  const target = askable(state, seat).find((candidate) => candidate.id === targetId);
  if (!target) return "Choose a player who still has cards.";

  const given = target.hand.filter((candidate) => candidate.rank === card.rank);
  if (given.length === 0) {
    ctx.say(`${player.name} asked ${target.name} for ${rankWord(card.rank)}. Go fish!`, "alert");
    fish(state, seat, card.rank, ctx);
    return;
  }

  target.hand = target.hand.filter((candidate) => candidate.rank !== card.rank);
  player.hand.push(...given);
  ctx.say(`${player.name} asked ${target.name} for ${rankWord(card.rank)} and got ${given.length}.`, "play");
  layBooks(player, ctx);
  settleTurn(state, seat, ctx);
}

export const goFish: KitModule<GoFishState> = {
  id: "goFish",

  create(seats, _options, ctx) {
    const deck = shuffle(makeDeck(), ctx.rng);
    const size = goFishHandSize(seats.length);
    const state: GoFishState = {
      players: seats.map((seat, index) => ({ ...seat, hand: deck.slice(index * size, (index + 1) * size), books: [] })),
      stage: "play",
      turn: 0,
      pool: deck.slice(seats.length * size),
    };
    for (const player of state.players) layBooks(player, ctx);
    settleTurn(state, seats.length > 1 ? 1 : 0, ctx);
    return state;
  },

  actors(state) {
    return state.stage === "play" ? [state.players[state.turn].id] : [];
  },

  act(state, playerId, action, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (state.stage !== "play") return "That is not possible right now.";
    if (action.action === "ask") return ask(state, seat, String(action.value), action.cards?.[0] ?? "", ctx);
    if (action.action === "fish" && askable(state, seat).length === 0) return fish(state, seat, undefined, ctx);
    return "That is not possible right now.";
  },

  auto(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const others = askable(state, seat);
    if (others.length === 0) fish(state, seat, undefined, ctx);
    else ask(state, seat, others[Math.floor(ctx.rng() * others.length)].id, state.players[seat].hand[0].id, ctx);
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
    const others = myTurn ? askable(state, seat) : [];
    const controls: KitViewBody["controls"] = [];

    if (myTurn && others.length > 0) {
      controls.push({ kind: "choice", action: "ask", label: "Ask for the rank you tapped", options: others.map((player) => ({ value: player.id, label: player.name })), cards: { min: 1, max: 1 } });
    } else if (myTurn) {
      controls.push({ kind: "button", action: "fish", label: "Draw a card", tone: "primary" });
    }

    return {
      headline: actor ? turnLine(actor, playerId) : state.summary?.title ?? "",
      hint: myTurn ? (others.length > 0 ? "Tap a card, then choose who to ask for that rank." : "Nobody else has cards, so draw.") : undefined,
      seats: state.players.map((player) => ({
        id: player.id,
        name: player.name,
        count: player.hand.length,
        score: plural(player.books.length, "book"),
        line: player.books.length > 0 ? player.books.join(" ") : undefined,
        acting: player.id === actor?.id,
      })),
      zones: [{ id: "pool", label: "Pool", cards: [], count: state.pool.length }],
      info: [`${state.players.reduce((sum, player) => sum + player.books.length, 0)} of 13 books made`],
      hand: me ? me.hand : [],
      playable: [],
      controls,
      summary: state.stage === "done" ? state.summary : undefined,
      standings: [...state.players].sort((a, b) => b.books.length - a.books.length).map((player) => ({ id: player.id, name: player.name, value: plural(player.books.length, "book") })),
    };
  },
};
