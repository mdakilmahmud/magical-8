import { describe, expect, it } from "vitest";
import {
  applyActionModeAction,
  createActionModeGame,
  legalActionsForActionMode,
  playerLeavesActionModeGame,
  skipActionModeTurn,
  timeoutActionForActionMode,
  viewForActionMode,
} from "./game";
import { actionRuleset, buildActionDeck } from "./ruleset";
import type { ActionCard, ActionModeState } from "./types";

function seeded(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

const players = [
  { id: "p1", name: "Ana" },
  { id: "p2", name: "Ben" },
  { id: "p3", name: "Cy" },
];

const card = (id: string, color: ActionCard["color"], kind: ActionCard["kind"], value?: number): ActionCard =>
  ({ id, color, kind, ...(value === undefined ? {} : { value }) });

/** A small hand-built position so each rule can be tested on its own. */
function position(overrides: Partial<ActionModeState> = {}): ActionModeState {
  const base = createActionModeGame(
    { players, startingPlayerId: "p1" },
    seeded(1),
  );
  return {
    ...base,
    discardPile: [card("top", "red", "number", 5)],
    activeColor: "red",
    ...overrides,
  };
}

function withHand(state: ActionModeState, playerId: string, hand: ActionCard[]): ActionModeState {
  return {
    ...state,
    players: state.players.map((player) =>
      player.id === playerId ? { ...player, hand } : player,
    ),
  };
}

function ok(result: ReturnType<typeof applyActionModeAction>) {
  if ("error" in result) throw new Error(result.error);
  return result;
}

describe("Action mode deck", () => {
  it("builds a deck with unique ids and the configured counts", () => {
    const deck = buildActionDeck(actionRuleset);
    expect(new Set(deck.map((entry) => entry.id)).size).toBe(deck.length);
    expect(deck.filter((entry) => entry.color === "wild")).toHaveLength(12);
    expect(deck.filter((entry) => entry.color === "red")).toHaveLength(28);
    expect(deck).toHaveLength(124);
  });
});

describe("Action mode game", () => {
  it("deals seven cards and starts on a number card", () => {
    const state = createActionModeGame({ players }, seeded(7));
    for (const player of state.players) expect(player.hand).toHaveLength(7);
    expect(state.discardPile[0].kind).toBe("number");
    expect(state.drawPile.length).toBe(124 - 21 - 1);
  });

  it("matches by color, number or card type", () => {
    let state = withHand(position(), "p1", [
      card("a", "blue", "number", 5),
      card("b", "blue", "number", 6),
      card("c", "red", "block"),
      card("d", "wild", "wild"),
    ]);
    const ids = legalActionsForActionMode(state, "p1").map((action) =>
      action.type === "playCard" ? action.cardId : action.type,
    );
    expect(ids).toEqual(["a", "c", "d"]);

    state = ok(applyActionModeAction(state, "p1", { type: "playCard", cardId: "a" }, seeded(1))).state;
    expect(state.activeColor).toBe("blue");
    expect(state.players[state.currentPlayerIndex].id).toBe("p2");
  });

  it("requires a color for wild cards and rejects it otherwise", () => {
    const state = withHand(position(), "p1", [
      card("w", "wild", "wild"),
      card("r", "red", "number", 1),
      card("x", "red", "number", 2),
    ]);
    expect(applyActionModeAction(state, "p1", { type: "playCard", cardId: "w" }, seeded(1))).toHaveProperty("error");
    expect(
      applyActionModeAction(state, "p1", { type: "playCard", cardId: "r", declaredColor: "blue" }, seeded(1)),
    ).toHaveProperty("error");
    const next = ok(
      applyActionModeAction(state, "p1", { type: "playCard", cardId: "w", declaredColor: "green" }, seeded(1)),
    ).state;
    expect(next.activeColor).toBe("green");
  });

  it("block skips the next player and flip reverses direction", () => {
    let state = withHand(position(), "p1", [card("b", "red", "block"), card("z", "blue", "number", 1)]);
    state = ok(applyActionModeAction(state, "p1", { type: "playCard", cardId: "b" }, seeded(1))).state;
    expect(state.players[state.currentPlayerIndex].id).toBe("p3");

    state = withHand(position(), "p1", [card("f", "red", "flip"), card("z", "blue", "number", 1)]);
    state = ok(applyActionModeAction(state, "p1", { type: "playCard", cardId: "f" }, seeded(1))).state;
    expect(state.direction).toBe(-1);
    expect(state.players[state.currentPlayerIndex].id).toBe("p3");
  });

  it("flip acts as a block with two players", () => {
    const base = createActionModeGame(
      { players: players.slice(0, 2), startingPlayerId: "p1" },
      seeded(3),
    );
    let state: ActionModeState = {
      ...base,
      discardPile: [card("top", "red", "number", 5)],
      activeColor: "red",
    };
    state = withHand(state, "p1", [card("f", "red", "flip"), card("z", "blue", "number", 1)]);
    state = ok(applyActionModeAction(state, "p1", { type: "playCard", cardId: "f" }, seeded(1))).state;
    expect(state.players[state.currentPlayerIndex].id).toBe("p1");
  });

  it("freeze skips everyone so the same player goes again", () => {
    let state = withHand(position(), "p1", [card("f", "red", "freeze"), card("z", "blue", "number", 1)]);
    state = ok(applyActionModeAction(state, "p1", { type: "playCard", cardId: "f" }, seeded(1))).state;
    expect(state.players[state.currentPlayerIndex].id).toBe("p1");
  });

  it("sweep discards every card of that color and can win the game", () => {
    let state = withHand(position(), "p1", [
      card("s", "red", "sweep"),
      card("r1", "red", "number", 1),
      card("r2", "red", "number", 2),
      card("b1", "blue", "number", 1),
    ]);
    const result = ok(applyActionModeAction(state, "p1", { type: "playCard", cardId: "s" }, seeded(1)));
    expect(result.state.players[0].hand.map((held) => held.id)).toEqual(["b1"]);
    expect(result.state.discardPile.at(-1)?.id).toBe("s");

    state = withHand(position(), "p1", [card("s", "red", "sweep"), card("r1", "red", "number", 1)]);
    expect(
      ok(applyActionModeAction(state, "p1", { type: "playCard", cardId: "s" }, seeded(1))).state.winnerId,
    ).toBe("p1");
  });

  it("makes the next player draw the penalty and lose the turn", () => {
    let state = withHand(position(), "p1", [card("d", "red", "plus2"), card("z", "blue", "number", 1)]);
    state = withHand(state, "p2", [card("q", "green", "number", 9)]);
    state = ok(applyActionModeAction(state, "p1", { type: "playCard", cardId: "d" }, seeded(1))).state;
    expect(state.pendingDraw).toBe(2);
    expect(legalActionsForActionMode(state, "p2")).toEqual([{ type: "drawCard" }]);

    state = ok(applyActionModeAction(state, "p2", { type: "drawCard" }, seeded(1))).state;
    expect(state.players[1].hand).toHaveLength(3);
    expect(state.pendingDraw).toBe(0);
    expect(state.players[state.currentPlayerIndex].id).toBe("p3");
  });

  it("stacks same-value draw cards only, by default", () => {
    let state = withHand(position({ pendingDraw: 2, pendingDrawValue: 2 }), "p1", [
      card("d2", "blue", "plus2"),
      card("d4", "wild", "wildPlus4"),
      card("n", "red", "number", 5),
    ]);
    expect(legalActionsForActionMode(state, "p1")).toEqual([
      { type: "playCard", cardId: "d2" },
      { type: "drawCard" },
    ]);
    expect(applyActionModeAction(state, "p1", { type: "playCard", cardId: "n" }, seeded(1))).toHaveProperty("error");
    state = ok(applyActionModeAction(state, "p1", { type: "playCard", cardId: "d2" }, seeded(1))).state;
    expect(state.pendingDraw).toBe(4);
  });

  it("honours the stacking setting", () => {
    const hand = [card("d2", "blue", "plus2"), card("d4", "wild", "wildPlus4"), card("n", "red", "number", 5)];
    const any = withHand(position({ pendingDraw: 2, pendingDrawValue: 2, stacking: "anyDraw" }), "p1", hand);
    expect(legalActionsForActionMode(any, "p1").filter((action) => action.type === "playCard")).toHaveLength(2);
    const off = withHand(position({ pendingDraw: 2, pendingDrawValue: 2, stacking: "off" }), "p1", hand);
    expect(legalActionsForActionMode(off, "p1")).toEqual([{ type: "drawCard" }]);
  });

  it("draws until a playable card appears, then lets the player play or keep it", () => {
    let state = withHand(position(), "p1", [card("x", "blue", "number", 1)]);
    state = {
      ...state,
      drawPile: [
        card("k3", "red", "number", 9),
        card("k2", "green", "number", 2),
        card("k1", "green", "number", 3),
      ],
    };
    state = ok(applyActionModeAction(state, "p1", { type: "drawCard" }, seeded(1))).state;
    expect(state.players[0].hand.map((held) => held.id)).toEqual(["x", "k1", "k2", "k3"]);
    expect(state.drawnCardId).toBe("k3");
    expect(applyActionModeAction(state, "p1", { type: "playCard", cardId: "x" }, seeded(1))).toHaveProperty("error");
    expect(ok(applyActionModeAction(state, "p1", { type: "endTurn" }, seeded(1))).state.currentPlayerIndex).toBe(1);
  });

  it("refuses to draw while a legal play exists", () => {
    const state = withHand(position(), "p1", [card("x", "red", "number", 1), card("y", "blue", "number", 2)]);
    expect(applyActionModeAction(state, "p1", { type: "drawCard" }, seeded(1))).toHaveProperty("error");
  });

  it("knocks a player out at the card limit and returns their cards", () => {
    const big = Array.from({ length: 23 }, (_, index) => card(`g${index}`, "green", "number", 1));
    let state = withHand(position({ pendingDraw: 4, pendingDrawValue: 4 }), "p1", big);
    const before = state.drawPile.length;
    const result = ok(applyActionModeAction(state, "p1", { type: "drawCard" }, seeded(1)));
    state = result.state;
    expect(state.players[0].status).toBe("eliminated");
    expect(state.players[0].hand).toHaveLength(0);
    expect(state.drawPile.length).toBe(before + 23);
    expect(result.events.some((event) => event.type === "playerKnockedOut")).toBe(true);
    expect(state.players[state.currentPlayerIndex].id).toBe("p2");
  });

  it("the last player standing wins", () => {
    const base = createActionModeGame({ players: players.slice(0, 2), startingPlayerId: "p1" }, seeded(3));
    const big = Array.from({ length: 24 }, (_, index) => card(`g${index}`, "green", "number", 1));
    const state = withHand(
      { ...base, discardPile: [card("top", "red", "number", 5)], activeColor: "red", pendingDraw: 2, pendingDrawValue: 2 },
      "p1",
      big,
    );
    expect(ok(applyActionModeAction(state, "p1", { type: "drawCard" }, seeded(1))).state.winnerId).toBe("p2");
  });

  it("wild spin makes the next player draw until the chosen color", () => {
    let state = withHand(position(), "p1", [card("s", "wild", "wildSpin"), card("z", "blue", "number", 1)]);
    state = withHand(state, "p2", [card("q", "green", "number", 9)]);
    state = {
      ...state,
      drawPile: [card("k3", "yellow", "number", 9), card("k2", "green", "number", 2), card("k1", "red", "number", 3)],
    };
    state = ok(
      applyActionModeAction(state, "p1", { type: "playCard", cardId: "s", declaredColor: "green" }, seeded(1)),
    ).state;
    expect(state.players[1].hand.map((held) => held.id)).toEqual(["q", "k1", "k2"]);
    expect(state.players[state.currentPlayerIndex].id).toBe("p3");
  });

  it("times out by drawing one card and passing, never by playing", () => {
    const state = withHand(position(), "p1", [card("x", "red", "number", 1)]);
    const result = ok(applyActionModeAction(state, "p1", timeoutActionForActionMode(), seeded(1)));
    expect(result.state.players[0].hand).toHaveLength(2);
    expect(result.state.discardPile).toHaveLength(1);
    expect(result.state.players[result.state.currentPlayerIndex].id).toBe("p2");
  });

  it("skips an away player without drawing and keeps the draw stack", () => {
    const state = position({ pendingDraw: 4, pendingDrawValue: 4 });
    const result = skipActionModeTurn(state, "p1");
    if ("error" in result) throw new Error(result.error);
    expect(result.state.players[0].hand).toHaveLength(7);
    expect(result.state.pendingDraw).toBe(4);
    expect(result.state.players[result.state.currentPlayerIndex].id).toBe("p2");
  });

  it("rejects out-of-turn actions and unknown cards", () => {
    const state = position();
    expect(applyActionModeAction(state, "p2", { type: "drawCard" }, seeded(1))).toHaveProperty("error");
    expect(applyActionModeAction(state, "p1", { type: "playCard", cardId: "nope" }, seeded(1))).toHaveProperty("error");
  });

  it("handles a player leaving on their turn", () => {
    const result = playerLeavesActionModeGame(position(), "p1");
    if ("error" in result) throw new Error(result.error);
    expect(result.state.players[0].status).toBe("left");
    expect(result.state.players[result.state.currentPlayerIndex].id).toBe("p2");
  });

  it("never shows another player's hand or the draw pile", () => {
    const view = viewForActionMode(position(), "p2");
    expect(view.you.hand).toHaveLength(7);
    expect(view.others.every((other) => !("hand" in other))).toBe(true);
    expect(view).not.toHaveProperty("drawPile");
    expect(view).not.toHaveProperty("discardPile");
  });
});

describe("Action mode simulation", () => {
  it.each([2, 3, 5, 8])("plays seeded games to the end with %i players", (count) => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const rng = seeded(seed * 97 + count);
      const seats = Array.from({ length: count }, (_, index) => ({ id: `p${index}`, name: `P${index}` }));
      let state = createActionModeGame({ players: seats, stacking: seed % 2 ? "sameValue" : "anyDraw" }, rng);
      let steps = 0;

      while (!state.winnerId) {
        const current = state.players[state.currentPlayerIndex];
        const legal = legalActionsForActionMode(state, current.id);
        expect(legal.length).toBeGreaterThan(0);
        let action = legal[Math.floor(rng() * legal.length)];

        if (action.type === "playCard") {
          const held = current.hand.find((entry) => entry.id === (action as { cardId: string }).cardId)!;
          if (held.color === "wild") action = { ...action, declaredColor: "red" };
        }

        const result = ok(applyActionModeAction(state, current.id, action, rng));
        expect(result.state.gameStateId).toBe(state.gameStateId + 1);
        state = result.state;

        const total =
          state.drawPile.length +
          state.discardPile.length +
          state.players.reduce((sum, player) => sum + player.hand.length, 0);
        expect(total).toBe(124);
        for (const player of state.players) expect(player.hand.length).toBeLessThan(25);

        steps += 1;
        if (steps > 20000) throw new Error("Game did not finish.");
      }
    }
  });
});
