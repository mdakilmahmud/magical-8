/**
 * Hearts. Avoid points: each heart is 1 and the queen of spades is 13.
 * Taking all 26 ("shooting the moon") gives 26 to everyone else instead.
 * The match ends when someone reaches the limit; the lowest score wins.
 */
import { high, makeDeck, names, shuffle, sortCards, take, text } from "../kit/cards";
import { trickWinner, turnLine, type TrickPlay } from "../kit/tricks";
import type { KitCard, KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

type PassDirection = "left" | "right" | "across" | "none";

interface HeartsPlayer {
  id: string;
  name: string;
  hand: KitCard[];
  taken: KitCard[];
  score: number;
  /** Cards picked to pass, hidden until everyone has chosen. */
  passing?: KitCard[];
  received?: string[];
}

export interface HeartsState {
  players: HeartsPlayer[];
  limit: number;
  round: number;
  stage: "pass" | "play" | "roundEnd" | "done";
  passDirection: PassDirection;
  trick: TrickPlay[];
  lastTrick?: { plays: TrickPlay[]; winner: number };
  turn: number;
  heartsBroken: boolean;
  tricksPlayed: number;
  summary?: KitSummary;
  winnerIds?: string[];
}

export function heartsPoints(card: KitCard): number {
  if (card.suit === "hearts") return 1;
  return card.suit === "spades" && card.rank === "Q" ? 13 : 0;
}

function directions(count: number): PassDirection[] {
  return count === 4 ? ["left", "right", "across", "none"] : ["left", "right", "none"];
}

function deal(state: HeartsState, ctx: KitCtx): void {
  const count = state.players.length;
  // With three players the 2♦ comes out; with five the 2♦ and the 2♣.
  const removed = count === 3 ? ["2d"] : count === 5 ? ["2d", "2c"] : [];
  const deck = shuffle(makeDeck().filter((card) => !removed.includes(card.id)), ctx.rng);
  const size = deck.length / count;

  state.players.forEach((player, index) => {
    player.hand = sortCards(deck.slice(index * size, (index + 1) * size));
    player.taken = [];
    player.passing = undefined;
    player.received = undefined;
  });

  const cycle = directions(count);
  state.passDirection = cycle[(state.round - 1) % cycle.length];
  state.trick = [];
  state.lastTrick = undefined;
  state.heartsBroken = false;
  state.tricksPlayed = 0;
  state.summary = undefined;

  if (state.passDirection === "none") beginPlay(state);
  else state.stage = "pass";
}

function beginPlay(state: HeartsState): void {
  state.stage = "play";
  const opening = openingCard(state);
  state.turn = state.players.findIndex((player) => player.hand.some((card) => card.id === opening.id));
}

/** The lowest club in play leads the first trick. */
function openingCard(state: HeartsState): KitCard {
  const clubs = state.players.flatMap((player) => player.hand).filter((card) => card.suit === "clubs");
  return clubs.sort((a, b) => high(a.rank) - high(b.rank))[0];
}

export function heartsLegal(state: HeartsState, seat: number): KitCard[] {
  const hand = state.players[seat].hand;
  const first = state.tricksPlayed === 0;

  if (state.trick.length === 0) {
    if (first) return [openingCard(state)];
    const safe = hand.filter((card) => card.suit !== "hearts");
    return state.heartsBroken || safe.length === 0 ? hand : safe;
  }

  const led = state.trick[0].card.suit;
  const following = hand.filter((card) => card.suit === led);
  if (following.length > 0) return following;

  if (first) {
    const clean = hand.filter((card) => heartsPoints(card) === 0);
    if (clean.length > 0) return clean;
  }

  return hand;
}

function finishRound(state: HeartsState, ctx: KitCtx): void {
  const points = state.players.map((player) => player.taken.reduce((sum, card) => sum + heartsPoints(card), 0));
  const moon = points.indexOf(26);
  const added = moon >= 0 ? points.map((_, index) => (index === moon ? 0 : 26)) : points;

  state.players.forEach((player, index) => {
    player.score += added[index];
  });

  const lines = moon >= 0 ? [`${state.players[moon].name} shot the moon. Everyone else takes 26.`] : [];
  const over = state.players.some((player) => player.score >= state.limit);

  if (over) {
    const best = Math.min(...state.players.map((player) => player.score));
    const winners = state.players.filter((player) => player.score === best);
    state.winnerIds = winners.map((player) => player.id);
    state.stage = "done";
    lines.push(`${names(winners.map((player) => player.name))} ${winners.length === 1 ? "wins" : "win"} with the lowest score.`);
    ctx.say(lines[lines.length - 1], "win");
  } else {
    state.stage = "roundEnd";
    ctx.say(`Round ${state.round} is over.`, "win");
  }

  state.summary = {
    title: over ? "Match over" : `Round ${state.round} over`,
    lines,
    columns: ["This round", "Total"],
    rows: state.players.map((player, index) => ({ name: player.name, cells: [`+${added[index]}`, String(player.score)] })),
  };
}

function playCard(state: HeartsState, seat: number, cardId: string, ctx: KitCtx): string | void {
  const legal = heartsLegal(state, seat);
  const card = legal.find((candidate) => candidate.id === cardId);
  if (!card) return "You cannot play that card now.";

  const player = state.players[seat];
  take(player.hand, [cardId]);
  state.trick.push({ seat, card });
  if (card.suit === "hearts") state.heartsBroken = true;
  ctx.say(`${player.name} played ${text(card)}.`, "play");

  if (state.trick.length < state.players.length) {
    state.turn = (seat + 1) % state.players.length;
    return;
  }

  const winner = trickWinner(state.trick).seat;
  state.players[winner].taken.push(...state.trick.map((play) => play.card));
  const points = state.trick.reduce((sum, play) => sum + heartsPoints(play.card), 0);
  ctx.say(`${state.players[winner].name} took the trick${points > 0 ? ` (${points} point${points === 1 ? "" : "s"})` : ""}.`);
  state.lastTrick = { plays: state.trick, winner };
  state.trick = [];
  state.tricksPlayed += 1;
  state.turn = winner;

  if (player.hand.length === 0) finishRound(state, ctx);
}

function completePass(state: HeartsState, ctx: KitCtx): void {
  const count = state.players.length;
  const step = state.passDirection === "left" ? 1 : state.passDirection === "right" ? count - 1 : 2;

  state.players.forEach((player, index) => {
    const receiver = state.players[(index + step) % count];
    receiver.received = player.passing!.map((card) => card.id);
    receiver.hand.push(...player.passing!);
  });

  for (const player of state.players) {
    player.hand = sortCards(player.hand);
    player.passing = undefined;
  }

  ctx.say(`Everyone passed three cards ${state.passDirection}.`);
  beginPlay(state);
}

function pass(state: HeartsState, seat: number, ids: string[], ctx: KitCtx): string | void {
  const player = state.players[seat];
  if (player.passing) return "You have already passed.";
  if (ids.length !== 3) return "Choose exactly three cards to pass.";
  const cards = take(player.hand, ids);
  if (!cards) return "Those cards are not in your hand.";
  player.passing = cards;
  ctx.say(`${player.name} chose cards to pass.`);
  if (state.players.every((candidate) => candidate.passing)) completePass(state, ctx);
}

export const hearts: KitModule<HeartsState> = {
  id: "hearts",

  create(seats, options, ctx) {
    const state: HeartsState = {
      players: seats.map((seat) => ({ ...seat, hand: [], taken: [], score: 0 })),
      limit: Number(options.target ?? 100),
      round: 1,
      stage: "pass",
      passDirection: "left",
      trick: [],
      turn: 0,
      heartsBroken: false,
      tricksPlayed: 0,
    };
    deal(state, ctx);
    return state;
  },

  actors(state) {
    if (state.stage === "pass") return state.players.filter((player) => !player.passing).map((player) => player.id);
    if (state.stage === "play") return [state.players[state.turn].id];
    return [];
  },

  act(state, playerId, action, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (state.stage === "pass" && action.action === "pass") return pass(state, seat, action.cards ?? [], ctx);
    if (state.stage === "play" && action.action === "play") return playCard(state, seat, action.cards?.[0] ?? "", ctx);
    return "That is not possible right now.";
  },

  auto(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);

    if (state.stage === "pass") {
      const hand = [...state.players[seat].hand].sort((a, b) => high(b.rank) - high(a.rank));
      pass(state, seat, hand.slice(0, 3).map((card) => card.id), ctx);
      return;
    }

    const legal = [...heartsLegal(state, seat)].sort((a, b) => high(a.rank) - high(b.rank));
    playCard(state, seat, legal[0].id, ctx);
  },

  status(state) {
    if (state.stage === "done") return { phase: "finished", winnerIds: state.winnerIds ?? [] };
    if (state.stage === "roundEnd") return { phase: "roundEnd", delayMs: 20_000 };
    return { phase: "playing" };
  },

  nextRound(state, ctx) {
    state.round += 1;
    deal(state, ctx);
  },

  view(state, playerId): KitViewBody {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const me = state.players[seat];
    const acting = this.actors(state);
    const myTurn = acting.includes(playerId);
    const shown = state.trick.length > 0 ? state.trick : state.lastTrick?.plays ?? [];
    let headline = "";
    let hint: string | undefined;

    if (state.stage === "pass") {
      headline = me && !me.passing ? `Pass three cards ${state.passDirection}` : "Waiting for the others to pass";
      hint = me && !me.passing ? "Tap three cards, then pass them." : undefined;
    } else if (state.stage === "play") {
      headline = turnLine(state.players[state.turn], playerId);
      hint = myTurn ? (state.trick.length === 0 ? "Lead a card." : "Follow suit if you can.") : undefined;
    } else {
      headline = state.summary?.title ?? "";
    }

    return {
      headline,
      hint,
      seats: state.players.map((player) => ({
        id: player.id,
        name: player.name,
        count: player.hand.length,
        score: `${player.score} pts`,
        line: `${player.taken.reduce((sum, card) => sum + heartsPoints(card), 0)} this round`,
        acting: acting.includes(player.id),
        tags: state.stage === "pass" && player.passing ? ["Passed"] : undefined,
      })),
      zones: [
        {
          id: "trick",
          label:
            state.trick.length > 0 || !state.lastTrick
              ? "Trick"
              : `Last trick · ${state.players[state.lastTrick.winner].name} took it`,
          cards: shown.map((play) => play.card),
          owners: shown.map((play) => state.players[play.seat].name),
        },
      ],
      info: [
        `Round ${state.round}`,
        `Ends at ${state.limit}`,
        state.heartsBroken ? "Hearts broken" : "Hearts not broken",
      ],
      hand: me ? me.hand : [],
      playable: state.stage === "play" && myTurn ? heartsLegal(state, seat).map((card) => card.id) : [],
      controls:
        state.stage === "pass" && myTurn
          ? [{ kind: "button", action: "pass", label: `Pass ${state.passDirection}`, tone: "primary", cards: { min: 3, max: 3 } }]
          : [],
      summary: state.stage === "roundEnd" || state.stage === "done" ? state.summary : undefined,
      standings: [...state.players]
        .sort((a, b) => a.score - b.score)
        .map((player) => ({ id: player.id, name: player.name, value: `${player.score} pts` })),
    };
  },
};
