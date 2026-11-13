import { describe, expect, it } from "vitest";
import {
  applyPokerAction,
  createPokerGame,
  startNextPokerHand,
  viewForPoker,
} from "./game";
import type { PokerState } from "./types";

function makeRng(seed: number): () => number {
  let value = seed >>> 0;

  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

const headsUpPlayers = [
  { id: "p1", name: "Alex" },
  { id: "p2", name: "Sam" },
];

const threePlayers = [
  { id: "p1", name: "Alex" },
  { id: "p2", name: "Sam" },
  { id: "p3", name: "Riley" },
];

describe("Poker game", () => {
  it("starts the first heads-up hand with the button posting the small blind", () => {
    const state = createPokerGame(
      { players: headsUpPlayers, buttonIndex: 0 },
      makeRng(1),
    );

    expect(state.buttonIndex).toBe(0);
    expect(state.players[0].betThisStreet).toBe(10);
    expect(state.players[1].betThisStreet).toBe(20);
    expect(state.pot).toBe(30);
    expect(state.currentPlayerIndex).toBe(0);
    expect(state.pendingPlayerIds[0]).toBe("p1");
    expect(state.handsCompleted).toBe(0);
  });

  it("deals distinct private cards from the hand's shuffled deck", () => {
    const state = createPokerGame({ players: headsUpPlayers }, makeRng(2));
    const holeCards = state.players.flatMap((player) => player.holeCards);

    expect(holeCards).toHaveLength(4);
    expect(new Set(holeCards.map((card) => card.id)).size).toBe(4);
    expect(state.deck).toHaveLength(48);
  });

  it("does not expose another player's hole cards or the remaining deck", () => {
    const state = createPokerGame({ players: headsUpPlayers }, makeRng(3));
    const view = viewForPoker(state, "p1");

    expect(view.you.holeCards).toHaveLength(2);
    expect(view.others[0].cardCount).toBe(2);
    expect(view.others[0]).not.toHaveProperty("holeCards");
    expect(view).not.toHaveProperty("deck");
  });

  it("rejects an action from a player who is not currently acting", () => {
    const state = createPokerGame(
      { players: headsUpPlayers, buttonIndex: 0 },
      makeRng(4),
    );

    const result = applyPokerAction(state, "p2", { type: "call" });

    expect(result).toEqual({ error: "It is not this player's turn." });
  });

  it("rejects checking when the button owes the big blind", () => {
    const state = createPokerGame(
      { players: headsUpPlayers, buttonIndex: 0 },
      makeRng(5),
    );

    const result = applyPokerAction(state, "p1", { type: "check" });

    expect(result).toEqual({
      error: "You cannot check while facing a bet.",
    });
  });

  it("uses standard three-player button, small-blind, and big-blind positions", () => {
    const state = createPokerGame(
      { players: threePlayers, buttonIndex: 0 },
      makeRng(6),
    );

    expect(state.buttonIndex).toBe(0);
    expect(state.players[0].betThisStreet).toBe(0);
    expect(state.players[1].betThisStreet).toBe(10);
    expect(state.players[2].betThisStreet).toBe(20);
    expect(state.currentPlayerIndex).toBe(0);
    expect(state.pendingPlayerIds[0]).toBe("p1");
  });

  it("advances to the flop after the button calls and the big blind checks heads-up", () => {
    const state = createPokerGame(
      { players: headsUpPlayers, buttonIndex: 0 },
      makeRng(7),
    );

    const callResult = applyPokerAction(state, "p1", { type: "call" });

    expect("error" in callResult).toBe(false);
    if ("error" in callResult) return;

    const checkResult = applyPokerAction(
      callResult.state,
      "p2",
      { type: "check" },
    );

    expect("error" in checkResult).toBe(false);
    if ("error" in checkResult) return;

    expect(checkResult.state.street).toBe("flop");
    expect(checkResult.state.board).toHaveLength(3);
    expect(checkResult.state.currentPlayerIndex).toBe(1);
    expect(checkResult.state.deck).toHaveLength(44);
  });

  it("starts three-player post-flop action at the first active seat left of the button", () => {
    const state = createPokerGame(
      { players: threePlayers, buttonIndex: 0 },
      makeRng(8),
    );

    const p1Call = applyPokerAction(state, "p1", { type: "call" });
    expect("error" in p1Call).toBe(false);
    if ("error" in p1Call) return;

    const p2Call = applyPokerAction(p1Call.state, "p2", { type: "call" });
    expect("error" in p2Call).toBe(false);
    if ("error" in p2Call) return;

    const p3Check = applyPokerAction(p2Call.state, "p3", { type: "check" });
    expect("error" in p3Check).toBe(false);
    if ("error" in p3Check) return;

    expect(p3Check.state.street).toBe("flop");
    expect(p3Check.state.currentPlayerIndex).toBe(1);
    expect(p3Check.state.players[p3Check.state.currentPlayerIndex].id).toBe(
      "p2",
    );
  });

  it("handles players whose stacks are shorter than their blind obligations", () => {
    const state = createPokerGame(
      {
        players: [
          { id: "p1", name: "Alex", chips: 100 },
          { id: "p2", name: "Sam", chips: 5 },
          { id: "p3", name: "Riley", chips: 15 },
        ],
        buttonIndex: 0,
      },
      makeRng(9),
    );

    expect(state.players[1].status).toBe("allIn");
    expect(state.players[1].betThisStreet).toBe(5);
    expect(state.players[2].status).toBe("allIn");
    expect(state.players[2].betThisStreet).toBe(15);
    expect(state.players[0].status).toBe("active");
    expect(state.players[0].betThisStreet).toBe(0);
    expect(state.pot).toBe(20);
    expect(state.currentBet).toBe(15);
    expect(state.players[state.currentPlayerIndex].id).toBe("p1");
  });

  it("rejects a raise smaller than the minimum raise", () => {
    const state = createPokerGame(
      { players: threePlayers, buttonIndex: 0 },
      makeRng(10),
    );

    const result = applyPokerAction(state, "p1", {
      type: "raise",
      amount: 30,
    });

    expect(result).toEqual({
      error: "Raise is smaller than the minimum raise.",
    });
  });

  it("accepts a minimum full raise and gives action to the next players", () => {
    const state = createPokerGame(
      { players: threePlayers, buttonIndex: 0 },
      makeRng(11),
    );

    const result = applyPokerAction(state, "p1", {
      type: "raise",
      amount: 40,
    });

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(result.state.currentBet).toBe(40);
    expect(result.state.players[result.state.currentPlayerIndex].id).toBe("p2");
    expect(result.state.pendingPlayerIds).toEqual(["p2", "p3"]);
  });

  it("uses the same stored shuffled deck to deal community cards", () => {
    const state = createPokerGame(
      { players: headsUpPlayers, buttonIndex: 0 },
      makeRng(12),
    );
    const originalDeckIds = new Set(state.deck.map((card) => card.id));
    let current = state;

    const sequence: Array<[string, { type: "call" | "check" }]> = [
      ["p1", { type: "call" }],
      ["p2", { type: "check" }],
      ["p2", { type: "check" }],
      ["p1", { type: "check" }],
      ["p2", { type: "check" }],
      ["p1", { type: "check" }],
      ["p2", { type: "check" }],
      ["p1", { type: "check" }],
    ];

    for (const [id, action] of sequence) {
      const result = applyPokerAction(current, id, action);
      expect("error" in result).toBe(false);
      if ("error" in result) return;
      current = result.state;
    }

    expect(current.street).toBe("showdown");
    expect(current.board).toHaveLength(5);
    expect(current.board.every((card) => originalDeckIds.has(card.id))).toBe(
      true,
    );
    expect(new Set(current.board.map((card) => card.id)).size).toBe(5);
  });

  it("runs out the board and resolves the hand when all remaining players are all-in", () => {
    const state = createPokerGame(
      {
        players: [
          { id: "p1", name: "Alex", chips: 100 },
          { id: "p2", name: "Sam", chips: 100 },
        ],
        buttonIndex: 0,
      },
      makeRng(21),
    );

    const allInResult = applyPokerAction(state, "p1", { type: "allIn" });

    expect("error" in allInResult).toBe(false);
    if ("error" in allInResult) return;

    expect(allInResult.state.players[0].status).toBe("allIn");
    expect(allInResult.state.currentPlayerIndex).toBe(1);

    const callResult = applyPokerAction(
      allInResult.state,
      "p2",
      { type: "call" },
    );

    expect("error" in callResult).toBe(false);
    if ("error" in callResult) return;

    expect(callResult.state.players[1].status).toBe("allIn");
    expect(callResult.state.street).toBe("showdown");
    expect(callResult.state.board).toHaveLength(5);
    expect(callResult.state.pot).toBe(0);
    expect(callResult.state.winnerIds.length).toBeGreaterThan(0);
    expect(
      callResult.state.players.reduce((total, player) => total + player.chips, 0),
    ).toBe(200);
  });

  it("awards an odd tied-pot chip clockwise from the button", () => {
    const state = createPokerGame(
      { players: threePlayers, buttonIndex: 0 },
      makeRng(22),
    );

    const configuredState: PokerState = {
      ...state,
      street: "river",
      board: [
        { id: "board-ah", suit: "hearts", rank: "A" },
        { id: "board-kh", suit: "hearts", rank: "K" },
        { id: "board-qh", suit: "hearts", rank: "Q" },
        { id: "board-jh", suit: "hearts", rank: "J" },
        { id: "board-10h", suit: "hearts", rank: "10" },
      ],
      pot: 101,
      currentBet: 0,
      pendingPlayerIds: ["p1"],
      currentPlayerIndex: 0,
      players: state.players.map((player, index) => ({
        ...player,
        status: index === 2 ? "folded" : "active",
        chips: index === 2 ? 99 : 50,
        committedThisHand: index === 2 ? 1 : 50,
        betThisStreet: 0,
      })),
    };

    const result = applyPokerAction(configuredState, "p1", { type: "check" });

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    // Both active players tie using the royal flush on the board.
    // Of the odd chip in the three-contributor, three-chip layer,
    // p2 is first clockwise to the left of the button.
    expect(result.state.players[0].chips).toBe(100);
    expect(result.state.players[1].chips).toBe(101);
    expect(result.state.players[2].chips).toBe(99);
    expect(result.state.winnerIds).toContain("p1");
    expect(result.state.winnerIds).toContain("p2");
    expect(result.state.pot).toBe(0);
    expect(result.state.street).toBe("showdown");
  });

  it("awards the pot when every other player folds", () => {
    const state = createPokerGame(
      { players: headsUpPlayers, buttonIndex: 0 },
      makeRng(13),
    );

    const result = applyPokerAction(state, "p1", { type: "fold" });

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(result.state.street).toBe("showdown");
    expect(result.state.winnerIds).toEqual(["p2"]);
    expect(result.state.pot).toBe(0);
    expect(result.state.players[1].chips).toBe(1010);
  });

  it("starts the next hand by moving the button and keeping the blind level", () => {
    const state = createPokerGame(
      { players: headsUpPlayers, buttonIndex: 0 },
      makeRng(14),
    );
    const folded = applyPokerAction(state, "p1", { type: "fold" });

    expect("error" in folded).toBe(false);
    if ("error" in folded) return;

    const next = startNextPokerHand(folded.state, makeRng(15));

    expect(next.handsCompleted).toBe(1);
    expect(next.buttonIndex).toBe(1);
    expect(next.smallBlind).toBe(10);
    expect(next.bigBlind).toBe(20);
    expect(next.players[1].betThisStreet).toBe(10);
    expect(next.players[0].betThisStreet).toBe(20);
  });

  it("doubles blinds after ten completed hands", () => {
    const state = createPokerGame(
      {
        players: headsUpPlayers,
        buttonIndex: 0,
        completedHands: 9,
      },
      makeRng(16),
    );
    const folded = applyPokerAction(
      state,
      state.players[state.currentPlayerIndex].id,
      { type: "fold" },
    );

    expect("error" in folded).toBe(false);
    if ("error" in folded) return;

    const next = startNextPokerHand(folded.state, makeRng(17));

    expect(next.handsCompleted).toBe(10);
    expect(next.smallBlind).toBe(20);
    expect(next.bigBlind).toBe(40);
  });

  it("awards the main pot and side pot to different eligible winners", () => {
    const state = createPokerGame(
      { players: threePlayers, buttonIndex: 0 },
      makeRng(18),
    );

    const configuredState: PokerState = {
      ...state,
      street: "river",
      board: [
        { id: "board-2c", suit: "clubs", rank: "2" },
        { id: "board-2d", suit: "diamonds", rank: "2" },
        { id: "board-5h", suit: "hearts", rank: "5" },
        { id: "board-9s", suit: "spades", rank: "9" },
        { id: "board-jc", suit: "clubs", rank: "J" },
      ],
      pot: 250,
      currentBet: 0,
      pendingPlayerIds: ["p1"],
      currentPlayerIndex: 0,
      players: state.players.map((player, index) => ({
        ...player,
        status: "active",
        chips: index === 1 ? 950 : 900,
        committedThisHand: index === 1 ? 50 : 100,
        betThisStreet: 0,
        holeCards:
          index === 0
            ? [
                { id: "p1-kc", suit: "clubs", rank: "K" },
                { id: "p1-qc", suit: "clubs", rank: "Q" },
              ]
            : index === 1
              ? [
                  { id: "p2-as", suit: "spades", rank: "A" },
                  { id: "p2-ad", suit: "diamonds", rank: "A" },
                ]
              : [
                  { id: "p3-10d", suit: "diamonds", rank: "10" },
                  { id: "p3-8h", suit: "hearts", rank: "8" },
                ],
      })),
    };

    const result = applyPokerAction(configuredState, "p1", {
      type: "check",
    });

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    expect(result.state.players[1].chips).toBe(1100);
    expect(result.state.players[0].chips).toBe(1000);
    expect(result.state.players[2].chips).toBe(900);
    expect(result.state.pot).toBe(0);
    expect(result.state.street).toBe("showdown");
    expect(new Set(result.state.winnerIds)).toEqual(new Set(["p1", "p2"]));
  });

  it("rejects a player view request for an unknown player", () => {
    const state = createPokerGame({ players: headsUpPlayers }, makeRng(19));

    expect(() => viewForPoker(state, "missing")).toThrow(
      "Player is not in this Poker game.",
    );
  });

  it("rejects a Poker table with fewer than two players", () => {
    expect(() =>
      createPokerGame(
        { players: [{ id: "p1", name: "Alex" }] },
        makeRng(20),
      ),
    ).toThrow("A Poker game requires 2 to 8 players.");
  });

  function makeShortRaiseState(secondAllInTotal: number): PokerState {
    const initial = createPokerGame(
      { players: threePlayers, buttonIndex: 0 },
      makeRng(101 + secondAllInTotal),
    );

    return {
      ...initial,
      street: "flop",
      board: [
        { id: "flop-1", suit: "clubs", rank: "2" },
        { id: "flop-2", suit: "diamonds", rank: "5" },
        { id: "flop-3", suit: "hearts", rank: "9" },
      ],
      currentBet: 0,
      lastFullRaiseSize: 20,
      pendingPlayerIds: ["p1", "p2", "p3"],
      currentPlayerIndex: 0,
      actedAtBet: {},
      players: initial.players.map((player, index) => ({
        ...player,
        status: "active",
        chips: index === 1 ? 10 : index === 2 ? secondAllInTotal : 100,
        committedThisHand: 0,
        betThisStreet: 0,
      })),
    };
  }

  it("does not reopen raising when cumulative short all-ins are below a full raise", () => {
    let state = makeShortRaiseState(15);
    const p1Check = applyPokerAction(state, "p1", { type: "check" });
    expect("error" in p1Check).toBe(false);
    if ("error" in p1Check) return;
    state = p1Check.state;

    const p2AllIn = applyPokerAction(state, "p2", { type: "allIn" });
    expect("error" in p2AllIn).toBe(false);
    if ("error" in p2AllIn) return;
    state = p2AllIn.state;

    const p3AllIn = applyPokerAction(state, "p3", { type: "allIn" });
    expect("error" in p3AllIn).toBe(false);
    if ("error" in p3AllIn) return;
    state = p3AllIn.state;

    expect(state.currentPlayerIndex).toBe(0);
    expect(state.currentBet).toBe(15);
    expect(applyPokerAction(state, "p1", { type: "raise", amount: 35 })).toEqual({
      error: "Betting has not reopened for this player.",
    });
    expect(applyPokerAction(state, "p1", { type: "allIn" })).toEqual({
      error: "Betting has not reopened for this player.",
    });
  });

  it("reopens raising after cumulative short all-ins reach a full raise", () => {
    let state = makeShortRaiseState(20);
    const p1Check = applyPokerAction(state, "p1", { type: "check" });
    expect("error" in p1Check).toBe(false);
    if ("error" in p1Check) return;
    state = p1Check.state;

    const p2AllIn = applyPokerAction(state, "p2", { type: "allIn" });
    expect("error" in p2AllIn).toBe(false);
    if ("error" in p2AllIn) return;
    state = p2AllIn.state;

    const p3AllIn = applyPokerAction(state, "p3", { type: "allIn" });
    expect("error" in p3AllIn).toBe(false);
    if ("error" in p3AllIn) return;
    state = p3AllIn.state;

    expect(state.currentPlayerIndex).toBe(0);
    expect(state.currentBet).toBe(20);
    const p1Raise = applyPokerAction(state, "p1", { type: "raise", amount: 40 });
    expect("error" in p1Raise).toBe(false);
    if ("error" in p1Raise) return;
    // The other two players are all-in, so action cannot return to them.
    // The engine correctly runs out the board, resetting street bets before
    // this result is returned. Verify the raise itself and hand commitment.
    expect(p1Raise.events).toContainEqual({
      type: "playerRaised",
      playerId: "p1",
      amount: 40,
      fullRaise: true,
    });
    expect(p1Raise.state.players[0].committedThisHand).toBe(40);
    expect(p1Raise.state.street).toBe("showdown");
  });

  it("reopens raising for earlier actors after a full raise", () => {
    const initial = createPokerGame(
      { players: threePlayers, buttonIndex: 0 },
      makeRng(120),
    );
    const p1Call = applyPokerAction(initial, "p1", { type: "call" });
    expect("error" in p1Call).toBe(false);
    if ("error" in p1Call) return;
    const p2Call = applyPokerAction(p1Call.state, "p2", { type: "call" });
    expect("error" in p2Call).toBe(false);
    if ("error" in p2Call) return;
    const p3Check = applyPokerAction(p2Call.state, "p3", { type: "check" });
    expect("error" in p3Check).toBe(false);
    if ("error" in p3Check) return;

    const p2Check = applyPokerAction(p3Check.state, "p2", { type: "check" });
    expect("error" in p2Check).toBe(false);
    if ("error" in p2Check) return;
    const p3CheckAgain = applyPokerAction(p2Check.state, "p3", { type: "check" });
    expect("error" in p3CheckAgain).toBe(false);
    if ("error" in p3CheckAgain) return;

    const p1Bet = applyPokerAction(p3CheckAgain.state, "p1", { type: "raise", amount: 20 });
    expect("error" in p1Bet).toBe(false);
    if ("error" in p1Bet) return;
    const p2Raise = applyPokerAction(p1Bet.state, "p2", { type: "raise", amount: 40 });
    expect("error" in p2Raise).toBe(false);
    if ("error" in p2Raise) return;
    const p3Call = applyPokerAction(p2Raise.state, "p3", { type: "call" });
    expect("error" in p3Call).toBe(false);
    if ("error" in p3Call) return;

    const p1Reraise = applyPokerAction(p3Call.state, "p1", { type: "raise", amount: 60 });
    expect("error" in p1Reraise).toBe(false);
    if ("error" in p1Reraise) return;
    expect(p1Reraise.state.currentBet).toBe(60);
  });


  it("runs out the board when both heads-up players are all-in posting the blinds", () => {
    const state = createPokerGame(
      {
        players: [
          { id: "p1", name: "Alex", chips: 10 },
          { id: "p2", name: "Sam", chips: 15 },
        ],
        buttonIndex: 0,
      },
      makeRng(201),
    );

    expect(state.players.map((player) => player.status)).toEqual([
      "allIn",
      "allIn",
    ]);
    expect(state.players.map((player) => player.committedThisHand)).toEqual([
      10,
      15,
    ]);
    expect(state.board).toHaveLength(5);
    expect(state.street).toBe("showdown");
    expect(state.pendingPlayerIds).toEqual([]);
    expect(state.winnerIds.length).toBeGreaterThan(0);
    expect(state.pot).toBe(0);
    expect(state.players.reduce((sum, player) => sum + player.chips, 0)).toBe(25);
  });

  it("rejects an initial button on an empty stack when multiple players are funded", () => {
    expect(() =>
      createPokerGame(
        {
          players: [
            { id: "p1", name: "Alex", chips: 0 },
            { id: "p2", name: "Sam", chips: 100 },
            { id: "p3", name: "Riley", chips: 100 },
          ],
          buttonIndex: 0,
        },
        makeRng(202),
      ),
    ).toThrow("Button index must refer to a seated player with chips.");
  });


  it("completes a deterministic bot-driven match", () => {
    const rng = makeRng(303);
    let state = createPokerGame(
      {
        players: [
          { id: "p1", name: "Bot One" },
          { id: "p2", name: "Bot Two" },
        ],
      },
      rng,
    );

    let steps = 0;
    const maxSteps = 5000;

    while (
      !(
        state.street === "showdown" &&
        state.players.filter((player) => player.chips > 0).length <= 1
      ) &&
      steps < maxSteps
    ) {
      if (state.street === "showdown") {
        state = startNextPokerHand(state, rng);
        steps += 1;
        continue;
      }

      const player = state.players[state.currentPlayerIndex];
      const action =
        player.betThisStreet < state.currentBet
          ? { type: "call" as const }
          : { type: "check" as const };
      const result = applyPokerAction(state, player.id, action);

      expect("error" in result).toBe(false);
      if ("error" in result) return;

      state = result.state;
      steps += 1;
    }

    expect(steps).toBeLessThan(maxSteps);
    expect(state.street).toBe("showdown");
    expect(state.players.filter((player) => player.chips > 0)).toHaveLength(1);
    expect(state.players.reduce((sum, player) => sum + player.chips, 0)).toBe(
      2000,
    );
  });
});