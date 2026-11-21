/**
 * Gin Rummy for two. Ten cards each; draw one, discard one. Knock when your
 * unmatched cards count 10 or less. Gin is no unmatched cards at all.
 */
import { low, makeDeck, shuffle, text } from "../kit/cards";
import { allMelds, bestMelds, handValue, isRun, isSet, orderMeld } from "../rummy/melds";
import { turnLine } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

interface GinPlayer {
  id: string;
  name: string;
  hand: KitCard[];
  score: number;
  /** Shown to the table once a hand is over. */
  melds?: KitCard[][];
  deadwood?: KitCard[];
}

export interface GinState {
  players: GinPlayer[];
  target: number;
  round: number;
  dealer: number;
  /** "first": the opening turns, when only the upcard may be taken. */
  stage: "first" | "draw" | "discard" | "roundEnd" | "done";
  turn: number;
  firstPasses: number;
  /** Both players refused the upcard: the next draw must come from the stock. */
  stockOnly?: boolean;
  /** The last hand was a draw, so the same dealer deals again. */
  redeal?: boolean;
  stock: KitCard[];
  discard: KitCard[];
  /** The card just taken from the discard pile: it cannot go straight back. */
  taken?: string;
  summary?: KitSummary;
  winnerIds?: string[];
}

export const KNOCK_LIMIT = 10;
export const GIN_BONUS = 25;
export const UNDERCUT_BONUS = 25;

const sortHand = (cards: KitCard[]): KitCard[] => [...cards].sort((a, b) => a.suit.localeCompare(b.suit) || low(a.rank) - low(b.rank));

/** Adds every card that fits onto the knocker's melds. Returns what is left. */
function layOff(cards: KitCard[], melds: KitCard[][]): KitCard[] {
  const table = melds.map((meld) => [...meld]);
  let rest = [...cards];

  for (let moved = true; moved; ) {
    moved = false;
    for (const card of rest) {
      const home = table.find((meld) => isSet([...meld, card]) || isRun([...meld, card]));
      if (!home) continue;
      home.push(card);
      rest = rest.filter((other) => other !== card);
      moved = true;
      break;
    }
  }
  return rest;
}

/** The defender's best arrangement: own melds first, then lay off on the knocker's melds. */
export function bestDefence(hand: KitCard[], knockerMelds: KitCard[][]): { melds: KitCard[][]; deadwood: KitCard[]; laidOff: KitCard[] } {
  const options = allMelds(hand);
  let best: { melds: KitCard[][]; deadwood: KitCard[]; laidOff: KitCard[]; value: number } | undefined;

  function search(from: number, used: Set<string>, chosen: KitCard[][]): void {
    const loose = hand.filter((card) => !used.has(card.id));
    const deadwood = layOff(loose, knockerMelds);
    const value = handValue(deadwood);
    if (!best || value < best.value) best = { melds: [...chosen], deadwood, laidOff: loose.filter((card) => !deadwood.includes(card)), value };

    for (let index = from; index < options.length; index += 1) {
      const meld = options[index];
      if (meld.some((card) => used.has(card.id))) continue;
      for (const card of meld) used.add(card.id);
      chosen.push(meld);
      search(index + 1, used, chosen);
      chosen.pop();
      for (const card of meld) used.delete(card.id);
    }
  }

  search(0, new Set(), []);
  return best!;
}

/** Points for a knock: who scores and how many. */
export function ginScore(knockerDeadwood: number, defenderDeadwood: number): { winner: "knocker" | "defender"; points: number; kind: "gin" | "knock" | "undercut" } {
  if (knockerDeadwood === 0) return { winner: "knocker", points: defenderDeadwood + GIN_BONUS, kind: "gin" };
  if (defenderDeadwood <= knockerDeadwood) return { winner: "defender", points: knockerDeadwood - defenderDeadwood + UNDERCUT_BONUS, kind: "undercut" };
  return { winner: "knocker", points: defenderDeadwood - knockerDeadwood, kind: "knock" };
}

function deal(state: GinState, ctx: KitCtx): void {
  const deck = shuffle(makeDeck(), ctx.rng);
  state.players.forEach((player, index) => {
    player.hand = sortHand(deck.slice(index * 10, (index + 1) * 10));
    player.melds = undefined;
    player.deadwood = undefined;
  });
  state.discard = [deck[20]];
  state.stock = deck.slice(21);
  state.taken = undefined;
  state.firstPasses = 0;
  state.stockOnly = false;
  state.redeal = false;
  state.stage = "first";
  state.turn = 1 - state.dealer;
  state.summary = undefined;
}

function endHand(state: GinState, lines: string[], ctx: KitCtx): void {
  const leader = state.players.find((player) => player.score >= state.target);
  state.summary = {
    title: leader ? "Game over" : `Hand ${state.round} over`,
    lines: leader ? [...lines, `${leader.name} reached ${state.target} and wins the game.`] : lines,
    columns: ["Unmatched", "Score"],
    rows: state.players.map((player) => ({ name: player.name, cells: [player.deadwood ? String(handValue(player.deadwood)) : "–", String(player.score)] })),
  };
  state.stage = leader ? "done" : "roundEnd";
  if (leader) state.winnerIds = [leader.id];
  ctx.say(lines[0], "win");
}

function knock(state: GinState, seat: number, ctx: KitCtx): void {
  const knocker = state.players[seat];
  const defender = state.players[1 - seat];
  const mine = bestMelds(knocker.hand);
  const gin = mine.deadwood.length === 0;
  // Nothing may be laid off against gin.
  const theirs = gin ? { ...bestMelds(defender.hand), laidOff: [] as KitCard[] } : bestDefence(defender.hand, mine.melds);
  knocker.melds = mine.melds.map(orderMeld);
  knocker.deadwood = mine.deadwood;
  defender.melds = [...theirs.melds.map(orderMeld), ...(theirs.laidOff.length > 0 ? [theirs.laidOff] : [])];
  defender.deadwood = theirs.deadwood;

  const result = ginScore(handValue(mine.deadwood), handValue(theirs.deadwood));
  const winner = result.winner === "knocker" ? knocker : defender;
  winner.score += result.points;
  const lines =
    result.kind === "gin"
      ? [`${knocker.name} went gin and scores ${result.points}.`]
      : result.kind === "undercut"
        ? [`${knocker.name} knocked with ${handValue(mine.deadwood)} but ${defender.name} undercut with ${handValue(theirs.deadwood)} and scores ${result.points}.`]
        : [`${knocker.name} knocked with ${handValue(mine.deadwood)} against ${handValue(theirs.deadwood)} and scores ${result.points}.`];
  if (theirs.laidOff.length > 0) lines.push(`${defender.name} laid off ${theirs.laidOff.map(text).join(" ")}.`);
  endHand(state, lines, ctx);
}

function takeCard(state: GinState, seat: number, from: "stock" | "discard", ctx: KitCtx): string | void {
  const player = state.players[seat];
  if (from === "stock" && state.stage === "first") return "Take the upcard or pass.";
  if (from === "discard" && state.stockOnly) return "Both players passed the upcard, so draw from the stock.";
  const card = from === "stock" ? state.stock.pop() : state.discard.pop();
  if (!card) return "There is no card to take.";
  player.hand = sortHand([...player.hand, card]);
  state.taken = from === "discard" ? card.id : undefined;
  state.stage = "discard";
  state.stockOnly = false;
  ctx.say(from === "stock" ? `${player.name} drew from the stock.` : `${player.name} took ${text(card)} from the discard pile.`, "draw");
}

function passUpcard(state: GinState, seat: number, ctx: KitCtx): void {
  ctx.say(`${state.players[seat].name} passed on the upcard.`);
  state.firstPasses += 1;
  state.turn = 1 - seat;
  // Both refused it: the non-dealer starts by drawing from the stock.
  if (state.firstPasses >= 2) {
    state.stage = "draw";
    state.stockOnly = true;
  }
}

function discard(state: GinState, seat: number, cardId: string, knocking: boolean, ctx: KitCtx): string | void {
  const player = state.players[seat];
  const card = player.hand.find((candidate) => candidate.id === cardId);
  if (!card) return "Choose one card to discard.";
  if (card.id === state.taken) return "You cannot discard the card you just took from the pile.";
  const rest = player.hand.filter((candidate) => candidate !== card);
  if (knocking && handValue(bestMelds(rest).deadwood) > KNOCK_LIMIT) return `You need ${KNOCK_LIMIT} or less in unmatched cards to knock.`;

  player.hand = rest;
  state.discard.push(card);
  state.taken = undefined;
  ctx.say(`${player.name} discarded ${text(card)}${knocking ? " and knocked" : ""}.`, knocking ? "alert" : "play");

  if (knocking) return knock(state, seat, ctx);
  if (state.stock.length <= 2) {
    // Two cards left in the stock and nobody knocked: the hand is a draw.
    for (const each of state.players) each.deadwood = bestMelds(each.hand).deadwood;
    state.redeal = true;
    return endHand(state, ["Only two cards are left in the stock. Nobody scores and the hand is dealt again."], ctx);
  }
  state.stage = "draw";
  state.turn = 1 - seat;
}

/** Discards that would let this hand knock. */
function knockDiscards(hand: KitCard[], taken?: string): string[] {
  return hand.filter((card) => card.id !== taken && handValue(bestMelds(hand.filter((other) => other !== card)).deadwood) <= KNOCK_LIMIT).map((card) => card.id);
}

export const ginRummy: KitModule<GinState> = {
  id: "ginRummy",

  create(seats, options, ctx) {
    const state: GinState = {
      players: seats.map((seat) => ({ ...seat, hand: [], score: 0 })),
      target: Number(options.target ?? 100),
      round: 1,
      dealer: 0,
      stage: "first",
      turn: 1,
      firstPasses: 0,
      stock: [],
      discard: [],
    };
    deal(state, ctx);
    return state;
  },

  actors(state) {
    return state.stage === "first" || state.stage === "draw" || state.stage === "discard" ? [state.players[state.turn].id] : [];
  },

  act(state, playerId, action, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const card = action.cards?.[0] ?? "";
    if (state.stage === "first") {
      if (action.action === "takeDiscard") return takeCard(state, seat, "discard", ctx);
      if (action.action === "pass") return passUpcard(state, seat, ctx);
    } else if (state.stage === "draw") {
      if (action.action === "drawStock") return takeCard(state, seat, "stock", ctx);
      if (action.action === "takeDiscard") return takeCard(state, seat, "discard", ctx);
    } else if (state.stage === "discard") {
      if (action.action === "discard") return discard(state, seat, card, false, ctx);
      if (action.action === "knock") return discard(state, seat, card, true, ctx);
    }
    return "That is not possible right now.";
  },

  auto(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const player = state.players[seat];
    if (state.stage === "first") return passUpcard(state, seat, ctx);
    if (state.stage === "draw") return void takeCard(state, seat, "stock", ctx);
    // Knocks when it can, otherwise throws the highest unmatched card.
    const knocks = knockDiscards(player.hand, state.taken);
    if (knocks.length > 0) return void discard(state, seat, knocks[0], true, ctx);
    const loose = bestMelds(player.hand).deadwood.filter((card) => card.id !== state.taken);
    const pool = loose.length > 0 ? loose : player.hand.filter((card) => card.id !== state.taken);
    const card = [...pool].sort((a, b) => handValue([b]) - handValue([a]))[0];
    discard(state, seat, card.id, false, ctx);
  },

  /** With two players the game cannot go on: the one who stays wins. */
  leave(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (seat < 0 || state.stage === "done") return;
    const other = state.players[1 - seat];
    state.stage = "done";
    state.winnerIds = [other.id];
    state.summary = { title: "Game over", lines: [`${state.players[seat].name} left, so ${other.name} wins.`], columns: ["Score"], rows: state.players.map((player) => ({ name: player.name, cells: [String(player.score)] })) };
    ctx.say(state.summary.lines[0], "win");
  },

  status(state) {
    if (state.stage === "done") return { phase: "finished", winnerIds: state.winnerIds ?? [] };
    if (state.stage === "roundEnd") return { phase: "roundEnd", delayMs: 20_000 };
    return { phase: "playing" };
  },

  nextRound(state, ctx) {
    state.round += 1;
    if (!state.redeal) state.dealer = 1 - state.dealer;
    deal(state, ctx);
  },

  view(state, playerId): KitViewBody {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const me = state.players[seat];
    const live = state.stage === "first" || state.stage === "draw" || state.stage === "discard";
    const actor = live ? state.players[state.turn] : undefined;
    const myTurn = actor?.id === playerId;
    const top = state.discard[state.discard.length - 1];
    const controls: KitViewBody["controls"] = [];
    let hint: string | undefined;

    if (myTurn && me && state.stage === "first") {
      hint = "You may take the upcard or pass it.";
      controls.push({ kind: "button", action: "takeDiscard", label: `Take ${text(top)}`, tone: "primary" });
      controls.push({ kind: "button", action: "pass", label: "Pass", tone: "plain" });
    } else if (myTurn && me && state.stage === "draw") {
      hint = state.stockOnly ? "Both of you passed the upcard, so draw from the stock." : "Draw from the stock or take the top discard.";
      controls.push({ kind: "button", action: "drawStock", label: "Draw from stock", tone: "primary" });
      if (top && !state.stockOnly) controls.push({ kind: "button", action: "takeDiscard", label: `Take ${text(top)}`, tone: "plain" });
    } else if (myTurn && me && state.stage === "discard") {
      const knocks = knockDiscards(me.hand, state.taken);
      hint = knocks.length > 0 ? "Tap a card, then discard it or knock with it." : "Tap a card to discard.";
      controls.push({ kind: "button", action: "discard", label: "Discard", tone: "primary", cards: { min: 1, max: 1, sets: me.hand.filter((card) => card.id !== state.taken).map((card) => [card.id]) } });
      if (knocks.length > 0) controls.push({ kind: "button", action: "knock", label: "Knock", tone: "plain", cards: { min: 1, max: 1, sets: knocks.map((id) => [id]) } });
    }

    return {
      headline: actor ? turnLine(actor, playerId) : state.summary?.title ?? "",
      hint,
      seats: state.players.map((player) => ({
        id: player.id,
        name: player.name,
        count: player.hand.length,
        score: `${player.score} pts`,
        tags: live && state.players[state.dealer] === player ? ["Dealer"] : undefined,
        acting: player.id === actor?.id,
        groups: !live && player.melds ? [...player.melds, ...(player.deadwood && player.deadwood.length > 0 ? [player.deadwood] : [])] : undefined,
      })),
      zones: [
        { id: "stock", label: "Stock", cards: [], count: state.stock.length },
        { id: "discard", label: "Discard", cards: top ? [top] : [], count: state.discard.length },
      ],
      info: [`Hand ${state.round}`, `Play to ${state.target}`, ...(me && live ? [`Your unmatched cards: ${handValue(bestMelds(me.hand).deadwood)}`] : [])],
      hand: me ? me.hand : [],
      playable: [],
      controls,
      summary: state.stage === "roundEnd" || state.stage === "done" ? state.summary : undefined,
      standings: [...state.players].sort((a, b) => b.score - a.score).map((player) => ({ id: player.id, name: player.name, value: `${player.score} pts` })),
    };
  },
};
