/**
 * Blackjack against the house, play chips only. Six decks, the dealer stands
 * on every 17, blackjack pays 3 to 2. Players may double on their first two
 * cards and split a pair once.
 */
import { makeDeck, names, shuffle, texts } from "../kit/cards";
import { turnLine } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

export const MIN_BET = 10;
export const MAX_BET = 500;
const DECKS = 6;

interface Hand {
  cards: KitCard[];
  bet: number;
  done: boolean;
  doubled?: boolean;
  fromSplit?: boolean;
  result?: string;
}

interface BlackjackPlayer {
  id: string;
  name: string;
  chips: number;
  bet?: number;
  hands: Hand[];
  out: boolean;
  /** Chips won or lost this hand. */
  net: number;
}

export interface BlackjackState {
  players: BlackjackPlayer[];
  rounds: number;
  round: number;
  stage: "bet" | "play" | "roundEnd" | "done";
  shoe: KitCard[];
  dealer: KitCard[];
  dealerShown: boolean;
  turn: number;
  hand: number;
  summary?: KitSummary;
  winnerIds?: string[];
}

export function handTotal(cards: KitCard[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;

  for (const card of cards) {
    if (card.rank === "A") {
      aces += 1;
      total += 11;
    } else {
      total += ["J", "Q", "K"].includes(card.rank) ? 10 : Number(card.rank);
    }
  }

  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }

  return { total, soft: aces > 0 };
}

const isBlackjack = (hand: Hand): boolean => hand.cards.length === 2 && !hand.fromSplit && handTotal(hand.cards).total === 21;
const tenValue = (card: KitCard): number => (card.rank === "A" ? 11 : ["J", "Q", "K", "10"].includes(card.rank) ? 10 : Number(card.rank));

function draw(state: BlackjackState, ctx: KitCtx): KitCard {
  if (state.shoe.length === 0) state.shoe = shuffle(makeDeck(DECKS), ctx.rng);
  return state.shoe.pop()!;
}

function inPlay(state: BlackjackState): BlackjackPlayer[] {
  return state.players.filter((player) => !player.out);
}

function startBetting(state: BlackjackState, ctx: KitCtx): void {
  for (const player of state.players) {
    if (player.chips < MIN_BET) player.out = true;
    player.bet = undefined;
    player.hands = [];
    player.net = 0;
  }

  // A fresh shoe once three quarters of it has been dealt.
  if (state.shoe.length < (DECKS * 52) / 4) state.shoe = shuffle(makeDeck(DECKS), ctx.rng);
  state.dealer = [];
  state.dealerShown = false;
  state.summary = undefined;
  state.stage = inPlay(state).length > 0 ? "bet" : "done";
  if (state.stage === "done") finishMatch(state);
}

function finishMatch(state: BlackjackState): string {
  const best = Math.max(...state.players.map((player) => player.chips));
  const top = state.players.filter((player) => player.chips === best);
  state.winnerIds = top.map((player) => player.id);
  state.stage = "done";
  return `${names(top.map((player) => player.name))} ${top.length === 1 ? "finishes" : "finish"} with the most chips.`;
}

function settle(state: BlackjackState, ctx: KitCtx): void {
  state.dealerShown = true;
  const dealerHand: Hand = { cards: state.dealer, bet: 0, done: true };
  const dealerBlackjack = isBlackjack(dealerHand);
  const anyStanding = inPlay(state).some((player) => player.hands.some((hand) => handTotal(hand.cards).total <= 21 && !isBlackjack(hand)));

  if (!dealerBlackjack && anyStanding) {
    while (handTotal(state.dealer).total < 17) state.dealer.push(draw(state, ctx));
  }

  const dealerTotal = handTotal(state.dealer).total;

  for (const player of inPlay(state)) {
    for (const hand of player.hands) {
      const total = handTotal(hand.cards).total;
      let back = 0;

      if (total > 21) hand.result = "Bust";
      else if (isBlackjack(hand) && !dealerBlackjack) {
        hand.result = "Blackjack";
        back = hand.bet + Math.floor(hand.bet * 1.5);
      } else if (dealerBlackjack) {
        hand.result = isBlackjack(hand) ? "Push" : "Lose";
        back = isBlackjack(hand) ? hand.bet : 0;
      } else if (dealerTotal > 21 || total > dealerTotal) {
        hand.result = "Win";
        back = hand.bet * 2;
      } else if (total === dealerTotal) {
        hand.result = "Push";
        back = hand.bet;
      } else {
        hand.result = "Lose";
      }

      player.chips += back;
      player.net += back - hand.bet;
    }
  }

  const lines = [`The dealer has ${dealerBlackjack ? "blackjack" : dealerTotal > 21 ? `${dealerTotal} and busts` : dealerTotal} (${texts(state.dealer)}).`];
  const over = state.round >= state.rounds || state.players.every((player) => player.out || player.chips < MIN_BET);
  if (over) lines.push(finishMatch(state));
  else state.stage = "roundEnd";
  ctx.say(lines[0], "win");

  state.summary = {
    title: over ? "Game over" : `Hand ${state.round} of ${state.rounds} over`,
    lines,
    columns: ["Result", "This hand", "Chips"],
    rows: state.players
      .filter((player) => player.hands.length > 0)
      .map((player) => ({
        name: player.name,
        cells: [player.hands.map((hand) => `${hand.result} (${handTotal(hand.cards).total})`).join(", "), `${player.net >= 0 ? "+" : "−"}${Math.abs(player.net)}`, String(player.chips)],
      })),
  };
}

/** Moves to the next hand that still needs a decision, or settles. */
function advance(state: BlackjackState, ctx: KitCtx): void {
  for (let seat = state.turn; seat < state.players.length; seat += 1) {
    const player = state.players[seat];
    const index = player.out ? -1 : player.hands.findIndex((hand) => !hand.done);
    if (index >= 0) {
      state.turn = seat;
      state.hand = index;
      return;
    }
  }
  settle(state, ctx);
}

function dealCards(state: BlackjackState, ctx: KitCtx): void {
  const players = inPlay(state);
  for (const player of players) {
    player.chips -= player.bet!;
    player.hands = [{ cards: [], bet: player.bet!, done: false }];
  }

  for (let pass = 0; pass < 2; pass += 1) {
    for (const player of players) player.hands[0].cards.push(draw(state, ctx));
    state.dealer.push(draw(state, ctx));
  }

  for (const player of players) {
    if (isBlackjack(player.hands[0])) {
      player.hands[0].done = true;
      ctx.say(`${player.name} has blackjack.`, "win");
    }
  }

  state.stage = "play";
  state.turn = 0;
  state.hand = 0;
  ctx.say(`The dealer shows ${texts([state.dealer[0]])}.`);

  // The dealer checks the hole card under an ace or a ten.
  if (tenValue(state.dealer[0]) >= 10 && handTotal(state.dealer).total === 21) settle(state, ctx);
  else advance(state, ctx);
}

function placeBet(state: BlackjackState, seat: number, amount: number, ctx: KitCtx): string | void {
  const player = state.players[seat];
  const most = Math.min(MAX_BET, player.chips);
  if (!Number.isInteger(amount) || amount < MIN_BET || amount > most) return `Bet from ${MIN_BET} to ${most}.`;
  player.bet = amount;
  ctx.say(`${player.name} bet ${amount}.`, "chips");
  if (inPlay(state).every((candidate) => candidate.bet !== undefined)) dealCards(state, ctx);
}

function moves(state: BlackjackState, seat: number): { double: boolean; split: boolean } {
  const player = state.players[seat];
  const hand = player.hands[state.hand];
  const first = hand.cards.length === 2;
  return {
    double: first && player.chips >= hand.bet,
    split: first && player.hands.length === 1 && tenValue(hand.cards[0]) === tenValue(hand.cards[1]) && player.chips >= hand.bet,
  };
}

function play(state: BlackjackState, seat: number, move: string, ctx: KitCtx): string | void {
  const player = state.players[seat];
  const hand = player.hands[state.hand];
  const can = moves(state, seat);

  if (move === "hit" || move === "double") {
    if (move === "double") {
      if (!can.double) return "You can only double on your first two cards.";
      player.chips -= hand.bet;
      hand.bet *= 2;
      hand.doubled = true;
    }
    const card = draw(state, ctx);
    hand.cards.push(card);
    const total = handTotal(hand.cards).total;
    ctx.say(`${player.name} ${move === "double" ? "doubled and " : ""}drew ${texts([card])}${total > 21 ? " and went bust" : ""}.`, total > 21 ? "alert" : "draw");
    if (total >= 21 || move === "double") hand.done = true;
  } else if (move === "stand") {
    hand.done = true;
    ctx.say(`${player.name} stands on ${handTotal(hand.cards).total}.`);
  } else if (move === "split") {
    if (!can.split) return "You can only split a pair, once.";
    player.chips -= hand.bet;
    const second: Hand = { cards: [hand.cards.pop()!, draw(state, ctx)], bet: hand.bet, done: false, fromSplit: true };
    hand.cards.push(draw(state, ctx));
    hand.fromSplit = true;
    player.hands.push(second);
    for (const each of player.hands) if (handTotal(each.cards).total === 21) each.done = true;
    ctx.say(`${player.name} split the pair.`, "chips");
  } else {
    return "That is not possible right now.";
  }

  advance(state, ctx);
}

export const blackjack: KitModule<BlackjackState> = {
  id: "blackjack",

  create(seats, options, ctx) {
    const chips = Number(options.chips ?? 1000);
    const state: BlackjackState = {
      players: seats.map((seat) => ({ ...seat, chips, hands: [], out: false, net: 0 })),
      rounds: Number(options.rounds ?? 10),
      round: 1,
      stage: "bet",
      shoe: [],
      dealer: [],
      dealerShown: false,
      turn: 0,
      hand: 0,
    };
    startBetting(state, ctx);
    return state;
  },

  actors(state) {
    if (state.stage === "bet") return inPlay(state).filter((player) => player.bet === undefined).map((player) => player.id);
    if (state.stage === "play") return [state.players[state.turn].id];
    return [];
  },

  act(state, playerId, action, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (state.stage === "bet" && action.action === "bet") return placeBet(state, seat, Number(action.value), ctx);
    if (state.stage === "play") return play(state, seat, action.action, ctx);
    return "That is not possible right now.";
  },

  auto(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (state.stage === "bet") placeBet(state, seat, MIN_BET, ctx);
    else play(state, seat, "stand", ctx);
  },

  leave(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (seat < 0) return;
    const player = state.players[seat];
    const wasActor = this.actors(state).includes(playerId);
    player.out = true;
    for (const hand of player.hands) hand.done = true;

    if (state.stage === "bet" && wasActor) {
      const rest = inPlay(state);
      if (rest.length > 0 && rest.every((candidate) => candidate.bet !== undefined)) dealCards(state, ctx);
    } else if (state.stage === "play" && wasActor) {
      advance(state, ctx);
    }

    if (inPlay(state).length === 0 && state.stage !== "done") finishMatch(state);
  },

  status(state) {
    if (state.stage === "done") return { phase: "finished", winnerIds: state.winnerIds ?? [] };
    if (state.stage === "roundEnd") return { phase: "roundEnd", delayMs: 10_000 };
    return { phase: "playing" };
  },

  nextRound(state, ctx) {
    state.round += 1;
    startBetting(state, ctx);
  },

  view(state, playerId): KitViewBody {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const me = state.players[seat];
    const acting = this.actors(state);
    const myTurn = acting.includes(playerId);
    const actor = state.stage === "play" ? state.players[state.turn] : undefined;
    const controls: KitViewBody["controls"] = [];

    if (myTurn && state.stage === "bet") {
      controls.push({ kind: "amount", action: "bet", label: "Bet", min: MIN_BET, max: Math.min(MAX_BET, me.chips), step: 10 });
    }

    if (myTurn && state.stage === "play") {
      const can = moves(state, seat);
      controls.push({ kind: "button", action: "hit", label: "Hit", tone: "primary" });
      controls.push({ kind: "button", action: "stand", label: "Stand", tone: "plain" });
      if (can.double) controls.push({ kind: "button", action: "double", label: "Double", tone: "plain" });
      if (can.split) controls.push({ kind: "button", action: "split", label: "Split", tone: "plain" });
    }

    const dealerCards = state.dealerShown ? state.dealer : state.dealer.map((card, index) => (index === 0 ? card : { id: "hole" }));
    const handLine = (hand: Hand): string => `${handTotal(hand.cards).total}${hand.result ? ` · ${hand.result}` : ""}`;

    return {
      headline:
        state.stage === "bet"
          ? me && me.bet === undefined && !me.out ? "Place your bet" : "Waiting for bets"
          : actor ? turnLine(actor, playerId) : state.summary?.title ?? "",
      hint: myTurn && state.stage === "play" ? `You have ${handTotal(me.hands[state.hand].cards).total}${me.hands.length > 1 ? ` on hand ${state.hand + 1}` : ""}.` : undefined,
      seats: state.players.map((player) => ({
        id: player.id,
        name: player.name,
        chips: player.chips,
        line: player.hands.length > 0 ? `Bet ${player.hands.reduce((sum, hand) => sum + hand.bet, 0)} · ${player.hands.map(handLine).join(" / ")}` : player.bet !== undefined ? `Bet ${player.bet}` : undefined,
        cards: player.hands.length === 1 ? player.hands[0].cards : undefined,
        groups: player.hands.length > 1 ? player.hands.map((hand) => hand.cards) : undefined,
        acting: acting.includes(player.id),
        out: player.out,
        tags: player.out ? ["Out"] : undefined,
      })),
      zones: [
        {
          id: "dealer",
          label: state.dealer.length === 0 ? "Dealer" : state.dealerShown ? `Dealer · ${handTotal(state.dealer).total}` : "Dealer",
          cards: dealerCards,
        },
      ],
      info: [`Hand ${state.round} of ${state.rounds}`, "Dealer stands on 17", "Blackjack pays 3 to 2"],
      hand: [],
      playable: [],
      controls,
      summary: state.stage === "roundEnd" || state.stage === "done" ? state.summary : undefined,
      standings: [...state.players].sort((a, b) => b.chips - a.chips).map((player) => ({ id: player.id, name: player.name, value: `${player.chips} chips` })),
    };
  },
};
