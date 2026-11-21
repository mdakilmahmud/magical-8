import { describe, expect, it } from "vitest";
import type { Rank, Suit } from "../../shared/types";
import { blackjack, handTotal } from "../blackjack/game";
import { bluff } from "../bluff/game";
import { callBridge, callBridgeLegal, callBridgeScore } from "../callbridge/game";
import { rummy, rummyHandSize } from "../rummy/game";
import { bestMelds, handValue, isMeld, isRun, isSet } from "../rummy/melds";
import { spades, spadesLegal } from "../spades/game";
import { compareTeenPatti, teenPatti, teenPattiName } from "../teenpatti/game";
import { cardPoints, power, twentyNine } from "../twentynine/game";
import { makeDeck } from "./cards";
import { testCtx } from "./testing";
import type { KitCard, KitSeat } from "./types";

const SUIT: Record<string, Suit> = { c: "clubs", d: "diamonds", h: "hearts", s: "spades" };

/** "10h" is the ten of hearts, with the id a single deck gives it. */
const card = (name: string): KitCard => ({ id: name, rank: name.slice(0, -1) as Rank, suit: SUIT[name.slice(-1)] });
const cards = (list: string): KitCard[] => list.split(" ").map(card);
const seats = (count: number): KitSeat[] => Array.from({ length: count }, (_, index) => ({ id: `p${index + 1}`, name: `Player${index + 1}` }));

describe("Call Bridge", () => {
  it("scores a call made exactly or with one extra, and fails the rest", () => {
    expect(callBridgeScore(3, 3)).toBe(3);
    expect(callBridgeScore(3, 4)).toBe(3);
    expect(callBridgeScore(3, 5)).toBe(-3);
    expect(callBridgeScore(3, 2)).toBe(-3);
    expect(callBridgeScore(8, 8)).toBe(13);
    expect(callBridgeScore(9, 10)).toBe(13);
    expect(callBridgeScore(8, 7)).toBe(-8);
  });

  it("refuses a call under two and makes a void player trump when they can win", () => {
    const ctx = testCtx();
    const state = callBridge.create(seats(4), { rounds: 3 }, ctx);
    expect(state.players.map((player) => player.hand.length)).toEqual([13, 13, 13, 13]);
    expect(callBridge.act(state, "p2", { action: "call", value: 1 }, ctx)).toBeTypeOf("string");

    state.stage = "play";
    state.trick = [{ seat: 0, card: card("Kh") }];
    state.players[1].hand = cards("3s 2c 9d");
    expect(callBridgeLegal(state, 1).map((entry) => entry.id)).toEqual(["3s"]);

    state.players[1].hand = cards("3s 2h 9d");
    expect(callBridgeLegal(state, 1).map((entry) => entry.id)).toEqual(["2h"]);

    // A spade is already winning and cannot be beaten: anything goes.
    state.trick.push({ seat: 1, card: card("5s") });
    state.players[2].hand = cards("3s 2c 9d");
    expect(callBridgeLegal(state, 2)).toHaveLength(3);
    state.players[2].hand = cards("3s 7s 9d");
    expect(callBridgeLegal(state, 2).map((entry) => entry.id)).toEqual(["7s"]);
  });
});

describe("Spades", () => {
  it("cannot lead spades before they are broken", () => {
    const ctx = testCtx();
    const state = spades.create(seats(4), { target: 500 }, ctx);
    state.stage = "play";
    state.players[0].hand = cards("As 2c");
    expect(spadesLegal(state, 0).map((entry) => entry.id)).toEqual(["2c"]);
    state.players[0].hand = cards("As 2s");
    expect(spadesLegal(state, 0)).toHaveLength(2);
    state.broken = true;
    state.players[0].hand = cards("As 2c");
    expect(spadesLegal(state, 0)).toHaveLength(2);
  });

  it("scores contracts, bags and nil", () => {
    const ctx = testCtx();
    const state = spades.create(seats(4), { target: 500 }, ctx);
    const bids = [4, 3, 0, 3];
    const tricks = [4, 4, 0, 4];
    const last = ["As", "2c", "3c", "4c"];
    state.stage = "play";
    state.turn = 0;
    state.broken = true;
    state.players.forEach((player, index) => {
      player.bid = bids[index];
      player.tricks = tricks[index];
      player.hand = [card(last[index])];
    });

    for (let seat = 0; seat < 4; seat += 1) {
      expect(spades.act(state, `p${seat + 1}`, { action: "play", cards: [last[seat]] }, ctx)).toBeUndefined();
    }

    // Players 1 and 3: 4 bid, 5 won (40 + 1 bag) and a made nil (100).
    expect(state.scores).toEqual([141, 62]);
    expect(state.bags).toEqual([1, 2]);
    expect(spades.status(state).phase).toBe("roundEnd");
  });

  it("takes 100 off for the tenth bag and fails a set contract", () => {
    const ctx = testCtx();
    const state = spades.create(seats(4), { target: 500 }, ctx);
    const bids = [2, 5, 2, 5];
    const tricks = [3, 2, 3, 4];
    const last = ["As", "2c", "3c", "4c"];
    state.stage = "play";
    state.turn = 0;
    state.broken = true;
    state.bags = [8, 0];
    state.players.forEach((player, index) => {
      player.bid = bids[index];
      player.tricks = tricks[index];
      player.hand = [card(last[index])];
    });
    for (let seat = 0; seat < 4; seat += 1) spades.act(state, `p${seat + 1}`, { action: "play", cards: [last[seat]] }, ctx);

    // 4 bid, 7 won: 40 + 3 bags, which makes 11 bags: −100 and one bag kept.
    expect(state.scores).toEqual([-57, -100]);
    expect(state.bags).toEqual([1, 0]);
  });
});

describe("Twenty-Nine", () => {
  it("ranks jack and nine on top and has 28 points in the pack", () => {
    const order: Rank[] = ["J", "9", "A", "10", "K", "Q", "8", "7"];
    for (let index = 1; index < order.length; index += 1) expect(power(order[index - 1])).toBeGreaterThan(power(order[index]));
    const pack = makeDeck(1, order);
    expect(pack).toHaveLength(32);
    expect(pack.reduce((sum, entry) => sum + cardPoints(entry), 0)).toBe(28);
  });

  it("deals four, forces the last player to bid and keeps the trump hidden", () => {
    const ctx = testCtx();
    const state = twentyNine.create(seats(4), { target: 6 }, ctx);
    expect(state.players.map((player) => player.hand.length)).toEqual([4, 4, 4, 4]);
    expect(twentyNine.actors(state)).toEqual(["p2"]);
    expect(twentyNine.act(state, "p2", { action: "bid", value: 15 }, ctx)).toBeTypeOf("string");

    for (const id of ["p2", "p3", "p4"]) expect(twentyNine.act(state, id, { action: "pass" }, ctx)).toBeUndefined();
    expect(twentyNine.act(state, "p1", { action: "pass" }, ctx)).toBeTypeOf("string");
    expect(twentyNine.act(state, "p1", { action: "bid", value: 16 }, ctx)).toBeUndefined();
    expect(state.stage).toBe("trump");

    expect(twentyNine.act(state, "p1", { action: "trump", value: "hearts" }, ctx)).toBeUndefined();
    expect(state.players.map((player) => player.hand.length)).toEqual([8, 8, 8, 8]);
    expect(JSON.stringify(twentyNine.view(state, "p2").info)).not.toMatch(/Hearts/);
    expect(ctx.said.join(" ")).not.toMatch(/Hearts/);
    expect(twentyNine.view(state, "p1").info.join(" ")).toMatch(/Hearts/);
  });

  it("shows the trump when a player cannot follow suit", () => {
    const ctx = testCtx();
    const state = twentyNine.create(seats(4), { target: 6 }, ctx);
    state.stage = "play";
    state.bid = state.goal = 17;
    state.bidder = 0;
    state.trump = "spades";
    state.turn = 0;
    const hands = ["Jh 7c", "9h 8c", "7s Qc", "Ah Kc"];
    state.players.forEach((player, index) => {
      player.hand = cards(hands[index]);
    });

    twentyNine.act(state, "p1", { action: "play", cards: ["Jh"] }, ctx);
    expect(state.trumpShown).toBe(false);
    // Player 3 is next and has no heart, so the bidder must show the trump.
    twentyNine.act(state, "p2", { action: "play", cards: ["9h"] }, ctx);
    expect(state.trumpShown).toBe(true);
    expect(twentyNine.act(state, "p3", { action: "play", cards: ["7s"] }, ctx)).toBeUndefined();
    twentyNine.act(state, "p4", { action: "play", cards: ["Ah"] }, ctx);

    // The seven of trumps beats the jack of the suit led: J 3 + 9 2 + A 1.
    expect(state.points).toEqual([6, 0]);
    expect(twentyNine.actors(state)).toEqual(["p3"]);
  });
});

describe("Rummy", () => {
  it("knows sets and runs, with the ace low", () => {
    expect(isSet(cards("7h 7s 7d"))).toBe(true);
    expect(isSet(cards("7h 7s"))).toBe(false);
    expect(isSet(cards("7h 7s 8d"))).toBe(false);
    expect(isRun(cards("Ah 2h 3h"))).toBe(true);
    expect(isRun(cards("Qh Kh Ah"))).toBe(false);
    expect(isRun(cards("4h 5h 6s"))).toBe(false);
    expect(isRun(cards("9c 10c Jc Qc"))).toBe(true);
    expect(isMeld(cards("9c 10c"))).toBe(false);
    expect(handValue(cards("Ah Kd 7s"))).toBe(18);
  });

  it("finds the melds that leave the least in hand", () => {
    const best = bestMelds(cards("5h 6h 7h 7s 7d Kc 2d"));
    expect(best.melds).toHaveLength(1);
    expect(handValue(best.deadwood)).toBeLessThanOrEqual(24);
    expect(bestMelds(cards("5h 6h 7h 7s 7d 7c")).deadwood).toHaveLength(0);
  });

  it("deals by table size and will not let the taken card be discarded", () => {
    expect([2, 3, 4, 5, 6].map(rummyHandSize)).toEqual([10, 7, 7, 6, 6]);
    const ctx = testCtx();
    const state = rummy.create(seats(2), { target: 100 }, ctx);
    expect(state.players.map((player) => player.hand.length)).toEqual([10, 10]);
    expect(state.discard).toHaveLength(1);
    expect(state.stock).toHaveLength(31);

    const actor = rummy.actors(state)[0];
    const top = state.discard[0].id;
    expect(rummy.act(state, actor, { action: "discard", cards: [top] }, ctx)).toBeTypeOf("string");
    expect(rummy.act(state, actor, { action: "pile" }, ctx)).toBeUndefined();
    expect(rummy.act(state, actor, { action: "discard", cards: [top] }, ctx)).toBeTypeOf("string");
    const other = state.players[state.turn].hand.find((entry) => entry.id !== top)!;
    expect(rummy.act(state, actor, { action: "discard", cards: [other.id] }, ctx)).toBeUndefined();
    expect(rummy.actors(state)[0]).not.toBe(actor);
  });

  it("ends the hand when a player goes out and scores the other hands", () => {
    const ctx = testCtx();
    const state = rummy.create(seats(2), { target: 100 }, ctx);
    const seat = state.turn;
    const actor = state.players[seat].id;
    state.players[seat].hand = cards("5h 6h 7h 2c");
    state.players[1 - seat].hand = cards("Kd Qd 4s");
    state.stage = "meld";
    expect(rummy.act(state, actor, { action: "meld", cards: ["5h", "6h", "2c"] }, ctx)).toBeTypeOf("string");
    expect(rummy.act(state, actor, { action: "meld", cards: ["5h", "6h", "7h"] }, ctx)).toBeUndefined();
    expect(rummy.act(state, actor, { action: "discard", cards: ["2c"] }, ctx)).toBeUndefined();
    expect(state.players[seat].score).toBe(24);
    expect(rummy.status(state).phase).toBe("roundEnd");
  });
});

describe("Teen Patti", () => {
  it("ranks the hands as at the table", () => {
    const ladder = ["Ah Ad As", "2h 2d 2s", "Ah 2h 3h", "Ah Kh Qh", "4h 3h 2h", "Ah 2d 3s", "Ah Kd Qs", "Ah Jh 9h", "Kh Jh 9h", "Ah Ad 2s", "Kh Kd As", "Ah Kd Js", "Ah Kd 9s"];
    for (let index = 1; index < ladder.length; index += 1) {
      expect(compareTeenPatti(cards(ladder[index - 1]), cards(ladder[index])), `${ladder[index - 1]} over ${ladder[index]}`).toBeGreaterThan(0);
    }
    expect(compareTeenPatti(cards("Ah Kd Js"), cards("As Kc Jd"))).toBe(0);
    expect(teenPattiName(cards("7h 7d 7s"))).toBe("Trail");
    expect(teenPattiName(cards("5h 6h 7h"))).toBe("Pure sequence");
    expect(teenPattiName(cards("5h 6d 7h"))).toBe("Sequence");
    expect(teenPattiName(cards("5h 9h Kh"))).toBe("Colour");
  });

  it("takes the boot, hides blind hands and makes seen players pay double", () => {
    const ctx = testCtx();
    const state = teenPatti.create(seats(3), { chips: 1000, boot: 10, rounds: 5 }, ctx);
    expect(state.pot).toBe(30);
    expect(state.players.map((player) => player.chips)).toEqual([990, 990, 990]);
    expect(teenPatti.actors(state)).toEqual(["p2"]);
    expect(teenPatti.view(state, "p2").hand.every((entry) => !("rank" in entry))).toBe(true);

    expect(teenPatti.act(state, "p2", { action: "bet", value: 30 }, ctx)).toBeTypeOf("string");
    expect(teenPatti.act(state, "p2", { action: "bet", value: 20 }, ctx)).toBeUndefined();
    expect(state.stake).toBe(20);

    expect(teenPatti.act(state, "p3", { action: "see" }, ctx)).toBeUndefined();
    expect(teenPatti.view(state, "p3").hand.every((entry) => "rank" in entry)).toBe(true);
    expect(teenPatti.act(state, "p3", { action: "bet", value: 20 }, ctx)).toBeTypeOf("string");
    expect(teenPatti.act(state, "p3", { action: "bet", value: 40 }, ctx)).toBeUndefined();
    expect(state.stake).toBe(20);
    expect(state.pot).toBe(90);
  });

  it("gives the pot to the last player in, and settles a show by the better hand", () => {
    const ctx = testCtx();
    const state = teenPatti.create(seats(3), { chips: 1000, boot: 10, rounds: 5 }, ctx);
    teenPatti.act(state, "p2", { action: "pack" }, ctx);
    // A seen player cannot ask a blind player for a show.
    teenPatti.act(state, "p3", { action: "see" }, ctx);
    expect(teenPatti.act(state, "p3", { action: "show" }, ctx)).toBeTypeOf("string");
    teenPatti.act(state, "p3", { action: "bet", value: 20 }, ctx);

    state.players[0].hand = cards("Ah Ad As");
    state.players[2].hand = cards("2h 5d 9s");
    expect(teenPatti.act(state, "p1", { action: "show" }, ctx)).toBeUndefined();
    expect(state.winnerIds ?? []).toEqual([]);
    expect(teenPatti.status(state).phase).toBe("roundEnd");
    // Boot 30 + 20 from player 3 + 10 for the blind show.
    expect(state.players[0].chips).toBe(1000 - 10 - 10 + 60);

    teenPatti.nextRound(state, ctx);
    const first = teenPatti.actors(state)[0];
    const order = [first, ...state.players.map((player) => player.id).filter((id) => id !== first)];
    teenPatti.act(state, first, { action: "pack" }, ctx);
    const second = teenPatti.actors(state)[0];
    teenPatti.act(state, second, { action: "pack" }, ctx);
    const left = order.find((id) => id !== first && id !== second)!;
    expect(state.players.find((player) => player.id === left)!.paid).toBe(10);
    expect(teenPatti.status(state).phase).toBe("roundEnd");
    expect(state.players.reduce((sum, player) => sum + player.chips, 0)).toBe(3000);
  });
});

describe("Blackjack", () => {
  it("counts aces as 11 or 1", () => {
    expect(handTotal(cards("Ah Kd"))).toEqual({ total: 21, soft: true });
    expect(handTotal(cards("Ah 6d"))).toEqual({ total: 17, soft: true });
    expect(handTotal(cards("Ah 6d 9c"))).toEqual({ total: 16, soft: false });
    expect(handTotal(cards("Ah Ad 9c"))).toEqual({ total: 21, soft: true });
    expect(handTotal(cards("Kh Qd 5c")).total).toBe(25);
  });

  /** A hand with chosen cards: the shoe is dealt from its end. */
  function table(player: string, dealer: string, next: string, bet = 100) {
    const ctx = testCtx();
    const state = blackjack.create(seats(1), { chips: 1000, rounds: 5 }, ctx);
    const [p1, p2] = cards(player);
    const [d1, d2] = cards(dealer);
    state.shoe = [...state.shoe, ...cards(next).reverse(), d2, p2, d1, p1];
    expect(blackjack.act(state, "p1", { action: "bet", value: bet }, ctx)).toBeUndefined();
    return { state, ctx };
  }

  it("pays blackjack 3 to 2", () => {
    const { state } = table("Ah Kd", "9c 7d", "2c");
    expect(state.players[0].chips).toBe(1150);
    expect(blackjack.status(state).phase).toBe("roundEnd");
  });

  it("pushes blackjack against a dealer blackjack and loses other hands to it", () => {
    expect(table("Ah Kd", "As Qd", "2c").state.players[0].chips).toBe(1000);
    expect(table("10h Kd", "As Qd", "2c").state.players[0].chips).toBe(900);
  });

  it("makes the dealer draw to 17 and pays even money", () => {
    const { state, ctx } = table("10h 9d", "6c 10d", "5s 4c");
    expect(blackjack.view(state, "p1").zones[0].cards[1]).toEqual({ id: "hole" });
    expect(blackjack.act(state, "p1", { action: "stand" }, ctx)).toBeUndefined();
    expect(state.dealer.map((entry) => entry.id)).toEqual(["6c", "10d", "5s"]);
    expect(state.players[0].chips).toBe(900);
  });

  it("busts, doubles and splits", () => {
    const bust = table("10h 9d", "6c 10d", "5s");
    blackjack.act(bust.state, "p1", { action: "hit" }, bust.ctx);
    expect(bust.state.players[0].chips).toBe(900);
    expect(bust.state.dealer).toHaveLength(2);

    const double = table("6h 5d", "10c 8d", "10s");
    expect(blackjack.act(double.state, "p1", { action: "double" }, double.ctx)).toBeUndefined();
    expect(double.state.players[0].chips).toBe(1200);

    const split = table("8h 8d", "10c 7d", "3s 2c");
    expect(blackjack.act(split.state, "p1", { action: "split" }, split.ctx)).toBeUndefined();
    expect(split.state.players[0].hands.map((hand) => hand.cards.map((entry) => entry.id))).toEqual([["8h", "2c"], ["8d", "3s"]]);
    expect(blackjack.act(split.state, "p1", { action: "split" }, split.ctx)).toBeTypeOf("string");
    blackjack.act(split.state, "p1", { action: "stand" }, split.ctx);
    blackjack.act(split.state, "p1", { action: "stand" }, split.ctx);
    // 10 and 11 both lose to the dealer's 17.
    expect(split.state.players[0].chips).toBe(800);
  });
});

describe("Bluff", () => {
  function start() {
    const ctx = testCtx();
    const state = bluff.create(seats(3), {}, ctx);
    const leader = state.players[state.turn];
    return { ctx, state, leader };
  }

  it("deals every card and makes the leader play", () => {
    const { ctx, state, leader } = start();
    expect(state.players.reduce((sum, player) => sum + player.hand.length, 0) + state.setAside).toBe(52);
    expect(bluff.act(state, leader.id, { action: "pass" }, ctx)).toBeTypeOf("string");
    expect(bluff.act(state, leader.id, { action: "call" }, ctx)).toBeTypeOf("string");
  });

  it("gives the pile to a liar who is called", () => {
    const { ctx, state, leader } = start();
    const lie = leader.hand.find((entry) => entry.rank !== "K")!;
    const before = leader.hand.length;
    expect(bluff.act(state, leader.id, { action: "lead", cards: [lie.id], value: "K" }, ctx)).toBeUndefined();
    const next = bluff.actors(state)[0];
    expect(next).not.toBe(leader.id);
    // Nobody but the player knows what went down.
    expect(JSON.stringify(bluff.view(state, next))).not.toContain(`"${lie.id}"`);
    expect(bluff.act(state, next, { action: "call" }, ctx)).toBeUndefined();
    expect(leader.hand).toHaveLength(before);
    expect(bluff.actors(state)).toEqual([next]);
  });

  it("gives the pile to a caller who was wrong", () => {
    const { ctx, state, leader } = start();
    const honest = leader.hand[0];
    bluff.act(state, leader.id, { action: "lead", cards: [honest.id], value: honest.rank }, ctx);
    const next = bluff.actors(state)[0];
    const caller = state.players.find((player) => player.id === next)!;
    const before = caller.hand.length;
    bluff.act(state, next, { action: "call" }, ctx);
    expect(caller.hand).toHaveLength(before + 1);
    expect(bluff.actors(state)).toEqual([leader.id]);
  });
});
