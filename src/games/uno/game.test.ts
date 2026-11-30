import { describe, expect, it } from "vitest";
import { testCtx } from "../kit/testing";
import type { KitSeat } from "../kit/types";
import { buildUnoDeck, canPlayUno, uno, unoPoints, type UnoCard } from "./game";

const seats = (count: number): KitSeat[] => Array.from({ length: count }, (_, index) => ({ id: `p${index + 1}`, name: `Player${index + 1}` }));
const num = (color: UnoCard["color"], value: number, id = `${color}${value}`): UnoCard => ({ id, color, kind: "number", value });
const act = (color: UnoCard["color"], kind: UnoCard["kind"], id = `${color}-${kind}`): UnoCard => ({ id, color, kind });

function table(count: number, hands: UnoCard[][], topCard: UnoCard = num("red", 5, "top")) {
  const ctx = testCtx();
  const state = uno.create(seats(count), { target: 500 }, ctx);
  state.players.forEach((player, index) => (player.hand = hands[index] ?? [num("blue", 9, `filler${index}`), num("blue", 8, `filler${index}b`)]));
  state.discard = [topCard];
  state.color = topCard.color === "wild" ? "red" : topCard.color;
  state.deck = Array.from({ length: 30 }, (_, index) => num("green", index % 10, `deck${index}`));
  state.turn = 0;
  state.direction = 1;
  state.stage = "play";
  state.drawn = undefined;
  state.called = false;
  state.exposed = undefined;
  return { ctx, state };
}

describe("Uno deck", () => {
  it("has the 108 cards of the official deck", () => {
    const deck = buildUnoDeck();
    expect(deck).toHaveLength(108);
    expect(new Set(deck.map((card) => card.id)).size).toBe(108);
    for (const color of ["red", "yellow", "green", "blue"]) {
      expect(deck.filter((card) => card.color === color)).toHaveLength(25);
      expect(deck.filter((card) => card.color === color && card.value === 0)).toHaveLength(1);
    }
    expect(deck.filter((card) => card.kind === "wild")).toHaveLength(4);
    expect(deck.filter((card) => card.kind === "wild4")).toHaveLength(4);
  });

  it("scores numbers at face value, actions 20 and wilds 50", () => {
    expect(unoPoints(num("red", 7))).toBe(7);
    expect(unoPoints(act("blue", "draw2"))).toBe(20);
    expect(unoPoints(act("wild", "wild4"))).toBe(50);
  });

  it("matches by color, number or symbol", () => {
    const top = num("red", 5);
    expect(canPlayUno(num("red", 1), top, "red")).toBe(true);
    expect(canPlayUno(num("blue", 5), top, "red")).toBe(true);
    expect(canPlayUno(num("blue", 4), top, "red")).toBe(false);
    expect(canPlayUno(act("wild", "wild"), top, "red")).toBe(true);
    expect(canPlayUno(act("green", "skip"), act("blue", "skip"), "blue")).toBe(true);
  });

  it("deals seven cards each and never starts on a Wild Draw Four", () => {
    for (let seed = 1; seed < 40; seed += 1) {
      const state = uno.create(seats(4), {}, testCtx(seed));
      expect(state.players.every((player) => player.hand.length === 7 || player.hand.length === 9)).toBe(true);
      expect(state.discard[0].kind).not.toBe("wild4");
    }
  });
});

describe("Uno play", () => {
  it("Skip skips the next player", () => {
    const { ctx, state } = table(3, [[act("red", "skip"), num("blue", 1)]]);
    expect(uno.act(state, "p1", { action: "play", cards: ["red-skip"] }, ctx)).toBeUndefined();
    expect(state.turn).toBe(2);
  });

  it("Reverse changes direction, and acts as a Skip with two players", () => {
    const three = table(3, [[act("red", "reverse"), num("blue", 1)]]);
    uno.act(three.state, "p1", { action: "play", cards: ["red-reverse"] }, three.ctx);
    expect(three.state.direction).toBe(-1);
    expect(three.state.turn).toBe(2);

    const two = table(2, [[act("red", "reverse"), num("blue", 1)]]);
    uno.act(two.state, "p1", { action: "play", cards: ["red-reverse"] }, two.ctx);
    expect(two.state.turn).toBe(0);
  });

  it("Draw Two makes the next player draw two and miss their turn", () => {
    const { ctx, state } = table(3, [[act("red", "draw2"), num("blue", 1)]]);
    uno.act(state, "p1", { action: "play", cards: ["red-draw2"] }, ctx);
    expect(state.players[1].hand).toHaveLength(4);
    expect(state.turn).toBe(2);
  });

  it("a Wild needs a color, and the color is then followed", () => {
    const { ctx, state } = table(3, [[act("wild", "wild", "w"), num("blue", 1)]]);
    expect(uno.act(state, "p1", { action: "play", cards: ["w"] }, ctx)).toMatch(/color/);
    expect(uno.act(state, "p1", { action: "play", cards: ["w"], value: "green" }, ctx)).toBeUndefined();
    expect(state.color).toBe("green");
    expect(state.turn).toBe(1);
  });

  it("Wild Draw Four: accepted means draw four and lose the turn", () => {
    const { ctx, state } = table(3, [[act("wild", "wild4", "w4"), num("blue", 1)]]);
    uno.act(state, "p1", { action: "play", cards: ["w4"], value: "blue" }, ctx);
    expect(state.stage).toBe("respond");
    expect(uno.actors(state)).toEqual(["p2"]);
    uno.act(state, "p2", { action: "accept" }, ctx);
    expect(state.players[1].hand).toHaveLength(6);
    expect(state.turn).toBe(2);
  });

  it("Wild Draw Four challenged: a guilty player draws four, an innocent one makes the challenger draw six", () => {
    const guilty = table(3, [[act("wild", "wild4", "w4"), num("red", 1), num("blue", 2)]]);
    uno.act(guilty.state, "p1", { action: "play", cards: ["w4"], value: "blue" }, guilty.ctx);
    uno.act(guilty.state, "p2", { action: "challenge" }, guilty.ctx);
    expect(guilty.state.players[0].hand).toHaveLength(6);
    expect(guilty.state.players[1].hand).toHaveLength(2);
    expect(guilty.state.turn).toBe(1);

    const innocent = table(3, [[act("wild", "wild4", "w4"), num("blue", 1), num("blue", 2)]]);
    uno.act(innocent.state, "p1", { action: "play", cards: ["w4"], value: "green" }, innocent.ctx);
    uno.act(innocent.state, "p2", { action: "challenge" }, innocent.ctx);
    expect(innocent.state.players[1].hand).toHaveLength(8);
    expect(innocent.state.turn).toBe(2);
  });

  it("drawing: a playable drawn card may be played or kept, any other card ends the turn", () => {
    const { ctx, state } = table(3, [[num("blue", 1)]]);
    state.deck.push(num("red", 9, "drawnRed"));
    uno.act(state, "p1", { action: "draw" }, ctx);
    expect(state.drawn).toBe("drawnRed");
    expect(uno.view(state, "p1").playable).toEqual(["drawnRed"]);
    expect(uno.act(state, "p1", { action: "play", cards: ["blue1"] }, ctx)).toMatch(/just drew/);
    uno.act(state, "p1", { action: "pass" }, ctx);
    expect(state.turn).toBe(1);

    state.deck.push(num("yellow", 3, "dud"));
    uno.act(state, "p2", { action: "draw" }, ctx);
    expect(state.turn).toBe(2);
  });

  it("forgetting to say UNO can be caught by the next player for two cards", () => {
    const { ctx, state } = table(3, [[num("red", 1), num("blue", 2)]]);
    uno.act(state, "p1", { action: "play", cards: ["red1"] }, ctx);
    const view = uno.view(state, "p2");
    expect(view.controls.some((control) => control.action === "catch")).toBe(true);
    uno.act(state, "p2", { action: "catch" }, ctx);
    expect(state.players[0].hand).toHaveLength(3);
  });

  it("saying UNO first keeps you safe", () => {
    const { ctx, state } = table(3, [[num("red", 1), num("blue", 2)]]);
    expect(uno.view(state, "p1").controls.some((control) => control.action === "uno")).toBe(true);
    uno.act(state, "p1", { action: "uno" }, ctx);
    uno.act(state, "p1", { action: "play", cards: ["red1"] }, ctx);
    expect(uno.view(state, "p2").controls.some((control) => control.action === "catch")).toBe(false);
  });

  it("going out scores the cards in the other hands", () => {
    const { ctx, state } = table(3, [[num("red", 1)], [num("blue", 7), act("green", "skip")], [act("wild", "wild4")]]);
    uno.act(state, "p1", { action: "play", cards: ["red1"] }, ctx);
    expect(state.stage).toBe("roundEnd");
    expect(state.players[0].score).toBe(77);
    expect(uno.status(state).phase).toBe("roundEnd");
  });

  it("a final Draw Two still makes the next player draw", () => {
    const { ctx, state } = table(2, [[act("red", "draw2")], [num("blue", 3)]]);
    uno.act(state, "p1", { action: "play", cards: ["red-draw2"] }, ctx);
    expect(state.players[1].hand).toHaveLength(3);
    expect(state.players[0].score).toBe(state.players[1].hand.reduce((sum, card) => sum + unoPoints(card), 0));
  });

  it("never shows another player's cards", () => {
    const state = uno.create(seats(4), {}, testCtx(3));
    const view = JSON.stringify(uno.view(state, "p1"));
    for (const player of state.players.slice(1)) for (const card of player.hand) expect(view).not.toContain(`"${card.id}"`);
  });

  it("reaching the target wins the game", () => {
    const { ctx, state } = table(2, [[num("red", 1)], [act("wild", "wild"), act("wild", "wild4")]]);
    state.target = 100;
    state.players[0].score = 10;
    uno.act(state, "p1", { action: "play", cards: ["red1"] }, ctx);
    expect(uno.status(state)).toEqual({ phase: "finished", winnerIds: ["p1"] });
  });
});

