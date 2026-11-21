/**
 * Bluff (also called Cheat or I Doubt It). Play cards face down and say what
 * they are. Anyone who doubts you on their turn can call: the liar, or the
 * wrong caller, picks up the pile. First out of cards wins.
 */
import type { Rank } from "../../shared/types";
import { high, makeDeck, plural, RANKS, shuffle, take, texts } from "../kit/cards";
import { turnLine } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

interface BluffPlayer {
  id: string;
  name: string;
  hand: KitCard[];
  passed: boolean;
}

export interface BluffState {
  players: BluffPlayer[];
  stage: "play" | "done";
  turn: number;
  pile: KitCard[];
  /** The rank everyone claims to be playing this round. */
  claim?: Rank;
  last?: { seat: number; ids: string[] };
  /** What the last call turned over, for everyone to see. */
  shown?: { cards: KitCard[]; text: string };
  setAside: number;
  summary?: KitSummary;
  winnerIds?: string[];
}

const RANK_WORD: Partial<Record<Rank, string>> = { A: "aces", K: "kings", Q: "queens", J: "jacks" };
export const rankWord = (rank: Rank): string => RANK_WORD[rank] ?? `${rank}s`;

function sortHand(cards: KitCard[]): KitCard[] {
  return [...cards].sort((a, b) => high(a.rank) - high(b.rank) || a.suit.localeCompare(b.suit));
}

function newRound(state: BluffState, leader: number): void {
  state.pile = [];
  state.claim = undefined;
  state.last = undefined;
  state.turn = leader;
  for (const player of state.players) player.passed = false;
}

function win(state: BluffState, seat: number, ctx: KitCtx): void {
  const player = state.players[seat];
  state.stage = "done";
  state.winnerIds = [player.id];
  state.summary = { title: "Game over", lines: [`${player.name} got rid of every card and wins.`] };
  ctx.say(`${player.name} is out of cards and wins.`, "win");
}

/** Next player still in the round, or -1 when nobody else is. */
function nextIn(state: BluffState, from: number): number {
  const count = state.players.length;
  for (let step = 1; step < count; step += 1) {
    const seat = (from + step) % count;
    if (!state.players[seat].passed) return seat;
  }
  return -1;
}

/** Letting a play stand means its player is out if that was their last card. */
function lastPlayStands(state: BluffState, ctx: KitCtx): boolean {
  if (!state.last || state.players[state.last.seat].hand.length > 0) return false;
  win(state, state.last.seat, ctx);
  return true;
}

function put(state: BluffState, seat: number, ids: string[], rank: Rank | undefined, ctx: KitCtx): string | void {
  if (ids.length < 1 || ids.length > 4) return "Play one to four cards.";
  const claim = state.claim ?? rank;
  if (!claim || !RANKS.includes(claim)) return "Say which rank you are playing.";
  const player = state.players[seat];
  if (ids.some((id) => !player.hand.some((card) => card.id === id)) || new Set(ids).size !== ids.length) return "Those cards are not in your hand.";
  if (lastPlayStands(state, ctx)) return;

  const cards = take(player.hand, ids)!;
  state.pile.push(...cards);
  state.claim = claim;
  state.last = { seat, ids };
  state.shown = undefined;
  ctx.say(`${player.name} played ${plural(cards.length, "card")} as ${rankWord(claim)}.`, "play");

  const next = nextIn(state, seat);
  if (next >= 0) {
    state.turn = next;
  } else if (player.hand.length === 0) {
    // Nobody is left to doubt it.
    win(state, seat, ctx);
  } else {
    state.setAside += state.pile.length;
    newRound(state, seat);
  }
}

function pass(state: BluffState, seat: number, ctx: KitCtx): string | void {
  if (!state.claim || !state.last) return "You lead this round, so you must play.";
  if (lastPlayStands(state, ctx)) return;
  const player = state.players[seat];
  player.passed = true;
  ctx.say(`${player.name} passed.`);

  const next = nextIn(state, seat);
  if (next < 0 || next === state.last.seat) {
    const leader = state.last.seat;
    state.setAside += state.pile.length;
    ctx.say(`Everyone passed. The pile is set aside and ${state.players[leader].name} leads.`);
    newRound(state, leader);
  } else {
    state.turn = next;
  }
}

function call(state: BluffState, seat: number, ctx: KitCtx): string | void {
  if (!state.last || !state.claim) return "There is nothing to call yet.";
  const accused = state.last.seat;
  const cards = state.pile.filter((card) => state.last!.ids.includes(card.id));
  const lie = cards.some((card) => card.rank !== state.claim);
  const caller = state.players[seat];
  const liar = state.players[accused];
  const loser = lie ? liar : caller;

  loser.hand = sortHand([...loser.hand, ...state.pile]);
  const line = lie
    ? `${caller.name} called it. ${liar.name} was bluffing and picks up ${plural(state.pile.length, "card")}.`
    : `${caller.name} called it, but ${liar.name} told the truth. ${caller.name} picks up ${plural(state.pile.length, "card")}.`;
  state.shown = { cards, text: `${liar.name} played ${texts(cards)} as ${rankWord(state.claim)}` };
  ctx.say(line, "alert");

  if (!lie && liar.hand.length === 0) {
    win(state, accused, ctx);
    return;
  }

  newRound(state, lie ? seat : accused);
}

export const bluff: KitModule<BluffState> = {
  id: "bluff",

  create(seats, _options, ctx) {
    const deck = shuffle(makeDeck(seats.length > 5 ? 2 : 1), ctx.rng);
    const state: BluffState = {
      players: seats.map((seat) => ({ ...seat, hand: [], passed: false })),
      stage: "play",
      turn: 0,
      pile: [],
      setAside: 0,
    };
    deck.forEach((card, index) => state.players[index % seats.length].hand.push(card));
    for (const player of state.players) player.hand = sortHand(player.hand);
    return state;
  },

  actors(state) {
    return state.stage === "play" ? [state.players[state.turn].id] : [];
  },

  act(state, playerId, action, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (action.action === "lead" && !state.claim) return put(state, seat, action.cards ?? [], String(action.value) as Rank, ctx);
    if (action.action === "add" && state.claim) return put(state, seat, action.cards ?? [], undefined, ctx);
    if (action.action === "pass") return pass(state, seat, ctx);
    if (action.action === "call") return call(state, seat, ctx);
    return "That is not possible right now.";
  },

  auto(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (state.claim) pass(state, seat, ctx);
    else {
      const card = state.players[seat].hand[0];
      put(state, seat, [card.id], card.rank, ctx);
    }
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
    const controls: KitViewBody["controls"] = [];
    const lastPlayer = state.last ? state.players[state.last.seat] : undefined;

    if (myTurn && me.hand.length > 0) {
      if (state.claim) {
        controls.push({ kind: "button", action: "add", label: `Play as ${rankWord(state.claim)}`, tone: "primary", cards: { min: 1, max: 4 } });
      } else {
        controls.push({ kind: "choice", action: "lead", label: "Play your cards as", options: [...RANKS].reverse().map((rank) => ({ value: rank, label: rank })), cards: { min: 1, max: 4 } });
      }
    }

    if (myTurn && state.claim) {
      controls.push({ kind: "button", action: "call", label: "Call bluff", tone: "danger" });
      controls.push({ kind: "button", action: "pass", label: "Pass", tone: "plain" });
    }

    return {
      headline: actor ? turnLine(actor, playerId) : state.summary?.title ?? "",
      hint: !myTurn
        ? undefined
        : state.claim
          ? `${lastPlayer?.name} played ${plural(state.last!.ids.length, "card")} as ${rankWord(state.claim)}. Play more, call the bluff, or pass.`
          : "Tap one to four cards and say what rank they are. You may lie.",
      seats: state.players.map((player) => ({
        id: player.id,
        name: player.name,
        count: player.hand.length,
        acting: actor?.id === player.id,
        tags: player.passed ? ["Passed"] : undefined,
        line: state.last && state.players[state.last.seat].id === player.id && state.claim ? `${plural(state.last.ids.length, "card")} as ${rankWord(state.claim)}` : undefined,
      })),
      zones: [
        { id: "pile", label: state.claim ? `Pile · ${rankWord(state.claim)}` : "Pile", cards: [], count: state.pile.length },
        ...(state.shown ? [{ id: "shown", label: state.shown.text, cards: state.shown.cards }] : []),
      ],
      info: [state.claim ? `This round: ${rankWord(state.claim)}` : "New round", `${state.setAside} set aside`],
      hand: me ? me.hand : [],
      playable: [],
      controls,
      summary: state.stage === "done" ? state.summary : undefined,
      standings: [...state.players].sort((a, b) => a.hand.length - b.hand.length).map((player) => ({ id: player.id, name: player.name, value: plural(player.hand.length, "card") })),
    };
  },
};
