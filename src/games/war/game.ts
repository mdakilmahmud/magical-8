/**
 * War. Two players split the pack and turn their top cards together. The
 * higher card takes both; equal cards mean war: three face down, one face up.
 */
import { high, makeDeck, plural, shuffle, text } from "../kit/cards";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

interface WarPlayer {
  id: string;
  name: string;
  pile: KitCard[];
  ready: boolean;
  /** Face-up cards from the last battle, newest last. */
  shown: KitCard[];
}

export interface WarState {
  players: WarPlayer[];
  stage: "play" | "done";
  battles: number;
  /** Ends the game after this many battles. 0 plays until one player has every card. */
  limit: number;
  note: string;
  summary?: KitSummary;
  winnerIds?: string[];
}

function finish(state: WarState, winner: number, ctx: KitCtx): void {
  const player = state.players[winner];
  state.stage = "done";
  state.winnerIds = [player.id];
  state.summary = { title: "Game over", lines: [`${player.name} holds every card and wins after ${plural(state.battles, "battle")}.`] };
  ctx.say(`${player.name} won the war.`, "win");
}

function finishOnCount(state: WarState, ctx: KitCtx): void {
  const [a, b] = state.players;
  const top = a.pile.length === b.pile.length ? [a, b] : [a.pile.length > b.pile.length ? a : b];
  state.stage = "done";
  state.winnerIds = top.map((player) => player.id);
  state.summary = {
    title: "Game over",
    lines: [top.length === 2 ? `${plural(state.battles, "battle")} played and the cards are level: a tie.` : `${top[0].name} holds more cards after ${plural(state.battles, "battle")} and wins.`],
  };
  ctx.say(state.summary.lines[0], "win");
}

/** Both players turn a card; wars repeat until one side wins the lot. */
function battle(state: WarState, ctx: KitCtx): void {
  const [a, b] = state.players;
  const pot: KitCard[] = [];
  a.shown = [];
  b.shown = [];
  state.battles += 1;
  let wars = 0;

  for (;;) {
    // A player with no card left to turn fights on with the last one shown.
    for (const player of [a, b]) {
      const card = player.pile.shift();
      if (card) {
        pot.push(card);
        player.shown.push(card);
      }
    }

    const mine = a.shown[a.shown.length - 1];
    const theirs = b.shown[b.shown.length - 1];
    const difference = high(mine.rank) - high(theirs.rank);

    if (difference !== 0) {
      const winner = difference > 0 ? a : b;
      // Won cards go under the pile in no particular order.
      winner.pile.push(...shuffle(pot, ctx.rng));
      state.note = `${winner.name} took ${plural(pot.length, "card")} with ${text(difference > 0 ? mine : theirs)} over ${text(difference > 0 ? theirs : mine)}${wars > 0 ? ` after ${wars === 1 ? "a war" : `${wars} wars`}` : ""}.`;
      ctx.say(state.note, wars > 0 ? "alert" : "play");
      break;
    }

    if (a.pile.length === 0 && b.pile.length === 0) {
      // Nothing left to fight with: each takes back what they put in.
      const half = shuffle(pot, ctx.rng);
      a.pile.push(...half.slice(0, Math.ceil(half.length / 2)));
      b.pile.push(...half.slice(Math.ceil(half.length / 2)));
      state.note = "A war with no cards left: the cards were split.";
      ctx.say(state.note);
      break;
    }

    wars += 1;
    for (const player of [a, b]) {
      // Three face down, keeping one back to turn up.
      const down = Math.min(3, Math.max(0, player.pile.length - 1));
      pot.push(...player.pile.splice(0, down));
    }
  }

  a.ready = false;
  b.ready = false;
  if (a.pile.length === 0) finish(state, 1, ctx);
  else if (b.pile.length === 0) finish(state, 0, ctx);
  else if (state.limit > 0 && state.battles >= state.limit) finishOnCount(state, ctx);
}

function flip(state: WarState, seat: number, ctx: KitCtx): string | void {
  const player = state.players[seat];
  if (player.ready) return "Wait for the other player.";
  player.ready = true;
  if (state.players.every((each) => each.ready)) battle(state, ctx);
}

export const war: KitModule<WarState> = {
  id: "war",

  create(seats, options, ctx) {
    const deck = shuffle(makeDeck(), ctx.rng);
    return {
      limit: Number(options.rounds ?? 0),
      players: seats.map((seat, index) => ({ ...seat, pile: deck.filter((_, position) => position % seats.length === index), ready: false, shown: [] })),
      stage: "play",
      battles: 0,
      note: "",
    };
  },

  actors(state) {
    return state.stage === "play" ? state.players.filter((player) => !player.ready).map((player) => player.id) : [];
  },

  act(state, playerId, action, ctx) {
    if (state.stage !== "play" || action.action !== "flip") return "That is not possible right now.";
    return flip(state, state.players.findIndex((player) => player.id === playerId), ctx);
  },

  auto(state, playerId, ctx) {
    flip(state, state.players.findIndex((player) => player.id === playerId), ctx);
  },

  leave(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (seat < 0 || state.stage === "done") return;
    const other = state.players[1 - seat];
    other.pile.push(...state.players[seat].pile.splice(0));
    finish(state, 1 - seat, ctx);
  },

  status(state) {
    return state.stage === "done" ? { phase: "finished", winnerIds: state.winnerIds ?? [] } : { phase: "playing" };
  },

  nextRound() {},

  view(state, playerId): KitViewBody {
    const me = state.players.find((player) => player.id === playerId);
    const waiting = state.stage === "play" && me !== undefined && !me.ready;

    return {
      headline: state.stage === "done" ? state.summary?.title ?? "" : waiting ? "Turn your card" : "Waiting for the other player",
      hint: state.note || "Higher card takes both. Equal cards mean war.",
      seats: state.players.map((player) => ({
        id: player.id,
        name: player.name,
        count: player.pile.length,
        acting: state.stage === "play" && !player.ready,
        tags: player.ready ? ["Ready"] : undefined,
      })),
      zones: state.players.map((player) => ({ id: `war-${player.id}`, label: player.name, cards: player.shown.slice(-1) })),
      info: [`Battle ${state.battles + (state.stage === "play" ? 1 : 0)}${state.limit > 0 ? ` of ${state.limit}` : ""}`, "Ace is high"],
      hand: [],
      playable: [],
      controls: waiting ? [{ kind: "button", action: "flip", label: "Turn a card", tone: "primary" }] : [],
      summary: state.stage === "done" ? state.summary : undefined,
      standings: [...state.players].sort((a, b) => b.pile.length - a.pile.length).map((player) => ({ id: player.id, name: player.name, value: plural(player.pile.length, "card") })),
    };
  },
};
