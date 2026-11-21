/**
 * Omaha and Five-Card Draw. Both are pot-limit and play-chips only, and share
 * the betting, side pots and showdown below; they differ in the deal.
 */
import { compareHands, evaluateBestHand, type EvaluatedHand, type HandCategory } from "../poker/hand-ranking";
import { faceDown, high, makeDeck, names, plural, shuffle, take } from "../kit/cards";
import { turnLine } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

type Variant = "omaha" | "fiveCardDraw";

interface PokerKitPlayer {
  id: string;
  name: string;
  chips: number;
  hand: KitCard[];
  /** Chips put in on this betting round. */
  bet: number;
  /** Chips put in on this hand. */
  paid: number;
  folded: boolean;
  /** Left the table. */
  out: boolean;
  acted: boolean;
  shown: boolean;
  drew?: number;
}

export interface PokerKitState {
  variant: Variant;
  players: PokerKitPlayer[];
  blind: number;
  hands: number;
  round: number;
  dealer: number;
  stage: "bet" | "draw" | "roundEnd" | "done";
  /** Omaha: 0 before the flop, then flop, turn, river. Draw: 0 before the draw, 1 after. */
  street: number;
  turn: number;
  /** The bet everyone has to match on this round. */
  current: number;
  lastRaise: number;
  deck: KitCard[];
  board: KitCard[];
  /** Folded hands and discards, shuffled back in if the deck runs out. */
  muck: KitCard[];
  blinds?: { small: number; big: number };
  summary?: KitSummary;
  winnerIds?: string[];
}

const HAND_NAMES: Record<HandCategory, string> = {
  highCard: "High card",
  onePair: "Pair",
  twoPair: "Two pair",
  threeOfAKind: "Three of a kind",
  straight: "Straight",
  flush: "Flush",
  fullHouse: "Full house",
  fourOfAKind: "Four of a kind",
  straightFlush: "Straight flush",
};

const STREETS = ["Before the flop", "Flop", "Turn", "River"];

function pairs<T>(items: T[], size: number): T[][] {
  if (size === 0) return [[]];
  if (items.length < size) return [];
  const [first, ...rest] = items;
  return [...pairs(rest, size - 1).map((set) => [first, ...set]), ...pairs(rest, size)];
}

/** Omaha: exactly two cards from the hand and exactly three from the board. */
export function omahaBest(hole: KitCard[], board: KitCard[]): EvaluatedHand | undefined {
  let best: EvaluatedHand | undefined;
  for (const mine of pairs(hole, 2)) {
    for (const shared of pairs(board, 3)) {
      const hand = evaluateBestHand([...mine, ...shared]);
      if (!best || compareHands(hand, best) > 0) best = hand;
    }
  }
  return best;
}

function evaluate(state: PokerKitState, player: PokerKitPlayer): EvaluatedHand | undefined {
  if (state.variant === "omaha") return omahaBest(player.hand, state.board);
  return player.hand.length === 5 ? evaluateBestHand(player.hand) : undefined;
}

const inHand = (player: PokerKitPlayer): boolean => player.hand.length > 0 && !player.folded;
const canBet = (player: PokerKitPlayer): boolean => inHand(player) && player.chips > 0;
const potOf = (state: PokerKitState): number => state.players.reduce((sum, player) => sum + player.paid, 0);
const sortHand = (cards: KitCard[]): KitCard[] => [...cards].sort((a, b) => high(b.rank) - high(a.rank) || a.suit.localeCompare(b.suit));

function seatAfter(state: PokerKitState, from: number, test: (player: PokerKitPlayer) => boolean): number {
  const count = state.players.length;
  for (let step = 1; step <= count; step += 1) {
    const seat = (from + step) % count;
    if (test(state.players[seat])) return seat;
  }
  return -1;
}

function put(player: PokerKitPlayer, amount: number, asBet = true): number {
  const paid = Math.max(0, Math.min(player.chips, amount));
  player.chips -= paid;
  player.paid += paid;
  if (asBet) player.bet += paid;
  return paid;
}

function drawCards(state: PokerKitState, count: number, ctx: KitCtx): KitCard[] {
  const cards: KitCard[] = [];
  while (cards.length < count) {
    if (state.deck.length === 0) {
      if (state.muck.length === 0) break;
      state.deck = shuffle(state.muck.splice(0), ctx.rng);
    }
    cards.push(state.deck.pop()!);
  }
  return cards;
}

function matchOver(state: PokerKitState): boolean {
  return state.round >= state.hands || state.players.filter((player) => !player.out && player.chips > 0).length < 2;
}

function closeHand(state: PokerKitState, lines: string[], won: Map<PokerKitPlayer, number>, ctx: KitCtx): void {
  const dealt = state.players.filter((player) => player.hand.length > 0);
  const rows = dealt.map((player) => {
    const hand = player.shown ? evaluate(state, player) : undefined;
    const net = (won.get(player) ?? 0) - player.paid;
    return { name: player.name, cells: [player.folded ? "Folded" : hand ? HAND_NAMES[hand.category] : "Not shown", net > 0 ? `+${net}` : String(net), String(player.chips)] };
  });

  if (matchOver(state)) {
    const staying = state.players.filter((player) => !player.out);
    const best = Math.max(0, ...staying.map((player) => player.chips));
    const top = staying.filter((player) => player.chips === best);
    state.winnerIds = top.map((player) => player.id);
    state.stage = "done";
    lines.push(`${names(top.map((player) => player.name))} ${top.length === 1 ? "finishes" : "finish"} with the most chips.`);
  } else {
    state.stage = "roundEnd";
  }

  state.summary = { title: state.stage === "done" ? "Game over" : `Hand ${state.round} over`, lines, columns: ["Hand", "Result", "Chips"], rows };
  ctx.say(lines[0], "win");
}

function awardUncontested(state: PokerKitState, ctx: KitCtx): void {
  const winner = state.players.find(inHand)!;
  const pot = potOf(state);
  winner.chips += pot;
  closeHand(state, [`${winner.name} wins the pot of ${pot}; everyone else folded.`], new Map([[winner, pot]]), ctx);
}

/** Splits the pot into a main pot and side pots and pays the best hand in each. */
function showdown(state: PokerKitState, ctx: KitCtx): void {
  const contenders = state.players.filter(inHand);
  const hands = new Map(contenders.map((player) => [player, evaluate(state, player)!]));
  const won = new Map<PokerKitPlayer, number>();
  const levels = [...new Set(state.players.filter((player) => player.paid > 0).map((player) => player.paid))].sort((a, b) => a - b);
  let below = 0;

  for (const level of levels) {
    const amount = state.players.reduce((sum, player) => sum + Math.max(0, Math.min(player.paid, level) - below), 0);
    const eligible = contenders.filter((player) => player.paid >= level);
    below = level;
    if (amount === 0 || eligible.length === 0) continue;

    const best = eligible.reduce((top, player) => (compareHands(hands.get(player)!, hands.get(top)!) > 0 ? player : top));
    const winners = eligible.filter((player) => compareHands(hands.get(player)!, hands.get(best)!) === 0);
    // An odd chip goes to the first winner left of the dealer.
    const order = winners.sort((a, b) => ((state.players.indexOf(a) - state.dealer - 1 + state.players.length) % state.players.length) - ((state.players.indexOf(b) - state.dealer - 1 + state.players.length) % state.players.length));
    const share = Math.floor(amount / order.length);
    order.forEach((player, index) => won.set(player, (won.get(player) ?? 0) + share + (index < amount - share * order.length ? 1 : 0)));
  }

  for (const [player, amount] of won) player.chips += amount;
  for (const player of contenders) player.shown = true;

  const profit = [...won].filter(([player, amount]) => amount > player.paid);
  const lines = (profit.length > 0 ? profit : [...won]).map(([player, amount]) => `${player.name} wins ${amount} with ${HAND_NAMES[hands.get(player)!.category].toLowerCase()}.`);
  closeHand(state, lines, won, ctx);
}

function startBetting(state: PokerKitState, first: number): void {
  state.stage = "bet";
  state.turn = first;
}

/** Called when a betting round is complete. */
function endStreet(state: PokerKitState, ctx: KitCtx): void {
  for (;;) {
    for (const player of state.players) {
      player.bet = 0;
      player.acted = false;
    }
    state.current = 0;
    state.lastRaise = state.blind;
    const bettors = state.players.filter(canBet).length;

    if (state.variant === "fiveCardDraw") {
      if (state.street === 1) return showdown(state, ctx);
      state.stage = "draw";
      state.turn = seatAfter(state, state.dealer, inHand);
      return;
    }

    if (state.street === 3) return showdown(state, ctx);
    state.street += 1;
    state.muck.push(...drawCards(state, 1, ctx));
    state.board.push(...drawCards(state, state.street === 1 ? 3 : 1, ctx));
    ctx.say(`${STREETS[state.street]}.`, "play");
    // With one player or none able to bet, the rest of the board is simply dealt.
    if (bettors >= 2) return startBetting(state, seatAfter(state, state.dealer, canBet));
  }
}

function afterDraws(state: PokerKitState, ctx: KitCtx): void {
  state.street = 1;
  if (state.players.filter(canBet).length >= 2) startBetting(state, seatAfter(state, state.dealer, canBet));
  else showdown(state, ctx);
}

/** Moves the action on after the player in `seat` has acted or folded. */
function proceed(state: PokerKitState, seat: number, ctx: KitCtx): void {
  if (state.players.filter(inHand).length === 1) return awardUncontested(state, ctx);

  if (state.stage === "draw") {
    const next = seatAfter(state, seat, (player) => inHand(player) && player.drew === undefined);
    if (next < 0) afterDraws(state, ctx);
    else state.turn = next;
    return;
  }

  const bettors = state.players.filter(canBet).length;
  const next = seatAfter(state, seat, (player) => canBet(player) && (player.bet < state.current || (!player.acted && bettors > 1)));
  if (next < 0) endStreet(state, ctx);
  else state.turn = next;
}

function deal(state: PokerKitState, ctx: KitCtx): void {
  const seated = (player: PokerKitPlayer): boolean => !player.out && player.chips > 0;
  for (const player of state.players) {
    player.hand = [];
    player.bet = 0;
    player.paid = 0;
    player.folded = false;
    player.acted = false;
    player.shown = false;
    player.drew = undefined;
  }
  state.deck = shuffle(makeDeck(), ctx.rng);
  state.board = [];
  state.muck = [];
  state.street = 0;
  state.current = 0;
  state.lastRaise = state.blind;
  state.summary = undefined;
  state.blinds = undefined;

  const cards = state.variant === "omaha" ? 4 : 5;
  for (let step = 1; step <= state.players.length; step += 1) {
    const player = state.players[(state.dealer + step) % state.players.length];
    if (seated(player)) player.hand = sortHand(state.deck.splice(0, cards));
  }

  let first: number;
  if (state.variant === "omaha") {
    // Heads-up, the dealer posts the small blind.
    const small = state.players.filter(seated).length === 2 ? state.dealer : seatAfter(state, state.dealer, inHand);
    const big = seatAfter(state, small, inHand);
    put(state.players[small], state.blind / 2);
    put(state.players[big], state.blind);
    state.blinds = { small, big };
    state.current = state.blind;
    first = big;
    ctx.say(`${state.players[small].name} and ${state.players[big].name} posted the blinds.`, "chips");
  } else {
    for (const player of state.players.filter(inHand)) put(player, state.blind / 2, false);
    first = state.dealer;
    ctx.say(`Everyone put in the ante of ${state.blind / 2}.`, "chips");
  }

  state.stage = "bet";
  proceed(state, first, ctx);
}

/** What the player to act may do. */
function limits(state: PokerKitState, player: PokerKitPlayer): { toCall: number; minTo: number; maxTo: number } {
  const toCall = Math.min(player.chips, state.current - player.bet);
  const stackTo = player.bet + player.chips;
  // Pot limit: call first, then raise by at most what is then in the pot.
  const potTo = state.current + potOf(state) + (state.current - player.bet);
  const maxTo = Math.min(stackTo, potTo);
  const minTo = Math.min(maxTo, state.current + Math.max(state.lastRaise, state.blind));
  return { toCall, minTo, maxTo: maxTo > state.current ? maxTo : 0 };
}

function fold(state: PokerKitState, seat: number, ctx: KitCtx): void {
  const player = state.players[seat];
  player.folded = true;
  state.muck.push(...player.hand);
  ctx.say(`${player.name} folded.`);
  proceed(state, seat, ctx);
}

function act(state: PokerKitState, seat: number, action: string, value: number, ctx: KitCtx): string | void {
  const player = state.players[seat];
  const { toCall, minTo, maxTo } = limits(state, player);

  if (action === "fold") return fold(state, seat, ctx);

  if (action === "check") {
    if (toCall > 0) return `You need ${toCall} to call.`;
    ctx.say(`${player.name} checked.`);
  } else if (action === "call") {
    if (toCall <= 0) return "There is nothing to call.";
    put(player, toCall);
    ctx.say(`${player.name} called ${toCall}${player.chips === 0 ? " and is all in" : ""}.`, "chips");
  } else if (action === "raise" || action === "max") {
    const to = action === "max" ? maxTo : value;
    if (maxTo === 0) return "You cannot raise.";
    if (!Number.isInteger(to) || to < minTo || to > maxTo) return `Raise to between ${minTo} and ${maxTo}.`;
    const opening = state.current === 0;
    state.lastRaise = Math.max(state.lastRaise, to - state.current);
    state.current = to;
    put(player, to - player.bet);
    for (const other of state.players) if (other !== player) other.acted = false;
    ctx.say(`${player.name} ${opening ? "bet" : "raised to"} ${to}${player.chips === 0 ? " and is all in" : ""}.`, "chips");
  } else {
    return "That is not possible right now.";
  }

  player.acted = true;
  proceed(state, seat, ctx);
}

function exchange(state: PokerKitState, seat: number, ids: string[], ctx: KitCtx): string | void {
  const player = state.players[seat];
  if (ids.length > 5) return "You can change at most five cards.";
  const thrown = take(player.hand, ids);
  if (!thrown) return "Choose cards from your hand.";
  player.hand = sortHand([...player.hand, ...drawCards(state, thrown.length, ctx)]);
  // A player's own discards are never dealt back to them on the same draw.
  state.muck.push(...thrown);
  player.drew = thrown.length;
  ctx.say(thrown.length === 0 ? `${player.name} stood pat.` : `${player.name} drew ${plural(thrown.length, "card")}.`, "draw");
  proceed(state, seat, ctx);
}

function makePoker(variant: Variant): KitModule<PokerKitState> {
  return {
    id: variant,

    create(seats, options, ctx) {
      const state: PokerKitState = {
        variant,
        players: seats.map((seat) => ({ ...seat, chips: Number(options.chips ?? 1000), hand: [], bet: 0, paid: 0, folded: false, out: false, acted: false, shown: false })),
        blind: Number(options.blind ?? 20),
        hands: Number(options.rounds ?? 20),
        round: 1,
        dealer: 0,
        stage: "bet",
        street: 0,
        turn: 0,
        current: 0,
        lastRaise: 0,
        deck: [],
        board: [],
        muck: [],
      };
      deal(state, ctx);
      return state;
    },

    actors(state) {
      return state.stage === "bet" || state.stage === "draw" ? [state.players[state.turn].id] : [];
    },

    act(state, playerId, action, ctx) {
      const seat = state.players.findIndex((player) => player.id === playerId);
      if (state.stage === "draw") {
        if (action.action === "stand") return exchange(state, seat, [], ctx);
        if (action.action === "draw" && (action.cards?.length ?? 0) > 0) return exchange(state, seat, action.cards ?? [], ctx);
        return "Choose the cards to change, or stand pat.";
      }
      if (state.stage !== "bet") return "That is not possible right now.";
      return act(state, seat, action.action, Number(action.value), ctx);
    },

    auto(state, playerId, ctx) {
      const seat = state.players.findIndex((player) => player.id === playerId);
      if (state.stage === "draw") return void exchange(state, seat, [], ctx);
      const player = state.players[seat];
      act(state, seat, state.current > player.bet ? "fold" : "check", 0, ctx);
    },

    leave(state, playerId, ctx) {
      const seat = state.players.findIndex((player) => player.id === playerId);
      if (seat < 0 || state.stage === "done") return;
      const player = state.players[seat];
      player.out = true;

      if (state.stage === "roundEnd") {
        if (!matchOver(state)) return;
        const staying = state.players.filter((candidate) => !candidate.out);
        const best = Math.max(0, ...staying.map((candidate) => candidate.chips));
        state.winnerIds = staying.filter((candidate) => candidate.chips === best).map((candidate) => candidate.id);
        state.stage = "done";
        return;
      }

      if (!inHand(player)) return;
      const onTurn = state.turn === seat;
      player.folded = true;
      state.muck.push(...player.hand);
      ctx.say(`${player.name} left and folded.`);
      if (onTurn || state.players.filter(inHand).length === 1) proceed(state, seat, ctx);
    },

    status(state) {
      if (state.stage === "done") return { phase: "finished", winnerIds: state.winnerIds ?? [] };
      if (state.stage === "roundEnd") return { phase: "roundEnd", delayMs: 12_000 };
      return { phase: "playing" };
    },

    nextRound(state, ctx) {
      state.round += 1;
      const next = seatAfter(state, state.dealer, (player) => !player.out && player.chips > 0);
      if (next >= 0) state.dealer = next;
      deal(state, ctx);
    },

    view(state, playerId): KitViewBody {
      const seat = state.players.findIndex((player) => player.id === playerId);
      const me = state.players[seat];
      const live = state.stage === "bet" || state.stage === "draw";
      const actor = live ? state.players[state.turn] : undefined;
      const myTurn = actor?.id === playerId;
      const controls: KitViewBody["controls"] = [];
      let hint: string | undefined;

      if (myTurn && me && state.stage === "draw") {
        hint = "Tap the cards you want to change, or stand pat.";
        controls.push({ kind: "button", action: "draw", label: "Change cards", tone: "primary", cards: { min: 1, max: 5 } });
        controls.push({ kind: "button", action: "stand", label: "Stand pat", tone: "plain" });
      } else if (myTurn && me) {
        const { toCall, minTo, maxTo } = limits(state, me);
        const step = state.blind / 2;
        const word = state.current === 0 ? "Bet" : "Raise to";
        hint = toCall > 0 ? `${toCall} to call.` : "You can check or bet.";
        controls.push({ kind: "button", action: "fold", label: "Fold", tone: "danger" });
        controls.push(toCall > 0 ? { kind: "button", action: "call", label: `Call ${toCall}`, tone: "plain" } : { kind: "button", action: "check", label: "Check", tone: "plain" });
        if (maxTo > 0) {
          const top = minTo + Math.floor((maxTo - step - minTo) / step) * step;
          if (top >= minTo) controls.push({ kind: "amount", action: "raise", label: word, min: minTo, max: top, step });
          controls.push({ kind: "button", action: "max", label: maxTo === me.bet + me.chips ? `All in ${maxTo}` : `${word === "Bet" ? "Bet the pot" : "Raise the pot"} ${maxTo}`, tone: "primary" });
        }
      }

      const mine = me && inHand(me) ? evaluate(state, me) : undefined;

      return {
        headline: actor ? turnLine(actor, playerId) : state.summary?.title ?? "",
        hint,
        seats: state.players.map((player, index) => ({
          id: player.id,
          name: player.name,
          chips: player.chips,
          count: undefined,
          line: player.bet > 0 ? `Bet ${player.bet}` : player.drew !== undefined && live ? (player.drew === 0 ? "Stood pat" : `Drew ${player.drew}`) : undefined,
          tags: [
            ...(index === state.dealer ? ["Dealer"] : []),
            ...(state.blinds?.small === index ? ["SB"] : []),
            ...(state.blinds?.big === index ? ["BB"] : []),
            ...(player.folded ? ["Folded"] : inHand(player) && player.chips === 0 ? ["All in"] : []),
            ...(player.out ? ["Left"] : []),
          ],
          cards: player.id === playerId ? undefined : player.shown ? player.hand : inHand(player) ? faceDown(player.hand) : undefined,
          acting: player.id === actor?.id,
          out: player.out || (player.chips === 0 && !inHand(player)),
        })),
        zones: state.variant === "omaha" ? [{ id: "board", label: STREETS[state.street], cards: state.board }] : [],
        info: [
          `Hand ${state.round} of ${state.hands}`,
          `Pot ${potOf(state)}`,
          state.variant === "omaha" ? `Blinds ${state.blind / 2}/${state.blind}` : `Ante ${state.blind / 2}`,
          "Pot limit",
          ...(mine ? [`You have ${HAND_NAMES[mine.category].toLowerCase()}`] : []),
        ],
        hand: me ? me.hand : [],
        playable: [],
        controls,
        summary: state.stage === "roundEnd" || state.stage === "done" ? state.summary : undefined,
        standings: [...state.players].sort((a, b) => b.chips - a.chips).map((player) => ({ id: player.id, name: player.name, value: `${player.chips.toLocaleString("en-US")} chips` })),
      };
    },
  };
}

export const omaha = makePoker("omaha");
export const fiveCardDraw = makePoker("fiveCardDraw");
