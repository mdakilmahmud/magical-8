/**
 * Uno, as printed in the official rules. 108 cards, seven each, match the
 * color, number or symbol. Skip, Reverse and Draw Two; Wild and Wild Draw
 * Four. Say UNO when you are down to one card, or draw two if you are caught.
 * Wild Draw Four may be played as a bluff and challenged. The winner of each
 * hand scores the cards left in the other hands; first to the target wins.
 */
import { shuffle } from "../kit/cards";
import { turnLine } from "../kit/tricks";
import type { KitCtx, KitModule, KitSummary, KitViewBody } from "../kit/types";

export type UnoColor = "red" | "yellow" | "green" | "blue";
export type UnoKind = "number" | "skip" | "reverse" | "draw2" | "wild" | "wild4";

export interface UnoCard {
  id: string;
  color: UnoColor | "wild";
  kind: UnoKind;
  value?: number;
}

interface UnoPlayer {
  id: string;
  name: string;
  hand: UnoCard[];
  score: number;
  left?: boolean;
}

export interface UnoState {
  players: UnoPlayer[];
  target: number;
  round: number;
  dealer: number;
  turn: number;
  direction: 1 | -1;
  /** "color": the first player names the color of a Wild turned up at the start. "respond": answering a Wild Draw Four. */
  stage: "color" | "play" | "respond" | "roundEnd" | "done";
  deck: UnoCard[];
  discard: UnoCard[];
  color: UnoColor;
  /** The card drawn this turn, which may still be played. */
  drawn?: string;
  /** The player to move has said UNO. */
  called: boolean;
  /** A player who went down to one card without saying UNO, until the next player moves. */
  exposed?: number;
  wild4?: { seat: number; guilty: boolean; color: UnoColor };
  summary?: KitSummary;
  winnerIds?: string[];
}

export const UNO_COLORS: UnoColor[] = ["red", "yellow", "green", "blue"];
export const COLOR_WORD: Record<UnoColor, string> = { red: "Red", yellow: "Yellow", green: "Green", blue: "Blue" };
const KIND_WORD: Record<UnoKind, string> = { number: "", skip: "Skip", reverse: "Reverse", draw2: "Draw Two", wild: "Wild", wild4: "Wild Draw Four" };

export function buildUnoDeck(): UnoCard[] {
  const cards: UnoCard[] = [];
  for (const color of UNO_COLORS) {
    cards.push({ id: `${color}-0`, color, kind: "number", value: 0 });
    for (let copy = 1; copy <= 2; copy += 1) {
      for (let value = 1; value <= 9; value += 1) cards.push({ id: `${color}-${value}-${copy}`, color, kind: "number", value });
      for (const kind of ["skip", "reverse", "draw2"] as const) cards.push({ id: `${color}-${kind}-${copy}`, color, kind });
    }
  }
  for (let copy = 1; copy <= 4; copy += 1) {
    cards.push({ id: `wild-${copy}`, color: "wild", kind: "wild" });
    cards.push({ id: `wild4-${copy}`, color: "wild", kind: "wild4" });
  }
  return cards;
}

export function unoPoints(card: UnoCard): number {
  if (card.kind === "number") return card.value ?? 0;
  return card.color === "wild" ? 50 : 20;
}

export function unoName(card: UnoCard): string {
  if (card.color === "wild") return KIND_WORD[card.kind];
  return `${COLOR_WORD[card.color]} ${card.kind === "number" ? card.value : KIND_WORD[card.kind]}`;
}

export function canPlayUno(card: UnoCard, top: UnoCard, color: UnoColor): boolean {
  if (card.color === "wild" || card.color === color) return true;
  if (card.kind !== top.kind) return false;
  return card.kind !== "number" || card.value === top.value;
}

const top = (state: UnoState): UnoCard => state.discard[state.discard.length - 1];
const inGame = (state: UnoState): number[] => state.players.flatMap((player, seat) => (player.left ? [] : [seat]));
const playable = (state: UnoState, card: UnoCard): boolean => canPlayUno(card, top(state), state.color);

function nextSeat(state: UnoState, from: number, steps = 1, direction: 1 | -1 = state.direction): number {
  const count = state.players.length;
  let seat = from;
  for (let step = 0; step < steps; step += 1) {
    for (let tries = 0; tries < count; tries += 1) {
      seat = (seat + direction + count) % count;
      if (!state.players[seat].left) break;
    }
  }
  return seat;
}

function setTurn(state: UnoState, seat: number): void {
  state.turn = seat;
  state.drawn = undefined;
  state.called = false;
}

function drawCards(state: UnoState, seat: number, count: number, ctx: KitCtx): UnoCard[] {
  const drawn: UnoCard[] = [];
  for (let index = 0; index < count; index += 1) {
    if (state.deck.length === 0 && state.discard.length > 1) {
      const kept = state.discard.pop()!;
      state.deck = shuffle(state.discard, ctx.rng);
      state.discard = [kept];
      ctx.say("The discard pile was shuffled into a new draw pile.");
    }
    const card = state.deck.pop();
    if (!card) break;
    state.players[seat].hand.push(card);
    drawn.push(card);
  }
  return drawn;
}

function deal(state: UnoState, ctx: KitCtx): void {
  state.deck = shuffle(buildUnoDeck(), ctx.rng);
  state.discard = [];
  state.direction = 1;
  state.exposed = undefined;
  state.wild4 = undefined;
  state.summary = undefined;
  for (const player of state.players) player.hand = [];
  const seats = inGame(state);
  for (let round = 0; round < 7; round += 1) {
    for (const seat of seats) state.players[seat].hand.push(state.deck.pop()!);
  }

  // A Wild Draw Four turned up goes back into the deck and another card is turned.
  let first = state.deck.pop()!;
  while (first.kind === "wild4") {
    state.deck.push(first);
    state.deck = shuffle(state.deck, ctx.rng);
    first = state.deck.pop()!;
  }
  state.discard.push(first);
  state.color = first.color === "wild" ? "red" : first.color;
  state.stage = "play";

  const lead = nextSeat(state, state.dealer);
  setTurn(state, lead);
  ctx.say(`Round ${state.round}. ${state.players[state.dealer].name} deals and turns up ${unoName(first)}.`, "play");

  if (first.kind === "skip") {
    ctx.say(`${state.players[lead].name} is skipped.`);
    setTurn(state, nextSeat(state, lead));
  } else if (first.kind === "reverse") {
    state.direction = -1;
    ctx.say(`Play goes the other way, and ${state.players[state.dealer].name} starts.`);
    setTurn(state, state.dealer);
  } else if (first.kind === "draw2") {
    drawCards(state, lead, 2, ctx);
    ctx.say(`${state.players[lead].name} draws 2 and is skipped.`, "draw");
    setTurn(state, nextSeat(state, lead));
  } else if (first.kind === "wild") {
    state.stage = "color";
  }
}

function endRound(state: UnoState, seat: number, ctx: KitCtx): void {
  const winner = state.players[seat];
  const others = state.players.filter((player, index) => index !== seat && !player.left);
  const points = others.reduce((sum, player) => sum + player.hand.reduce((total, card) => total + unoPoints(card), 0), 0);
  winner.score += points;
  state.exposed = undefined;
  state.wild4 = undefined;
  state.drawn = undefined;
  const lines = [`${winner.name} went out and scores ${points} points.`];
  const rows = state.players
    .filter((player) => !player.left)
    .map((player) => ({ name: player.name, cells: [String(player.hand.length), String(player.hand.reduce((total, card) => total + unoPoints(card), 0)), String(player.score)] }));

  if (winner.score >= state.target) {
    state.stage = "done";
    state.winnerIds = [winner.id];
    lines.push(`${winner.name} reaches ${winner.score} and wins the game.`);
    state.summary = { title: "Game over", lines, columns: ["Cards left", "Points", "Score"], rows };
    ctx.say(lines.join(" "), "win");
  } else {
    state.stage = "roundEnd";
    state.summary = { title: `Round ${state.round} over`, lines, columns: ["Cards left", "Points", "Score"], rows };
    ctx.say(lines[0], "win");
  }
}

function finishAlone(state: UnoState, ctx: KitCtx): void {
  const [seat] = inGame(state);
  const player = state.players[seat];
  state.stage = "done";
  state.winnerIds = [player.id];
  state.summary = { title: "Game over", lines: [`Everyone else left. ${player.name} wins.`] };
  ctx.say(state.summary.lines[0], "win");
}

function play(state: UnoState, seat: number, id: string | undefined, value: string | number | undefined, ctx: KitCtx): string | void {
  const player = state.players[seat];
  const card = player.hand.find((held) => held.id === id);
  if (!card) return "That card is not in your hand.";
  if (state.drawn && card.id !== state.drawn) return "You may only play the card you just drew.";
  if (!playable(state, card)) return `That card does not match. Play ${COLOR_WORD[state.color].toLowerCase()}, the same number or symbol, or a Wild.`;
  const chosen = card.color === "wild" ? (value as UnoColor) : undefined;
  if (card.color === "wild" && !UNO_COLORS.includes(chosen!)) return "Choose a color for the Wild.";

  const before = state.color;
  player.hand.splice(player.hand.indexOf(card), 1);
  state.discard.push(card);
  state.color = chosen ?? (card.color as UnoColor);
  state.exposed = undefined;
  ctx.say(`${player.name} played ${unoName(card)}${chosen ? ` and chose ${COLOR_WORD[chosen].toLowerCase()}` : ""}.`, "play");

  if (player.hand.length === 1) {
    if (state.called) ctx.say(`${player.name}: “UNO!”`, "alert");
    else state.exposed = seat;
  }

  const victim = nextSeat(state, seat);
  if (player.hand.length === 0) {
    // The next player still draws for a final Draw Two or Wild Draw Four.
    if (card.kind === "draw2" || card.kind === "wild4") {
      const count = card.kind === "draw2" ? 2 : 4;
      drawCards(state, victim, count, ctx);
      ctx.say(`${state.players[victim].name} draws ${count}.`, "draw");
    }
    endRound(state, seat, ctx);
    return;
  }

  const twoLeft = inGame(state).length === 2;
  if (card.kind === "skip" || (card.kind === "reverse" && twoLeft)) {
    ctx.say(`${state.players[victim].name} is skipped.`);
    setTurn(state, nextSeat(state, seat, 2));
  } else if (card.kind === "reverse") {
    state.direction = state.direction === 1 ? -1 : 1;
    ctx.say("Play goes the other way.");
    setTurn(state, nextSeat(state, seat));
  } else if (card.kind === "draw2") {
    drawCards(state, victim, 2, ctx);
    ctx.say(`${state.players[victim].name} draws 2 and is skipped.`, "draw");
    setTurn(state, nextSeat(state, seat, 2));
  } else if (card.kind === "wild4") {
    state.wild4 = { seat, guilty: player.hand.some((held) => held.color === before), color: before };
    state.stage = "respond";
    setTurn(state, victim);
  } else {
    setTurn(state, victim);
  }
}

function respond(state: UnoState, seat: number, challenge: boolean, ctx: KitCtx): void {
  const pending = state.wild4!;
  const player = state.players[seat];
  const offender = state.players[pending.seat];
  state.wild4 = undefined;
  state.stage = "play";

  if (challenge && !offender.left) {
    if (pending.guilty) {
      drawCards(state, pending.seat, 4, ctx);
      ctx.say(`${player.name} challenged. ${offender.name} had a matching color and draws 4 instead.`, "alert");
      if (offender.hand.length > 1 && state.exposed === pending.seat) state.exposed = undefined;
      setTurn(state, seat);
      return;
    }
    drawCards(state, seat, 6, ctx);
    ctx.say(`${player.name} challenged, but the Wild Draw Four was legal. ${player.name} draws 6.`, "alert");
  } else {
    drawCards(state, seat, 4, ctx);
    ctx.say(`${player.name} draws 4 and is skipped.`, "draw");
  }
  setTurn(state, nextSeat(state, seat));
}

export const uno: KitModule<UnoState> = {
  id: "uno",

  create(seats, options, ctx) {
    const state: UnoState = {
      players: seats.map((seat) => ({ ...seat, hand: [], score: 0 })),
      target: Number(options.target) || 500,
      round: 1,
      dealer: Math.floor(ctx.rng() * seats.length),
      turn: 0,
      direction: 1,
      stage: "play",
      deck: [],
      discard: [],
      color: "red",
      called: false,
    };
    deal(state, ctx);
    return state;
  },

  actors(state) {
    return state.stage === "play" || state.stage === "color" || state.stage === "respond" ? [state.players[state.turn].id] : [];
  },

  act(state, playerId, action, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (seat !== state.turn || !uno.actors(state).includes(playerId)) return "It is not your turn.";
    const player = state.players[seat];

    if (state.stage === "color") {
      if (action.action !== "color" || !UNO_COLORS.includes(action.value as UnoColor)) return "Choose the starting color.";
      state.color = action.value as UnoColor;
      state.stage = "play";
      ctx.say(`${player.name} chose ${COLOR_WORD[state.color].toLowerCase()}.`);
      return;
    }

    if (state.stage === "respond") {
      if (action.action === "accept") return respond(state, seat, false, ctx);
      if (action.action === "challenge") return respond(state, seat, true, ctx);
      return "Draw 4 or challenge the Wild Draw Four.";
    }

    if (action.action === "catch") {
      const target = state.exposed;
      if (target === undefined || state.players[target].hand.length !== 1) return "Nobody can be caught right now.";
      state.exposed = undefined;
      drawCards(state, target, 2, ctx);
      ctx.say(`${player.name} caught ${state.players[target].name} without saying UNO. ${state.players[target].name} draws 2.`, "alert");
      return;
    }
    if (action.action === "uno") {
      if (player.hand.length !== 2 || state.called) return "Say UNO when you are about to play your second-last card.";
      state.called = true;
      return;
    }

    if (action.action === "play") return play(state, seat, action.cards?.[0], action.value, ctx);
    if (action.action === "draw") {
      if (state.drawn) return "You already drew this turn.";
      state.exposed = undefined;
      const [card] = drawCards(state, seat, 1, ctx);
      ctx.say(`${player.name} drew a card.`, "draw");
      if (card && playable(state, card)) state.drawn = card.id;
      else setTurn(state, nextSeat(state, seat));
      return;
    }
    if (action.action === "pass") {
      if (!state.drawn) return "Play a card or draw one first.";
      ctx.say(`${player.name} kept the card.`);
      setTurn(state, nextSeat(state, seat));
      return;
    }
    return "That is not possible right now.";
  },

  auto(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const hand = state.players[seat].hand;
    const counts = UNO_COLORS.map((color) => hand.filter((card) => card.color === color).length);
    const favorite = UNO_COLORS[counts.indexOf(Math.max(...counts))];
    const playFirst = (): boolean => {
      const card = hand.find((held) => (!state.drawn || held.id === state.drawn) && playable(state, held));
      if (!card) return false;
      if (hand.length === 2) state.called = true;
      play(state, seat, card.id, favorite, ctx);
      return true;
    };

    if (state.stage === "color") {
      uno.act(state, playerId, { action: "color", value: favorite }, ctx);
    } else if (state.stage === "respond") {
      respond(state, seat, false, ctx);
    } else if (!playFirst()) {
      if (!state.drawn) uno.act(state, playerId, { action: "draw" }, ctx);
      if (state.turn === seat && state.drawn && state.stage === "play" && !playFirst()) uno.act(state, playerId, { action: "pass" }, ctx);
    }
  },

  leave(state, playerId, ctx) {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const player = state.players[seat];
    if (!player || player.left) return;
    player.left = true;
    state.deck.unshift(...player.hand);
    player.hand = [];
    if (state.exposed === seat) state.exposed = undefined;
    if (state.stage === "done") return;
    if (inGame(state).length === 1) return finishAlone(state, ctx);
    if (state.wild4?.seat === seat) state.wild4.guilty = false;
    if (state.turn === seat && state.stage !== "roundEnd") {
      if (state.stage === "respond") {
        state.wild4 = undefined;
        state.stage = "play";
      }
      setTurn(state, nextSeat(state, seat));
    }
    if (state.dealer === seat) state.dealer = nextSeat(state, seat, 1, -1);
  },

  status(state) {
    if (state.stage === "done") return { phase: "finished", winnerIds: state.winnerIds ?? [] };
    if (state.stage === "roundEnd") return { phase: "roundEnd", delayMs: 20_000 };
    return { phase: "playing" };
  },

  nextRound(state, ctx) {
    if (state.stage !== "roundEnd") return;
    state.round += 1;
    state.dealer = nextSeat(state, state.dealer, 1, 1);
    deal(state, ctx);
  },

  view(state, playerId): KitViewBody {
    const seat = state.players.findIndex((player) => player.id === playerId);
    const me = state.players[seat];
    const live = state.stage === "play" || state.stage === "color" || state.stage === "respond";
    const actor = live ? state.players[state.turn] : undefined;
    const myTurn = actor?.id === playerId;
    const controls: KitViewBody["controls"] = [];
    let hint: string | undefined;
    let canPlay: string[] = [];

    if (myTurn && state.stage === "color") {
      hint = "A Wild was turned up. Choose the color to start with.";
      controls.push({ kind: "choice", action: "color", label: "Starting color", options: UNO_COLORS.map((color) => ({ value: color, label: COLOR_WORD[color] })) });
    } else if (myTurn && state.stage === "respond") {
      const offender = state.players[state.wild4!.seat];
      hint = `${offender.name} played a Wild Draw Four. Draw 4, or challenge: if ${offender.name} had a ${COLOR_WORD[state.wild4!.color].toLowerCase()} card they draw 4 instead; if not, you draw 6.`;
      controls.push({ kind: "button", action: "accept", label: "Draw 4", tone: "primary" });
      controls.push({ kind: "button", action: "challenge", label: "Challenge", tone: "danger" });
    } else if (myTurn) {
      canPlay = state.drawn ? (me.hand.some((card) => card.id === state.drawn && playable(state, card)) ? [state.drawn] : []) : me.hand.filter((card) => playable(state, card)).map((card) => card.id);
      hint = state.drawn ? "Play the card you drew, or keep it." : canPlay.length ? `Match ${COLOR_WORD[state.color].toLowerCase()}, the number or symbol, or play a Wild. You may also draw instead.` : "Nothing matches. Draw a card.";
      if (state.exposed !== undefined && state.players[state.exposed].hand.length === 1) {
        controls.push({ kind: "button", action: "catch", label: `Catch ${state.players[state.exposed].name}: no UNO!`, tone: "danger" });
      }
      if (me.hand.length === 2 && !state.called) controls.push({ kind: "button", action: "uno", label: "Say UNO!", tone: "primary" });
      if (me.hand.length === 2 && state.called) hint = "UNO said. Now play your card.";
      controls.push(state.drawn ? { kind: "button", action: "pass", label: "Keep it", tone: "plain" } : { kind: "button", action: "draw", label: "Draw a card", tone: "plain" });
    }

    const order: UnoKind[] = ["number", "skip", "reverse", "draw2", "wild", "wild4"];
    const colorOrder = [...UNO_COLORS, "wild"];
    const hand = me && !me.left
      ? [...me.hand].sort((a, b) => colorOrder.indexOf(a.color) - colorOrder.indexOf(b.color) || order.indexOf(a.kind) - order.indexOf(b.kind) || (a.value ?? 0) - (b.value ?? 0))
      : [];
    const showTop = state.discard.length > 0;

    return {
      headline: actor ? turnLine(actor, playerId) : state.summary?.title ?? "",
      hint,
      seats: state.players.map((player) => ({
        id: player.id,
        name: player.name,
        count: player.left ? undefined : player.hand.length,
        acting: actor?.id === player.id,
        score: `${player.score} pts`,
        out: player.left,
        tags: player.left ? ["Left"] : player.hand.length === 1 && live ? ["UNO"] : undefined,
      })),
      zones: [
        { id: "deck", label: "Draw pile", cards: [], count: state.deck.length },
        ...(showTop ? [{ id: "discard", label: `Color: ${COLOR_WORD[state.color]}`, cards: [top(state)] }] : []),
      ],
      info: [
        `Round ${state.round}`,
        `Play to ${state.target}`,
        ...(inGame(state).length > 2 ? [state.direction === 1 ? "↻ Clockwise" : "↺ Reversed"] : []),
      ],
      hand,
      playable: canPlay,
      wild: canPlay.length ? { cards: canPlay.filter((id) => me.hand.find((card) => card.id === id)?.color === "wild"), colors: UNO_COLORS } : undefined,
      controls,
      summary: state.stage === "roundEnd" || state.stage === "done" ? state.summary : undefined,
      standings: [...state.players].filter((player) => !player.left).sort((a, b) => b.score - a.score).map((player) => ({ id: player.id, name: player.name, value: `${player.score} pts` })),
    };
  },
};
