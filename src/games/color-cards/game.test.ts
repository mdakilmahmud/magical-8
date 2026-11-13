import { describe, expect, it } from "vitest";
import {
  applyColorCardsAction,
  createColorCardsGame,
  legalActionsForColorCards,
  playerLeavesColorCardsGame,
  startNextColorCardsRound,
  viewForColorCards,
} from "./game";
import type { ColorCardsState } from "./types";
import type { PlayingCard } from "../../shared/types";

function makeRng(seed: number): () => number {
  let value = seed >>> 0;

  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

const players = [
  { id: "p1", name: "Alex" },
  { id: "p2", name: "Sam" },
];

function makeDrawTestState(seed: number): ColorCardsState {
  const state = createColorCardsGame(
    { players, startingPlayerId: "p1" },
    makeRng(seed),
  );

  state.players[0].hand = [
    { id: "p1-held-card", suit: "clubs", rank: "3" },
  ];
  state.players[1].hand = [
    { id: "p2-held-card", suit: "spades", rank: "9" },
  ];
  state.discardPile = [
    { id: "top-card", suit: "hearts", rank: "2" },
  ];
  state.activeSuit = "hearts";
  state.currentPlayerIndex = 0;
  state.drawPile = [];

  return state;
}

describe("Classic Eights game", () => {
  it("deals seven cards to each player and starts with a non-8 discard", () => {
    const state = createColorCardsGame({ players }, makeRng(1));

    expect(state.players.map((player) => player.hand)).toHaveLength(2);
    expect(state.players.every((player) => player.hand.length === 7)).toBe(true);
    expect(state.discardPile).toHaveLength(1);
    expect(state.discardPile[0].rank).not.toBe("8");
  });

  it("provides each player only their own hand", () => {
    const state = createColorCardsGame({ players }, makeRng(2));
    const view = viewForColorCards(state, "p1");

    expect(view.you.hand).toHaveLength(7);
    expect(view.others).toHaveLength(1);
    expect(view.others[0]).not.toHaveProperty("hand");
  });

  it("rejects an action when it is not that player's turn", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(3),
    );

    const result = applyColorCardsAction(
      state,
      "p2",
      { type: "drawCard" },
      makeRng(4),
    );

    expect(result).toEqual({ error: "It is not this player's turn." });
  });

  it("does not allow drawing when the current player has a legal play", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(5),
    );
    const actions = legalActionsForColorCards(state, "p1");

    if (actions.some((action) => action.type === "playCard")) {
      const result = applyColorCardsAction(
        state,
        "p1",
        { type: "drawCard" },
        makeRng(6),
      );

      expect(result).toEqual({
        error: "You must play a card when you have a legal play.",
      });
    }
  });

  it("rejects actions from a player who is not in the game", () => {
    const state = createColorCardsGame({ players }, makeRng(7));

    expect(() =>
      viewForColorCards(state, "missing-player"),
    ).toThrow("Player is not in this game.");
  });

  it("starts a new round with the previous winner and keeps scores", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(8),
    );

    state.players[0].score = 42;
    state.roundWinnerId = "p2";

    const nextState = startNextColorCardsRound(state, makeRng(9));

    expect(nextState.roundNumber).toBe(2);
    expect(nextState.currentPlayerIndex).toBe(1);
    expect(nextState.players[0].score).toBe(42);
    expect(
      nextState.players.every((player) => player.hand.length === 7),
    ).toBe(true);
    expect(nextState.discardPile).toHaveLength(1);
    expect(nextState.discardPile[0].rank).not.toBe("8");
    expect(nextState.roundWinnerId).toBeUndefined();
    expect(nextState.drawnCardId).toBeUndefined();
  });

  it("does not mutate the previous state when starting a new round", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(81),
    );

    state.roundWinnerId = "p2";
    const originalRoundNumber = state.roundNumber;
    const originalHands = state.players.map((player) => [...player.hand]);

    const nextState = startNextColorCardsRound(state, makeRng(82));

    expect(state.roundNumber).toBe(originalRoundNumber);
    expect(state.players.map((player) => player.hand)).toEqual(originalHands);
    expect(nextState).not.toBe(state);
    expect(nextState.roundNumber).toBe(originalRoundNumber + 1);
  });

  it("does not start another round after the match ends", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(10),
    );

    state.roundWinnerId = "p1";
    state.matchWinnerId = "p1";

    expect(() => startNextColorCardsRound(state, makeRng(11))).toThrow(
      "The match is already over.",
    );
  });

  it("scores opponents' remaining cards when a player wins a round", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(12),
    );

    state.players[0].hand = [
      { id: "p1-final", suit: "hearts", rank: "5" },
    ];
    state.players[1].hand = [
      { id: "p2-ace", suit: "clubs", rank: "A" },
      { id: "p2-eight", suit: "spades", rank: "8" },
    ];
    state.discardPile = [
      { id: "top-card", suit: "hearts", rank: "2" },
    ];
    state.activeSuit = "hearts";
    state.currentPlayerIndex = 0;

    const result = applyColorCardsAction(
      state,
      "p1",
      { type: "playCard", cardId: "p1-final" },
      makeRng(13),
    );

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(result.state.roundWinnerId).toBe("p1");
    expect(result.state.players[0].score).toBe(51);
    expect(result.state.matchWinnerId).toBeUndefined();
  });

  it("does not mutate the prior state when a valid action is applied", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(121),
    );

    state.players[0].hand = [
      { id: "p1-final", suit: "hearts", rank: "5" },
    ];
    state.players[1].hand = [
      { id: "p2-ace", suit: "clubs", rank: "A" },
    ];
    state.discardPile = [
      { id: "top-card", suit: "hearts", rank: "2" },
    ];
    state.activeSuit = "hearts";
    state.currentPlayerIndex = 0;

    const originalHand = [...state.players[0].hand];
    const originalDiscardPile = [...state.discardPile];

    const result = applyColorCardsAction(
      state,
      "p1",
      { type: "playCard", cardId: "p1-final" },
      makeRng(122),
    );

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(state.players[0].hand).toEqual(originalHand);
    expect(state.discardPile).toEqual(originalDiscardPile);
    expect(state.roundWinnerId).toBeUndefined();
    expect(result.state).not.toBe(state);
    expect(result.state.roundWinnerId).toBe("p1");
  });

  it("ends the match when the round winner reaches the target score", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1", targetScore: 200 },
      makeRng(14),
    );

    state.players[0].score = 150;
    state.players[0].hand = [
      { id: "p1-final", suit: "hearts", rank: "5" },
    ];
    state.players[1].hand = [
      { id: "p2-ace", suit: "clubs", rank: "A" },
      { id: "p2-eight", suit: "spades", rank: "8" },
    ];
    state.discardPile = [
      { id: "top-card", suit: "hearts", rank: "2" },
    ];
    state.activeSuit = "hearts";
    state.currentPlayerIndex = 0;

    const result = applyColorCardsAction(
      state,
      "p1",
      { type: "playCard", cardId: "p1-final" },
      makeRng(15),
    );

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(result.state.players[0].score).toBe(201);
    expect(result.state.roundWinnerId).toBe("p1");
    expect(result.state.matchWinnerId).toBe("p1");
  });

  it("rejects additional actions after a round ends", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(16),
    );

    state.roundWinnerId = "p1";
    state.players[0].hand = [
      { id: "p1-card", suit: "hearts", rank: "5" },
    ];
    state.discardPile = [
      { id: "top-card", suit: "hearts", rank: "2" },
    ];
    state.activeSuit = "hearts";

    const result = applyColorCardsAction(
      state,
      "p1",
      { type: "playCard", cardId: "p1-card" },
      makeRng(17),
    );

    expect(result).toEqual({
      error: "The round is over. Start the next round to continue.",
    });
    expect(state.players[0].hand).toHaveLength(1);
  });

  it("moves a departing player's cards to the bottom of the draw pile", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(21),
    );

    const departingHand: PlayingCard[] = [
      { id: "leave-card-1", suit: "clubs", rank: "A" },
      { id: "leave-card-2", suit: "spades", rank: "8" },
    ];

    state.players[1].hand = departingHand;
    const previousDrawPile = [...state.drawPile];

    const result = playerLeavesColorCardsGame(state, "p2");

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(result.state.players[1].status).toBe("left");
    expect(result.state.players[1].hand).toHaveLength(0);
    expect(result.state.drawPile).toEqual([
      ...departingHand,
      ...previousDrawPile,
    ]);
  });

  it("does not mutate the previous state when a player leaves", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(211),
    );

    state.players[1].hand = [
      { id: "leave-card", suit: "clubs", rank: "A" },
    ];
    const originalHand = [...state.players[1].hand];
    const originalDrawPile = [...state.drawPile];

    const result = playerLeavesColorCardsGame(state, "p2");

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(state.players[1].status).toBe("active");
    expect(state.players[1].hand).toEqual(originalHand);
    expect(state.drawPile).toEqual(originalDrawPile);
    expect(result.state).not.toBe(state);
    expect(result.state.players[1].status).toBe("left");
  });

  it("skips a departing player whose turn it is", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(22),
    );
    state.currentPlayerIndex = 0;

    const result = playerLeavesColorCardsGame(state, "p1");

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(result.state.currentPlayerIndex).toBe(1);
    expect(result.state.players[0].status).toBe("left");
  });

  it("awards the round to the last active player when someone leaves", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(23),
    );

    const result = playerLeavesColorCardsGame(state, "p1");

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(result.state.roundWinnerId).toBe("p2");
  });

  it("does not count a departing player's cards toward the last player's score", () => {
    const state = createColorCardsGame(
      { players, startingPlayerId: "p1" },
      makeRng(24),
    );

    state.players[0].hand = [
      { id: "departing-ace", suit: "clubs", rank: "A" },
      { id: "departing-eight", suit: "spades", rank: "8" },
    ];
    state.players[1].score = 12;

    const result = playerLeavesColorCardsGame(state, "p1");

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(result.state.roundWinnerId).toBe("p2");
    expect(result.state.players[1].score).toBe(12);
  });

  it("lets a player draw one playable card, then only play it or end the turn", () => {
    const state = makeDrawTestState(31);
    const drawnCard: PlayingCard = {
      id: "drawn-card",
      suit: "diamonds",
      rank: "2",
    };
    state.drawPile = [drawnCard];

    const drawResult = applyColorCardsAction(
      state,
      "p1",
      { type: "drawCard" },
      makeRng(32),
    );

    expect("error" in drawResult).toBe(false);
    if ("error" in drawResult) return;

    expect(drawResult.state.drawnCardId).toBe("drawn-card");
    expect(drawResult.state.currentPlayerIndex).toBe(0);
    expect(
      legalActionsForColorCards(drawResult.state, "p1"),
    ).toEqual([
      { type: "playCard", cardId: "drawn-card" },
      { type: "endTurn" },
    ]);

    const secondDrawResult = applyColorCardsAction(
      drawResult.state,
      "p1",
      { type: "drawCard" },
      makeRng(33),
    );

    expect(secondDrawResult).toEqual({
      error: "You can draw only once per turn.",
    });

    const heldCardPlayResult = applyColorCardsAction(
      drawResult.state,
      "p1",
      { type: "playCard", cardId: "p1-held-card" },
      makeRng(34),
    );

    expect(heldCardPlayResult).toEqual({
      error: "You may only play the card you just drew.",
    });
  });

  it("allows the player to end the turn after drawing a playable card", () => {
    const state = makeDrawTestState(35);
    state.drawPile = [
      { id: "drawn-card", suit: "diamonds", rank: "2" },
    ];

    const drawResult = applyColorCardsAction(
      state,
      "p1",
      { type: "drawCard" },
      makeRng(36),
    );

    expect("error" in drawResult).toBe(false);
    if ("error" in drawResult) return;

    const endResult = applyColorCardsAction(
      drawResult.state,
      "p1",
      { type: "endTurn" },
      makeRng(37),
    );

    expect("error" in endResult).toBe(false);
    if ("error" in endResult) return;

    expect(endResult.state.currentPlayerIndex).toBe(1);
    expect(endResult.state.drawnCardId).toBeUndefined();
  });

  it("ends the turn immediately when the drawn card is not playable", () => {
    const state = makeDrawTestState(38);
    state.drawPile = [
      { id: "unplayable-card", suit: "diamonds", rank: "7" },
    ];

    const result = applyColorCardsAction(
      state,
      "p1",
      { type: "drawCard" },
      makeRng(39),
    );

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(result.state.players[0].hand).toContainEqual({
      id: "unplayable-card",
      suit: "diamonds",
      rank: "7",
    });
    expect(result.state.currentPlayerIndex).toBe(1);
    expect(result.state.drawnCardId).toBeUndefined();
  });

  it("timeout draws exactly one card and never auto-plays it", () => {
    const state = makeDrawTestState(40);
    state.drawPile = [
      { id: "timeout-card", suit: "hearts", rank: "2" },
      { id: "next-card", suit: "diamonds", rank: "7" },
    ];
    const originalHandCount = state.players[0].hand.length;

    const result = applyColorCardsAction(
      state,
      "p1",
      { type: "timeoutDrawCard" },
      makeRng(41),
    );

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(result.state.players[0].hand).toHaveLength(originalHandCount + 1);
    expect(result.state.players[0].hand.at(-1)?.id).toBe("next-card");
    expect(result.state.currentPlayerIndex).toBe(1);
    expect(result.state.drawnCardId).toBeUndefined();
    expect(result.events.some((event) => event.type === "cardPlayed")).toBe(false);
  });

  it("does not draw a second card if a player times out after drawing", () => {
    const state = makeDrawTestState(42);
    const alreadyDrawn: PlayingCard = {
      id: "already-drawn",
      suit: "diamonds",
      rank: "2",
    };
    const nextCard: PlayingCard = {
      id: "must-remain-in-pile",
      suit: "clubs",
      rank: "K",
    };

    state.players[0].hand.push(alreadyDrawn);
    state.drawnCardId = alreadyDrawn.id;
    state.drawPile = [nextCard];
    const handCountBeforeTimeout = state.players[0].hand.length;

    const result = applyColorCardsAction(
      state,
      "p1",
      { type: "timeoutDrawCard" },
      makeRng(43),
    );

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(result.state.players[0].hand).toHaveLength(handCountBeforeTimeout);
    expect(result.state.drawPile).toEqual([nextCard]);
    expect(result.state.currentPlayerIndex).toBe(1);
    expect(result.state.drawnCardId).toBeUndefined();
  });
});