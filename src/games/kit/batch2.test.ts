import { describe, expect, it } from "vitest";
import type { Rank, Suit } from "../../shared/types";
import { GAMES } from "../catalog";
import { bestDefence, ginRummy, ginScore } from "../ginrummy/game";
import { goFish, goFishHandSize } from "../gofish/game";
import { discardPairs, drawFrom, oldMaid } from "../oldmaid/game";
import { fiveCardDraw, omaha, omahaBest } from "../pokerkit/game";
import { president, presidentPlays, presidentTitles, presidentValue } from "../president/game";
import { war } from "../war/game";
import { KIT_MODULES } from "./registry";
import { KitTableSim, testCtx } from "./testing";
import type { KitCard, KitSeat } from "./types";

const SUIT: Record<string, Suit> = { c: "clubs", d: "diamonds", h: "hearts", s: "spades" };
const card = (name: string): KitCard => ({ id: name, rank: name.slice(0, -1) as Rank, suit: SUIT[name.slice(-1)] });
const cards = (list: string): KitCard[] => list.split(" ").map(card);
const seats = (count: number): KitSeat[] => Array.from({ length: count }, (_, index) => ({ id: `p${index + 1}`, name: `Player${index + 1}` }));
const ids = (list: KitCard[]): string[] => list.map((entry) => entry.id);

describe("every kit game, played by bots", () => {
  for (const info of GAMES) {
    if (info.engine !== "kit" || !KIT_MODULES[info.id]) continue;

    it(`${info.name}: the view never offers a move the server refuses`, () => {
      const table = new KitTableSim(info.id, info.max, 11);
      table.playOut(20_000);
      expect(table.errors).toEqual([]);
    });
  }

  for (const game of ["omaha", "fiveCardDraw", "teenPatti"] as const) {
    it(`${game}: chips are never made or lost`, () => {
      const table = new KitTableSim(game, 5, 21, { chips: 500 });
      table.playOut(20_000, (sim) => {
        if (sim.room.phase === "playing") return;
        const inner = sim.inner<{ players: Array<{ chips: number }> }>();
        expect(inner.players.reduce((sum, player) => sum + player.chips, 0)).toBe(2500);
      });
      expect(table.room.phase).toBe("finished");
    });
  }
});

describe("War", () => {
  function table(first: string, second: string, limit = 0) {
    const ctx = testCtx();
    const state = war.create(seats(2), { rounds: limit }, ctx);
    state.players[0].pile = cards(first);
    state.players[1].pile = cards(second);
    const flip = () => {
      war.act(state, "p1", { action: "flip" }, ctx);
      war.act(state, "p2", { action: "flip" }, ctx);
    };
    return { ctx, state, flip };
  }

  it("splits the pack and waits for both players to turn a card", () => {
    const ctx = testCtx();
    const state = war.create(seats(2), {}, ctx);
    expect(state.players.map((player) => player.pile.length)).toEqual([26, 26]);
    expect(war.act(state, "p1", { action: "flip" }, ctx)).toBeUndefined();
    expect(war.act(state, "p1", { action: "flip" }, ctx)).toBeTypeOf("string");
    expect(war.actors(state)).toEqual(["p2"]);
  });

  it("gives both cards to the higher card, ace high", () => {
    const { state, flip } = table("Ah 2c", "Kd 3c");
    flip();
    expect(state.players.map((player) => player.pile.length)).toEqual([3, 1]);
  });

  it("fights a war with three cards down and one up when the cards are equal", () => {
    const { state, flip } = table("9h 2c 3c 4c Kc 5c", "9d 2d 3d 4d Qd 5d");
    flip();
    // Ten cards were at stake: two nines, six face down, king and queen.
    expect(state.players.map((player) => player.pile.length)).toEqual([11, 1]);
    expect(state.battles).toBe(1);
  });

  it("ends when one player has every card, or on the count at the battle limit", () => {
    const short = table("Ah", "Kd");
    short.flip();
    expect(war.status(short.state)).toEqual({ phase: "finished", winnerIds: ["p1"] });

    const limited = table("Ah 2c 3c", "Kd 4d 5d", 1);
    limited.flip();
    expect(war.status(limited.state)).toEqual({ phase: "finished", winnerIds: ["p1"] });
  });
});

describe("Old Maid", () => {
  it("removes one queen and throws out pairs, keeping the odd card of three", () => {
    const ctx = testCtx();
    const state = oldMaid.create(seats(4), {}, ctx);
    const held = state.players.reduce((sum, player) => sum + player.hand.length, 0);
    const paired = state.players.reduce((sum, player) => sum + player.pairs, 0);
    expect(held + paired * 2).toBe(51);
    for (const player of state.players) expect(new Set(player.hand.map((entry) => entry.rank)).size).toBe(player.hand.length);

    const hand = cards("7h 7d 7c Ks 4d 4s");
    expect(discardPairs(hand)).toHaveLength(2);
    expect(hand.map((entry) => entry.rank).sort()).toEqual(["7", "K"]);
  });

  it("draws an unseen card from the player before, and pairs it", () => {
    const ctx = testCtx();
    const state = oldMaid.create(seats(3), {}, ctx);
    state.players[0].hand = cards("5h Qs");
    state.players[1].hand = cards("9c");
    state.players[2].hand = cards("5d 9d");
    state.turn = 0;
    expect(drawFrom(state)).toBe(2);
    const view = oldMaid.view(state, "p1");
    expect(JSON.stringify(view)).not.toContain('"5d"');
    expect(oldMaid.act(state, "p1", { action: "draw", value: 3 }, ctx)).toBeTypeOf("string");

    const index = state.players[2].hand.findIndex((entry) => entry.id === "5d");
    expect(oldMaid.act(state, "p1", { action: "draw", value: index + 1 }, ctx)).toBeUndefined();
    expect(ids(state.players[0].hand)).toEqual(["Qs"]);
    expect(state.players[0].pairs).toBeGreaterThan(0);
    expect(oldMaid.actors(state)).toEqual(["p2"]);
  });

  it("ends with one player left holding a queen, who loses", () => {
    const table = new KitTableSim("oldMaid", 4, 8);
    table.playOut();
    const inner = table.inner<{ players: Array<{ id: string; hand: KitCard[] }> }>();
    const left = inner.players.filter((player) => player.hand.length > 0);
    expect(left).toHaveLength(1);
    expect(left[0].hand.map((entry) => entry.rank)).toEqual(["Q"]);
    expect(table.room.matchWinnerIds).toHaveLength(3);
    expect(table.room.matchWinnerIds).not.toContain(left[0].id);
  });
});

describe("Go Fish", () => {
  it("deals seven cards to two or three players and five to more", () => {
    expect([2, 3, 4, 6].map(goFishHandSize)).toEqual([7, 7, 5, 5]);
    const state = goFish.create(seats(4), {}, testCtx());
    expect(state.players.reduce((sum, player) => sum + player.hand.length + player.books.length * 4, 0) + state.pool.length).toBe(52);
  });

  function table() {
    const ctx = testCtx();
    const state = goFish.create(seats(3), {}, ctx);
    state.players[0].hand = cards("7h 7d Kc");
    state.players[1].hand = cards("7c 7s 2d");
    state.players[2].hand = cards("Kd 3s");
    state.players.forEach((player) => (player.books = []));
    state.pool = cards("9c 4h");
    state.turn = 0;
    return { ctx, state };
  }

  it("hands over every card of the rank asked for, and the asker goes again", () => {
    const { ctx, state } = table();
    expect(goFish.act(state, "p1", { action: "ask", value: "p2", cards: ["2d"] }, ctx)).toBeTypeOf("string");
    expect(goFish.act(state, "p1", { action: "ask", value: "p1", cards: ["7h"] }, ctx)).toBeTypeOf("string");
    expect(goFish.act(state, "p1", { action: "ask", value: "p2", cards: ["7h"] }, ctx)).toBeUndefined();
    expect(state.players[0].books).toEqual(["7"]);
    expect(ids(state.players[0].hand)).toEqual(["Kc"]);
    expect(ids(state.players[1].hand)).toEqual(["2d"]);
    expect(goFish.actors(state)).toEqual(["p1"]);
  });

  it("sends the asker fishing when the other player has none, and passes the turn", () => {
    const { ctx, state } = table();
    expect(goFish.act(state, "p1", { action: "ask", value: "p3", cards: ["7h"] }, ctx)).toBeUndefined();
    expect(state.players[0].hand).toHaveLength(4);
    expect(state.pool).toHaveLength(1);
    expect(goFish.actors(state)).toEqual(["p2"]);
    // The fished card stays secret.
    expect(JSON.stringify(goFish.view(state, "p2"))).not.toContain('"4h"');
  });

  it("gives another turn for fishing the rank asked for", () => {
    const { ctx, state } = table();
    state.pool = cards("9c Ks");
    goFish.act(state, "p1", { action: "ask", value: "p2", cards: ["Kc"] }, ctx);
    expect(goFish.actors(state)).toEqual(["p1"]);
  });

  it("ends when all thirteen books are made and the most books win", () => {
    const table = new KitTableSim("goFish", 4, 4);
    table.playOut();
    const inner = table.inner<{ players: Array<{ id: string; books: string[] }> }>();
    expect(inner.players.reduce((sum, player) => sum + player.books.length, 0)).toBe(13);
    const best = Math.max(...inner.players.map((player) => player.books.length));
    expect(table.room.matchWinnerIds).toEqual(inner.players.filter((player) => player.books.length === best).map((player) => player.id));
  });
});

describe("President", () => {
  it("ranks the two highest and the three lowest", () => {
    expect(presidentValue("2")).toBeGreaterThan(presidentValue("A"));
    expect(presidentValue("3")).toBeLessThan(presidentValue("4"));
    expect(presidentTitles(3)).toEqual(["President", "Citizen", "Scum"]);
    expect(presidentTitles(5)).toEqual(["President", "Vice-President", "Citizen", "Vice-Scum", "Scum"]);
  });

  it("lets the leader play any equal cards, and followers the same number of higher cards", () => {
    const hand = cards("4h 4d 9c 9s 9d 2h");
    const lead = presidentPlays(hand, []).map((set) => ids(set).sort().join(" "));
    expect(lead).toContain("4d 4h");
    expect(lead).toContain("9c 9d 9s");
    expect(lead).not.toContain("2h 4h");

    const follow = presidentPlays(hand, cards("8h 8s")).map((set) => ids(set).sort().join(" "));
    expect(follow.sort()).toEqual(["9c 9d", "9c 9s", "9d 9s"]);
    // Equal is not enough, and one two cannot beat a pair.
    expect(presidentPlays(hand, cards("9h"))).toEqual([[card("2h")]]);
    expect(presidentPlays(hand, cards("Ah As"))).toEqual([]);
  });

  function table() {
    const ctx = testCtx();
    const state = president.create(seats(4), { rounds: 2 }, ctx);
    state.players[0].hand = cards("5h 6c");
    state.players[1].hand = cards("7h 3c 3d");
    state.players[2].hand = cards("8h 4c 4d");
    state.players[3].hand = cards("9h Kc Kd");
    state.turn = 0;
    return { ctx, state };
  }

  it("deals every card", () => {
    const state = president.create(seats(5), {}, testCtx());
    expect(state.players.map((player) => player.hand.length).sort()).toEqual([10, 10, 10, 11, 11]);
  });

  it("clears the table when everyone else passes, and the last to play leads", () => {
    const { ctx, state } = table();
    expect(president.act(state, "p1", { action: "pass" }, ctx)).toBeTypeOf("string");
    expect(president.act(state, "p1", { action: "play", cards: ["5h", "6c"] }, ctx)).toBeTypeOf("string");
    expect(president.act(state, "p1", { action: "play", cards: ["5h"] }, ctx)).toBeUndefined();
    expect(president.act(state, "p2", { action: "play", cards: ["3c"] }, ctx)).toBeTypeOf("string");
    expect(president.act(state, "p2", { action: "play", cards: ["7h"] }, ctx)).toBeUndefined();
    president.act(state, "p3", { action: "pass" }, ctx);
    president.act(state, "p4", { action: "pass" }, ctx);
    expect(state.pile).toHaveLength(1);
    president.act(state, "p1", { action: "pass" }, ctx);
    expect(state.pile).toEqual([]);
    expect(president.actors(state)).toEqual(["p2"]);
  });

  it("names the first out President, scores 2 and 1, and makes the Scum give up their best cards", () => {
    const { ctx, state } = table();
    for (let guard = 0; guard < 200 && state.stage === "play"; guard += 1) president.auto(state, president.actors(state)[0], ctx);
    expect(state.stage).toBe("roundEnd");
    const [first, second] = state.finished;
    const last = state.finished[3];
    expect(state.players[first].title).toBe("President");
    expect(state.players[last].title).toBe("Scum");
    expect(state.players[first].score).toBe(2);
    expect(state.players[second].score).toBe(1);

    president.nextRound(state, ctx);
    expect(state.stage).toBe("exchange");
    expect(state.dealer).toBe(last);
    const scum = state.players[last];
    const top = state.players[first];
    expect(scum.hand).toHaveLength(11);
    expect(top.hand).toHaveLength(15);
    expect(Math.max(...scum.hand.map((entry) => presidentValue(entry.rank)))).toBeLessThanOrEqual(Math.min(...top.hand.slice(-2).map((entry) => presidentValue(entry.rank))));
    expect(president.actors(state).sort()).toEqual([top.id, state.players[second].id].sort());

    expect(president.act(state, top.id, { action: "give", cards: [top.hand[0].id] }, ctx)).toBeTypeOf("string");
    expect(president.act(state, top.id, { action: "give", cards: ids(top.hand.slice(0, 2)) }, ctx)).toBeUndefined();
    president.auto(state, state.players[second].id, ctx);
    expect(state.stage).toBe("play");
    expect(state.players.map((player) => player.hand.length)).toEqual([13, 13, 13, 13]);
  });
});

describe("Gin Rummy", () => {
  it("scores a knock, an undercut and gin", () => {
    expect(ginScore(6, 30)).toEqual({ winner: "knocker", points: 24, kind: "knock" });
    expect(ginScore(8, 8)).toEqual({ winner: "defender", points: 25, kind: "undercut" });
    expect(ginScore(9, 4)).toEqual({ winner: "defender", points: 30, kind: "undercut" });
    expect(ginScore(0, 17)).toEqual({ winner: "knocker", points: 42, kind: "gin" });
  });

  it("lets the defender lay off on the knocker's sets and runs", () => {
    const knocker = [cards("7h 7d 7c"), cards("3s 4s 5s")];
    const defence = bestDefence(cards("7s 6s 2s Kd Kh Kc 9d"), knocker);
    expect(ids(defence.laidOff).sort()).toEqual(["2s", "6s", "7s"]);
    expect(ids(defence.deadwood)).toEqual(["9d"]);
  });

  function table() {
    const ctx = testCtx();
    const state = ginRummy.create(seats(2), { target: 100 }, ctx);
    return { ctx, state };
  }

  it("deals ten cards each and offers the upcard first to the non-dealer, then the dealer", () => {
    const { ctx, state } = table();
    expect(state.players.map((player) => player.hand.length)).toEqual([10, 10]);
    expect(state.stock).toHaveLength(31);
    expect(ginRummy.actors(state)).toEqual(["p2"]);
    expect(ginRummy.act(state, "p2", { action: "drawStock" }, ctx)).toBeTypeOf("string");
    ginRummy.act(state, "p2", { action: "pass" }, ctx);
    expect(ginRummy.actors(state)).toEqual(["p1"]);
    ginRummy.act(state, "p1", { action: "pass" }, ctx);
    // Both passed: the non-dealer must now draw from the stock.
    expect(ginRummy.actors(state)).toEqual(["p2"]);
    expect(ginRummy.act(state, "p2", { action: "takeDiscard" }, ctx)).toBeTypeOf("string");
    expect(ginRummy.act(state, "p2", { action: "drawStock" }, ctx)).toBeUndefined();
    expect(state.players[1].hand).toHaveLength(11);
  });

  it("does not let the card taken from the pile go straight back", () => {
    const { ctx, state } = table();
    const top = state.discard[0];
    ginRummy.act(state, "p2", { action: "takeDiscard" }, ctx);
    expect(ginRummy.act(state, "p2", { action: "discard", cards: [top.id] }, ctx)).toBeTypeOf("string");
    const other = state.players[1].hand.find((entry) => entry.id !== top.id)!;
    expect(ginRummy.act(state, "p2", { action: "discard", cards: [other.id] }, ctx)).toBeUndefined();
    expect(ginRummy.actors(state)).toEqual(["p1"]);
  });

  it("needs ten or less to knock, then scores the difference after lay-offs", () => {
    const { ctx, state } = table();
    state.stage = "discard";
    state.turn = 0;
    state.players[0].hand = cards("7h 7d 7c 3s 4s 5s Ah 2d 9c Kd Qh");
    state.players[1].hand = cards("7s 6s Jd Jh Jc 8d 8h 4c 2c 5h");
    expect(ginRummy.act(state, "p1", { action: "knock", cards: ["Ah"] }, ctx)).toBeTypeOf("string");
    state.players[0].hand = cards("7h 7d 7c 3s 4s 5s Ah 2d 9c Kd 5d");
    expect(ginRummy.act(state, "p1", { action: "knock", cards: ["Kd"] }, ctx)).toBeTypeOf("string");
    state.players[0].hand = cards("7h 7d 7c 3s 4s 5s Ah 2d 3c Kd 4h");
    expect(ginRummy.act(state, "p1", { action: "knock", cards: ["Kd"] }, ctx)).toBeUndefined();
    // Knocker keeps A 2 3 4 = 10. Defender melds the jacks, lays off 7s 6s, and keeps 8 8 4 2 5 = 27.
    expect(state.players[0].score).toBe(17);
    expect(state.stage).toBe("roundEnd");
  });

  it("allows no lay-off against gin and adds 25", () => {
    const { ctx, state } = table();
    state.stage = "discard";
    state.turn = 0;
    state.players[0].hand = cards("7h 7d 7c 3s 4s 5s 9h 9d 9c 9s Kd");
    state.players[1].hand = cards("7s 6s Jd Jh Jc 8d 8h 4c 2c 5h");
    expect(ginRummy.act(state, "p1", { action: "knock", cards: ["Kd"] }, ctx)).toBeUndefined();
    expect(state.players[0].score).toBe(7 + 6 + 8 + 8 + 4 + 2 + 5 + 25);
  });
});

describe("Omaha and Five-Card Draw", () => {
  it("uses exactly two hole cards and three from the board", () => {
    // Four spades on the board and one in the hand is no flush in Omaha.
    const noFlush = omahaBest(cards("As Kd 7c 2h"), cards("Qs 9s 6s 3s 8d"))!;
    expect(noFlush.category).toBe("highCard");
    expect(omahaBest(cards("As Ks 7c 2h"), cards("Qs 9s 6s 3d 8d"))!.category).toBe("flush");
    // Four aces in the hand count as only a pair.
    expect(omahaBest(cards("As Ah Ad Ac"), cards("Kd 9s 6s 3d 8c"))!.category).toBe("onePair");
  });

  it("posts blinds and holds bets to the size of the pot", () => {
    const ctx = testCtx();
    const state = omaha.create(seats(3), { chips: 1000, blind: 20, rounds: 5 }, ctx);
    expect(state.players.map((player) => player.hand.length)).toEqual([4, 4, 4]);
    expect(state.players.map((player) => player.bet)).toEqual([0, 10, 20]);
    expect(omaha.actors(state)).toEqual(["p1"]);
    expect(omaha.act(state, "p1", { action: "check" }, ctx)).toBeTypeOf("string");
    expect(omaha.act(state, "p1", { action: "raise", value: 30 }, ctx)).toBeTypeOf("string");
    // Call 20, then raise by the 50 then in the pot: 70 in all.
    expect(omaha.act(state, "p1", { action: "raise", value: 80 }, ctx)).toBeTypeOf("string");
    expect(omaha.act(state, "p1", { action: "raise", value: 70 }, ctx)).toBeUndefined();
    expect(omaha.act(state, "p2", { action: "call" }, ctx)).toBeUndefined();
    expect(state.players[1].chips).toBe(930);
    // The big blind still has the option.
    expect(omaha.actors(state)).toEqual(["p3"]);
    omaha.act(state, "p3", { action: "call" }, ctx);
    expect(state.board).toHaveLength(3);
    expect(omaha.actors(state)).toEqual(["p2"]);
  });

  it("pays a short all-in from the main pot only", () => {
    const ctx = testCtx();
    const state = omaha.create(seats(3), { chips: 1000, blind: 20, rounds: 5 }, ctx);
    state.players[0].chips = 30;
    expect(omaha.act(state, "p1", { action: "max" }, ctx)).toBeUndefined();
    omaha.act(state, "p2", { action: "call" }, ctx);
    omaha.act(state, "p3", { action: "call" }, ctx);
    state.players[0].hand = cards("Kh Ks 3c 4d");
    state.players[1].hand = cards("Jh Jd 5c 6d");
    state.players[2].hand = cards("Ac Qd 8s 3h");
    state.board = cards("2c 7d 9h Js Kd");
    state.street = 3;
    expect(omaha.actors(state)).toEqual(["p2"]);
    omaha.act(state, "p2", { action: "raise", value: 50 }, ctx);
    omaha.act(state, "p3", { action: "call" }, ctx);
    expect(state.stage).toBe("roundEnd");
    expect(state.players.map((player) => player.chips)).toEqual([90, 1020, 920]);
    // Hands are shown at the showdown.
    expect(JSON.stringify(omaha.view(state, "p3").seats[0].cards)).toContain('"Kh"');
  });

  it("wins without a showdown when everyone else folds, and shows nothing", () => {
    const ctx = testCtx();
    const state = omaha.create(seats(3), { chips: 1000, blind: 20, rounds: 5 }, ctx);
    omaha.act(state, "p1", { action: "fold" }, ctx);
    omaha.act(state, "p2", { action: "fold" }, ctx);
    expect(state.stage).toBe("roundEnd");
    expect(state.players.map((player) => player.chips)).toEqual([1000, 990, 1010]);
    expect(omaha.view(state, "p1").seats[2].cards?.every((entry) => entry.rank === undefined)).toBe(true);
  });

  it("antes, bets, lets each player change cards once, bets again and shows down", () => {
    const ctx = testCtx();
    const state = fiveCardDraw.create(seats(3), { chips: 1000, blind: 20, rounds: 5 }, ctx);
    expect(state.players.map((player) => [player.hand.length, player.paid, player.chips])).toEqual([[5, 10, 990], [5, 10, 990], [5, 10, 990]]);
    expect(fiveCardDraw.actors(state)).toEqual(["p2"]);
    for (const id of ["p2", "p3", "p1"]) expect(fiveCardDraw.act(state, id, { action: "check" }, ctx)).toBeUndefined();
    expect(state.stage).toBe("draw");

    const before = ids(state.players[1].hand);
    expect(fiveCardDraw.act(state, "p2", { action: "check" }, ctx)).toBeTypeOf("string");
    expect(fiveCardDraw.act(state, "p2", { action: "draw", cards: before.slice(0, 3) }, ctx)).toBeUndefined();
    expect(state.players[1].hand).toHaveLength(5);
    expect(ids(state.players[1].hand).filter((id) => before.slice(0, 3).includes(id))).toEqual([]);
    expect(fiveCardDraw.view(state, "p1").seats[1].line).toBe("Drew 3");
    fiveCardDraw.act(state, "p3", { action: "stand" }, ctx);
    fiveCardDraw.act(state, "p1", { action: "draw", cards: ids(state.players[0].hand) }, ctx);
    expect(state.stage).toBe("bet");
    expect(state.street).toBe(1);

    state.players[0].hand = cards("2c 2d 7h 9s Kd");
    state.players[1].hand = cards("Ac Ad 7s 9h Kc");
    state.players[2].hand = cards("3c 4d 7d 9c Jd");
    for (const id of ["p2", "p3", "p1"]) fiveCardDraw.act(state, id, { action: "check" }, ctx);
    expect(state.stage).toBe("roundEnd");
    expect(state.players.map((player) => player.chips)).toEqual([990, 1020, 990]);
  });
});
