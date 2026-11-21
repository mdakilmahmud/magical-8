import { describe, expect, it } from "vitest";
import { KitTableSim } from "../kit/testing";
import type { KitCard } from "../kit/types";
import type { HeartsState } from "./game";

/** "hearts-5" becomes the five of hearts, with the id the deck gives it. */
const card = (name: string): KitCard => {
  const [suit, rank] = name.split("-");
  return { id: `${rank}${suit[0]}`, suit, rank } as KitCard;
};
const id = (name: string): string => card(name).id;

describe("Hearts", () => {
  it("deals the whole pack and passes left first", () => {
    const table = new KitTableSim("hearts", 4, 4);
    const state = table.inner<HeartsState>();
    expect(state.players.map((player) => player.hand.length)).toEqual([13, 13, 13, 13]);
    expect(state.stage).toBe("pass");
    expect(state.passDirection).toBe("left");
    expect(table.room.turnActors?.length).toBe(4);

    const given = table.view(table.ids[0]).hand.slice(0, 3).map((entry) => entry.id);
    expect(table.send(table.ids[0], { type: "kit", action: "pass", cards: given.slice(0, 2) }).error).toBeDefined();
    table.must(table.send(table.ids[0], { type: "kit", action: "pass", cards: given }));
    for (const other of table.ids.slice(1)) {
      table.must(table.send(other, { type: "kit", action: "pass", cards: table.view(other).hand.slice(0, 3).map((entry) => entry.id) }));
    }

    const after = table.inner<HeartsState>();
    expect(after.stage).toBe("play");
    expect(after.players[1].hand.map((entry) => entry.id)).toEqual(expect.arrayContaining(given));
    // The two of clubs leads.
    const leader = after.players[after.turn];
    expect(leader.hand.some((entry) => entry.id === id("clubs-2"))).toBe(true);
    expect(table.view(leader.id).playable).toEqual([id("clubs-2")]);
  });

  it("removes low cards for three and five players", () => {
    expect(new KitTableSim("hearts", 3, 2).inner<HeartsState>().players.map((player) => player.hand.length)).toEqual([17, 17, 17]);
    expect(new KitTableSim("hearts", 5, 2).inner<HeartsState>().players.map((player) => player.hand.length)).toEqual([10, 10, 10, 10, 10]);
  });

  it("makes players follow suit and keeps hearts off the lead until broken", () => {
    const table = new KitTableSim("hearts", 4, 6);
    const state = table.inner<HeartsState>();
    state.stage = "play";
    state.tricksPlayed = 1;
    state.heartsBroken = false;
    state.turn = 0;
    state.trick = [];
    state.players[0].hand = [card("hearts-5"), card("clubs-9")];
    state.players[1].hand = [card("clubs-3"), card("hearts-K")];
    state.players[2].hand = [card("diamonds-4"), card("spades-Q")];
    state.players[3].hand = [card("clubs-A"), card("hearts-2")];

    expect(table.view(table.ids[0]).playable).toEqual([id("clubs-9")]);
    table.must(table.send(table.ids[0], { type: "kit", action: "play", cards: [id("clubs-9")] }));
    expect(table.view(table.ids[1]).playable).toEqual([id("clubs-3")]);
    expect(table.send(table.ids[1], { type: "kit", action: "play", cards: [id("hearts-K")] }).error).toBeDefined();
    table.must(table.send(table.ids[1], { type: "kit", action: "play", cards: [id("clubs-3")] }));
    // Void in clubs: anything goes, including the queen of spades.
    table.must(table.send(table.ids[2], { type: "kit", action: "play", cards: [id("spades-Q")] }));
    table.must(table.send(table.ids[3], { type: "kit", action: "play", cards: [id("clubs-A")] }));

    const after = table.inner<HeartsState>();
    expect(after.turn).toBe(3);
    // The queen of spades does not break hearts.
    expect(after.heartsBroken).toBe(false);
    expect(after.players[3].taken.map((entry) => entry.id)).toContain(id("spades-Q"));
  });

  it("scores hearts and the queen, and shooting the moon", () => {
    const table = new KitTableSim("hearts", 4, 8);
    const state = table.inner<HeartsState>();
    state.stage = "play";
    state.tricksPlayed = 12;
    state.heartsBroken = true;
    state.turn = 0;
    state.trick = [];
    const hearts = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].map((rank) => card(`hearts-${rank}`));
    state.players.forEach((player) => { player.taken = []; });
    state.players[0].taken = [...hearts, card("spades-Q")];
    state.players[0].hand = [card("hearts-A")];
    state.players[1].hand = [card("clubs-4")];
    state.players[2].hand = [card("clubs-5")];
    state.players[3].hand = [card("clubs-6")];

    for (const [index, name] of ["hearts-A", "clubs-4", "clubs-5", "clubs-6"].entries()) {
      table.must(table.send(table.ids[index], { type: "kit", action: "play", cards: [id(name)] }));
    }

    const after = table.inner<HeartsState>();
    expect(after.players.map((player) => player.score)).toEqual([0, 26, 26, 26]);
    expect(table.room.phase).toBe("roundEnd");
    expect(table.view(table.ids[1]).summary?.lines.join(" ")).toMatch(/moon/i);
  });

  it("ends when someone reaches the limit and the lowest score wins", () => {
    const table = new KitTableSim("hearts", 4, 9, { target: 50 });
    const state = table.inner<HeartsState>();
    expect(state.limit).toBe(50);
    state.stage = "play";
    state.tricksPlayed = 12;
    state.heartsBroken = true;
    state.turn = 0;
    state.trick = [];
    state.players.forEach((player, index) => { player.taken = []; player.score = [49, 10, 30, 5][index]; });
    state.players[0].hand = [card("hearts-A")];
    state.players[1].hand = [card("hearts-4")];
    state.players[2].hand = [card("clubs-5")];
    state.players[3].hand = [card("clubs-6")];

    for (const [index, name] of ["hearts-A", "hearts-4", "clubs-5", "clubs-6"].entries()) {
      table.must(table.send(table.ids[index], { type: "kit", action: "play", cards: [id(name)] }));
    }

    expect(table.room.phase).toBe("finished");
    expect(table.room.matchWinnerIds).toEqual([table.ids[3]]);
  });
});
