/**
 * Teen Patti. Three cards each, play chips only. Bet blind or look and bet
 * double (chaal). The last player in wins, or the last two have a show.
 */
import { high, makeDeck, names, shuffle, sortCards } from "../kit/cards";
import { turnLine } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

interface TeenPlayer {
  id: string;
  name: string;
  chips: number;
  hand: KitCard[];
  seen: boolean;
  /** In the current hand. */
  live: boolean;
  /** Out of chips, or left the table. */
  out: boolean;
  paid: number;
  shown: boolean;
}

export interface TeenPattiState {
  players: TeenPlayer[];
  boot: number;
  hands: number;
  round: number;
  dealer: number;
  stage: "bet" | "sideshow" | "roundEnd" | "done";
  turn: number;
  /** What a blind player must put in. Seen players put in twice this. */
  stake: number;
  pot: number;
  lastBettor: number;
  ask?: { from: number; to: number };
  summary?: KitSummary;
  winnerIds?: string[];
}

const HAND_NAMES = ["", "High card", "Pair", "Colour", "Sequence", "Pure sequence", "Trail"];

/** A list to compare from the left: the hand type first, then its cards. */
export function teenPattiRank(cards: KitCard[]): number[] {
  const values = cards.map((card) => high(card.rank) + 2).sort((a, b) => b - a);
  const [a, b, c] = values;
  const flush = cards.every((card) => card.suit === cards[0].suit);
  // A-2-3 is the best run, then A-K-Q down to 4-3-2.
  const run = a === 14 && b === 3 && c === 2 ? 14 : a - b === 1 && b - c === 1 ? a - 1 : 0;

  if (a === b && b === c) return [6, a];
  if (run && flush) return [5, run];
  if (run) return [4, run];
  if (flush) return [3, a, b, c];
  if (a === b) return [2, a, c];
  if (b === c) return [2, b, a];
  return [1, a, b, c];
}

export function teenPattiName(cards: KitCard[]): string {
  return HAND_NAMES[teenPattiRank(cards)[0]];
}

export function compareTeenPatti(first: KitCard[], second: KitCard[]): number {
  const a = teenPattiRank(first);
  const b = teenPattiRank(second);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if ((a[index] ?? 0) !== (b[index] ?? 0)) return (a[index] ?? 0) - (b[index] ?? 0);
  }
  return 0;
}

const liveSeats = (state: TeenPattiState): number[] => state.players.flatMap((player, index) => (player.live ? [index] : []));

function nextLive(state: TeenPattiState, from: number): number {
  const count = state.players.length;
  for (let step = 1; step <= count; step += 1) {
    const seat = (from + step) % count;
    if (state.players[seat].live) return seat;
  }
  return from;
}

function previousLive(state: TeenPattiState, from: number): number {
  const count = state.players.length;
  for (let step = 1; step <= count; step += 1) {
    const seat = (from - step + count * 2) % count;
    if (state.players[seat].live) return seat;
  }
  return from;
}

function matchOver(state: TeenPattiState): boolean {
  return state.round >= state.hands || state.players.filter((player) => !player.out && player.chips >= state.boot).length < 2;
}

function endHand(state: TeenPattiState, winners: number[], line: string, ctx: KitCtx): void {
  const share = Math.floor(state.pot / winners.length);
  winners.forEach((seat, index) => {
    state.players[seat].chips += share + (index === 0 ? state.pot - share * winners.length : 0);
  });
  const lines = [line];
  const pot = state.pot;
  state.pot = 0;
  state.ask = undefined;

  if (matchOver(state)) {
    const staying = state.players.filter((player) => !player.out);
    const best = Math.max(...staying.map((player) => player.chips));
    const top = staying.filter((player) => player.chips === best);
    state.winnerIds = top.map((player) => player.id);
    state.stage = "done";
    lines.push(`${names(top.map((player) => player.name))} ${top.length === 1 ? "finishes" : "finish"} with the most chips.`);
  } else {
    state.stage = "roundEnd";
  }

  ctx.say(line, "win");
  state.summary = {
    title: state.stage === "done" ? "Game over" : `Hand ${state.round} over`,
    lines,
    columns: ["Hand", "Put in", "Chips"],
    rows: state.players
      .filter((player) => player.hand.length > 0)
      .map((player) => ({
        name: player.name,
        cells: [player.shown ? teenPattiName(player.hand) : winners.some((seat) => state.players[seat] === player) ? `Won ${pot}` : "Packed", String(player.paid), String(player.chips)],
      })),
  };
}

function winnerLine(state: TeenPattiState, winners: number[]): string {
  const list = winners.map((seat) => state.players[seat]);
  return `${names(list.map((player) => player.name))} ${list.length === 1 ? "wins" : "split"} the pot of ${state.pot}${list[0].shown ? ` with a ${teenPattiName(list[0].hand).toLowerCase()}` : ""}.`;
}

/** Everyone left turns their cards over; the best hand takes the pot. */
function showdown(state: TeenPattiState, payer: number, ctx: KitCtx): void {
  const seats = liveSeats(state);
  for (const seat of seats) state.players[seat].shown = true;
  let best = [seats[0]];

  for (const seat of seats.slice(1)) {
    const difference = compareTeenPatti(state.players[seat].hand, state.players[best[0]].hand);
    if (difference > 0) best = [seat];
    else if (difference === 0) best.push(seat);
  }

  // With equal hands the player who paid for the show loses.
  if (best.length > 1 && best.includes(payer)) best = best.filter((seat) => seat !== payer);
  endHand(state, best, winnerLine(state, best), ctx);
}

function afterMove(state: TeenPattiState, seat: number, ctx: KitCtx): void {
  const seats = liveSeats(state);
  if (seats.length === 1) {
    endHand(state, seats, winnerLine(state, seats), ctx);
    return;
  }
  state.stage = "bet";
  state.turn = nextLive(state, seat);
}

function pay(state: TeenPattiState, seat: number, amount: number): void {
  const player = state.players[seat];
  player.chips -= amount;
  player.paid += amount;
  state.pot += amount;
}

const minBet = (state: TeenPattiState, seat: number): number => state.stake * (state.players[seat].seen ? 2 : 1);

function pack(state: TeenPattiState, seat: number, ctx: KitCtx): void {
  const player = state.players[seat];
  player.live = false;
  ctx.say(`${player.name} packed.`);

  if (state.ask && (state.ask.from === seat || state.ask.to === seat)) {
    const from = state.ask.from;
    state.ask = undefined;
    afterMove(state, from, ctx);
  } else if (state.turn === seat || liveSeats(state).length === 1) {
    afterMove(state, seat, ctx);
  }
}

function bet(state: TeenPattiState, seat: number, amount: number, ctx: KitCtx): string | void {
  const player = state.players[seat];
  const least = minBet(state, seat);
  if (!Number.isInteger(amount) || amount < least || amount > least * 2) return `Bet from ${least} to ${least * 2}.`;
  if (amount > player.chips) return "You do not have enough chips.";
  pay(state, seat, amount);
  state.stake = player.seen ? Math.ceil(amount / 2) : amount;
  state.lastBettor = seat;
  ctx.say(`${player.name} ${player.seen ? "played chaal" : "bet blind"}: ${amount}.`, "chips");
  afterMove(state, seat, ctx);
}

/** Who may ask for what, given the table right now. */
function options(state: TeenPattiState, seat: number) {
  const player = state.players[seat];
  const seats = liveSeats(state);
  const least = minBet(state, seat);
  const short = player.chips < least;
  const other = seats.length === 2 ? state.players[seats.find((candidate) => candidate !== seat)!] : undefined;
  const previous = previousLive(state, seat);

  return {
    least,
    short,
    canBet: !short,
    canRaise: player.chips >= least * 2,
    // A seen player cannot demand a show from a blind one.
    canShow: !short && other !== undefined && !(player.seen && !other.seen),
    canSideshow: !short && seats.length > 2 && seats.every((candidate) => state.players[candidate].seen) && previous !== seat,
    previous,
  };
}

function show(state: TeenPattiState, seat: number, ctx: KitCtx): string | void {
  const choice = options(state, seat);
  if (!choice.canShow) return "You cannot ask for a show now.";
  pay(state, seat, choice.least);
  ctx.say(`${state.players[seat].name} paid ${choice.least} for a show.`, "chips");
  showdown(state, seat, ctx);
}

function allIn(state: TeenPattiState, seat: number, ctx: KitCtx): string | void {
  const player = state.players[seat];
  if (!options(state, seat).short) return "You can still bet.";
  pay(state, seat, player.chips);
  ctx.say(`${player.name} is out of chips, so everyone shows.`, "chips");
  showdown(state, seat, ctx);
}

function sideshow(state: TeenPattiState, seat: number, ctx: KitCtx): string | void {
  const choice = options(state, seat);
  if (!choice.canSideshow) return "You cannot ask for a sideshow now.";
  pay(state, seat, choice.least);
  state.stake = Math.ceil(choice.least / 2);
  state.lastBettor = seat;
  state.ask = { from: seat, to: choice.previous };
  state.stage = "sideshow";
  ctx.say(`${state.players[seat].name} bet ${choice.least} and asked ${state.players[choice.previous].name} for a sideshow.`, "chips");
}

function answer(state: TeenPattiState, accept: boolean, ctx: KitCtx): void {
  const { from, to } = state.ask!;
  state.ask = undefined;

  if (!accept) {
    ctx.say(`${state.players[to].name} refused the sideshow.`);
    afterMove(state, from, ctx);
    return;
  }

  // Equal hands: the player who asked must pack.
  const loser = compareTeenPatti(state.players[from].hand, state.players[to].hand) > 0 ? to : from;
  state.players[loser].live = false;
  ctx.say(`Sideshow: ${state.players[loser].name} had the lower hand and packed.`);
  afterMove(state, from, ctx);
}

function deal(state: TeenPattiState, ctx: KitCtx): void {
  for (const player of state.players) {
    if (player.chips < state.boot) player.out = true;
    player.hand = [];
    player.seen = false;
    player.shown = false;
    player.paid = 0;
    player.live = !player.out;
  }

  const deck = shuffle(makeDeck(), ctx.rng);
  state.pot = 0;
  state.stake = state.boot;
  state.ask = undefined;
  state.summary = undefined;

  liveSeats(state).forEach((seat, index) => {
    state.players[seat].hand = sortCards(deck.slice(index * 3, index * 3 + 3));
    pay(state, seat, state.boot);
  });

  state.stage = "bet";
  state.turn = nextLive(state, state.dealer);
  state.lastBettor = state.dealer;
}

export const teenPatti: KitModule<TeenPattiState> = {
  id: "teenPatti",

  create(seats, options_, ctx) {
    const chips = Number(options_.chips ?? 1000);
    const state: TeenPattiState = {
      players: seats.map((seat) => ({ ...seat, chips, hand: [], seen: false, live: false, out: false, paid: 0, shown: false })),
      boot: Number(options_.boot ?? 10),
      hands: Number(options_.rounds ?? 20),
      round: 1,
      dealer: 0,
      stage: "bet",
      turn: 0,
      stake: 0,
      pot: 0,
      lastBettor: 0,
    };
    deal(state, ctx);
    return state;
  },

  actors(state) {
    if (state.stage === "bet") return [state.players[state.turn].id];
    if (state.stage === "sideshow" && state.ask) return [state.players[state.ask.to].id];
    return [];
  },

  act(state, playerId, action, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);

    if (state.stage === "sideshow") {
      if (action.action === "accept" || action.action === "refuse") return answer(state, action.action === "accept", ctx);
      return "Accept or refuse the sideshow.";
    }

    switch (action.action) {
      case "see":
        if (state.players[seat].seen) return "You have already seen your cards.";
        state.players[seat].seen = true;
        ctx.say(`${state.players[seat].name} looked at their cards.`);
        return;
      case "pack":
        return pack(state, seat, ctx);
      case "bet":
        return bet(state, seat, Number(action.value), ctx);
      case "show":
        return show(state, seat, ctx);
      case "sideshow":
        return sideshow(state, seat, ctx);
      case "allin":
        return allIn(state, seat, ctx);
      default:
        return "That is not possible right now.";
    }
  },

  auto(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (state.stage === "sideshow") answer(state, false, ctx);
    else pack(state, seat, ctx);
  },

  leave(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (seat < 0) return;
    const player = state.players[seat];
    player.out = true;
    if (player.live && (state.stage === "bet" || state.stage === "sideshow")) pack(state, seat, ctx);
    else if (state.stage === "roundEnd" && matchOver(state)) {
      const staying = state.players.filter((candidate) => !candidate.out);
      const best = Math.max(0, ...staying.map((candidate) => candidate.chips));
      state.winnerIds = staying.filter((candidate) => candidate.chips === best).map((candidate) => candidate.id);
      state.stage = "done";
    }
  },

  status(state) {
    if (state.stage === "done") return { phase: "finished", winnerIds: state.winnerIds ?? [] };
    if (state.stage === "roundEnd") return { phase: "roundEnd", delayMs: 12_000 };
    return { phase: "playing" };
  },

  nextRound(state, ctx) {
    state.round += 1;
    const count = state.players.length;
    for (let step = 1; step <= count; step += 1) {
      const seat = (state.dealer + step) % count;
      if (!state.players[seat].out && state.players[seat].chips >= state.boot) {
        state.dealer = seat;
        break;
      }
    }
    deal(state, ctx);
  },

  view(state, playerId): KitViewBody {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const me = state.players[seat];
    const acting = this.actors(state);
    const actor = state.players.find((player) => player.id === acting[0]);
    const myTurn = acting.includes(playerId);
    const ended = state.stage === "roundEnd" || state.stage === "done";
    const controls: KitViewBody["controls"] = [];

    if (myTurn && state.stage === "sideshow") {
      controls.push({ kind: "button", action: "accept", label: "Accept sideshow", tone: "primary" });
      controls.push({ kind: "button", action: "refuse", label: "Refuse", tone: "plain" });
    } else if (myTurn) {
      const choice = options(state, seat);
      const word = me.seen ? "Chaal" : "Blind";
      if (!me.seen) controls.push({ kind: "button", action: "see", label: "See my cards", tone: "plain" });
      if (choice.canBet) {
        controls.push({
          kind: "choice",
          action: "bet",
          label: me.seen ? "Chaal" : "Bet blind",
          options: [choice.least, ...(choice.canRaise ? [choice.least * 2] : [])].map((value) => ({ value, label: `${word} ${value}` })),
        });
      }
      if (choice.canShow) controls.push({ kind: "button", action: "show", label: `Show (${choice.least})`, tone: "primary" });
      if (choice.canSideshow) controls.push({ kind: "button", action: "sideshow", label: `Sideshow (${choice.least})`, tone: "plain" });
      if (choice.short) controls.push({ kind: "button", action: "allin", label: `All in ${me.chips} and show`, tone: "primary" });
      controls.push({ kind: "button", action: "pack", label: "Pack", tone: "danger" });
    }

    return {
      headline: state.stage === "sideshow" && actor ? (myTurn ? `${state.players[state.ask!.from].name} asks you for a sideshow` : `${actor.name} is deciding on a sideshow`) : actor ? turnLine(actor, playerId) : state.summary?.title ?? "",
      hint: myTurn && state.stage === "bet" ? (me.seen ? `You have a ${teenPattiName(me.hand).toLowerCase()}.` : "You are playing blind: your bets cost half.") : undefined,
      seats: state.players.map((player, index) => ({
        id: player.id,
        name: player.name,
        chips: player.chips,
        line: player.paid > 0 ? `In for ${player.paid}` : undefined,
        cards: ended && player.shown ? player.hand : undefined,
        acting: acting.includes(player.id),
        out: player.out,
        tags: [
          index === state.dealer ? "Dealer" : "",
          player.out ? "Out" : !player.live && player.hand.length > 0 ? "Packed" : player.hand.length > 0 ? (player.seen ? "Seen" : "Blind") : "",
        ].filter(Boolean),
      })),
      zones: [],
      info: [`Hand ${state.round} of ${state.hands}`, `Pot ${state.pot}`, `Stake ${state.stake}`, `Boot ${state.boot}`],
      // Blind players hold three face-down cards.
      hand: !me || me.hand.length === 0 || (!me.live && !ended) ? [] : me.seen || me.shown ? me.hand : me.hand.map((_, index) => ({ id: `back${index}` })),
      playable: [],
      controls,
      summary: ended ? state.summary : undefined,
      standings: [...state.players].sort((a, b) => b.chips - a.chips).map((player) => ({ id: player.id, name: player.name, value: `${player.chips} chips` })),
    };
  },
};
