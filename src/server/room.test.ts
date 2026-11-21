import { describe, expect, it } from "vitest";
import { parseClientMessage, type ClientMessage, type GameView } from "../shared/protocol";
import type { GameId } from "../shared/types";
import {
  authenticate,
  createRoom,
  EMPTY_ROOM_TTL_MS,
  GAME_DISCONNECT_GRACE_MS,
  handleMessage,
  joinRoom,
  LOBBY_DISCONNECT_GRACE_MS,
  nextAlarm,
  OWNER_TRANSFER_GRACE_MS,
  playerConnected,
  playerDisconnected,
  POKER_NEXT_HAND_MS,
  publicRoom,
  tick,
  viewForPlayer,
  type Outcome,
  type RoomData,
} from "./room";

function seeded(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

/** A room plus fake clients, a fake clock and a seeded random source. */
class Table {
  room: RoomData;
  now = 1_000_000;
  rng: () => number;
  ids: string[] = [];
  private counter = 0;
  private idSource = {
    newId: () => `p${(this.counter += 1)}`,
    newToken: () => `token-${this.counter}-${"x".repeat(20)}`,
  };

  constructor(game: GameId, names: string[], seed = 1, maxPlayers = 8) {
    this.rng = seeded(seed);
    const created = createRoom({ pin: "123456", game, maxPlayers, name: names[0] }, this.idSource, this.now);
    this.room = created.room;
    this.ids.push(created.player.id);

    for (const name of names.slice(1)) {
      const joined = joinRoom(this.room, name, this.idSource, this.now);
      if ("error" in joined) throw new Error(joined.error);
      this.ids.push(joined.player.id);
    }

    for (const id of this.ids) this.connect(id);
  }

  get deps() {
    return { now: this.now, rng: this.rng };
  }

  connect(id: string): Outcome {
    return playerConnected(this.room, id, this.deps);
  }

  disconnect(id: string): Outcome {
    return playerDisconnected(this.room, id, this.deps);
  }

  send(id: string, message: ClientMessage): Outcome {
    return handleMessage(this.room, id, message, this.deps);
  }

  /** Moves the clock and runs the alarm the way the Durable Object would. */
  wait(ms: number): Outcome[] {
    const target = this.now + ms;
    const outcomes: Outcome[] = [];

    for (let guard = 0; guard < 1000; guard += 1) {
      const at = nextAlarm(this.room);
      if (at === undefined || at > target) break;
      this.now = Math.max(this.now, at);
      const outcome = tick(this.room, this.deps);
      outcomes.push(outcome);
      if (outcome.closed) return outcomes;
    }

    this.now = target;
    return outcomes;
  }

  view(id: string): GameView {
    const view = viewForPlayer(this.room, id);
    if (!view) throw new Error("No view.");
    return view;
  }

  /** Simulates hibernation: only what was saved survives. */
  restore(): void {
    this.room = JSON.parse(JSON.stringify(this.room)) as RoomData;
  }

  turnPlayer(): string | undefined {
    return publicRoom(this.room, this.now).turn?.playerId;
  }

  /** The test bot: plays any legal card (most-held suit for wilds), or checks/calls. */
  botMove(id: string): Outcome {
    const view = this.view(id);
    if ("kit" in view) throw new Error("kit games use their own bot");

    if (view.game === "poker") {
      const legal = view.legal!;
      if (legal.canCheck) return this.send(id, { type: "poker", action: "check" });
      return this.send(id, { type: "poker", action: this.rng() < 0.85 ? "call" : "fold" });
    }

    if (view.playableCardIds.length > 0) {
      const cardId = view.playableCardIds[0];

      if (view.game === "colorCards") {
        const held = view.you.hand.find((card) => card.id === cardId)!;
        const counts = new Map<string, number>();
        for (const card of view.you.hand) counts.set(card.suit, (counts.get(card.suit) ?? 0) + 1);
        const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
        return this.send(id, {
          type: "playCard",
          cardId,
          ...(held.rank === "8" ? { declaredSuit: best as "clubs" } : {}),
        });
      }

      const held = view.you.hand.find((card) => card.id === cardId)!;
      return this.send(id, {
        type: "playCard",
        cardId,
        ...(held.color === "wild" ? { declaredColor: "green" as const } : {}),
      });
    }

    if (view.canDraw) return this.send(id, { type: "drawCard" });
    return this.send(id, { type: "endTurn" });
  }
}

/** Fails if anything a player received mentions a card they must not see. */
function assertNoLeak(table: Table): void {
  const match = table.room.match!;

  for (const id of table.ids) {
    if (!table.room.players.some((player) => player.id === id)) continue;
    const text = JSON.stringify(viewForPlayer(table.room, id));
    const forbidden: string[] = [];

    if (match.kind === "poker") {
      const state = match.state;
      forbidden.push(...state.deck.map((card) => card.id));
      for (const player of state.players) {
        if (player.id !== id && !state.revealed?.[player.id]) {
          forbidden.push(...player.holeCards.map((card) => card.id));
        }
      }
    } else if (match.kind !== "kit") {
      const state = match.state;
      forbidden.push(...state.drawPile.map((card) => card.id));
      const roundOver = match.kind === "colorCards" && match.state.roundWinnerId;
      if (!roundOver) {
        for (const player of state.players) {
          if (player.id !== id) forbidden.push(...player.hand.map((card) => card.id));
        }
      }
    }

    for (const cardId of forbidden) {
      if (text.includes(`"${cardId}"`)) throw new Error(`Leak: ${id} can see ${cardId}`);
    }
  }
}

describe("protocol validation", () => {
  it("accepts known messages and rejects everything else", () => {
    expect(parseClientMessage('{"type":"drawCard"}')).toEqual({ type: "drawCard" });
    expect(parseClientMessage('{"type":"poker","action":"raise","amount":40}')).toEqual({
      type: "poker",
      action: "raise",
      amount: 40,
    });

    for (const bad of [
      "not json",
      "[]",
      "null",
      '{"type":"timeoutDrawCard"}',
      '{"type":"playCard"}',
      '{"type":"playCard","cardId":5}',
      '{"type":"playCard","cardId":"x","declaredSuit":"stars"}',
      '{"type":"poker","action":"raise"}',
      '{"type":"poker","action":"raise","amount":1.5}',
      '{"type":"poker","action":"raise","amount":-5}',
      '{"type":"poker","action":"call","amount":5}',
      '{"type":"poker","action":"steal"}',
      '{"type":"updateSettings","settings":{"turnTimerSeconds":1}}',
      '{"type":"updateSettings","settings":{"startingChips":999999999}}',
      '{"type":"updateSettings","settings":{"__proto__x":1}}',
      '{"type":"updateSettings","settings":{},"maxPlayers":9}',
      '{"type":"kick"}',
      `{"type":"playCard","cardId":"${"a".repeat(3000)}"}`,
    ]) {
      expect(parseClientMessage(bad), bad).toBeNull();
    }
  });
});

describe("lobby", () => {
  it("validates joins", () => {
    const table = new Table("colorCards", ["Ana", "Ben"], 1, 3);
    const idSource = { newId: () => "x", newToken: () => "t" };
    expect(joinRoom(table.room, "ana", idSource, 0)).toMatchObject({ status: 409 });
    expect(joinRoom(table.room, "   ", idSource, 0)).toMatchObject({ status: 400 });
    expect(joinRoom(table.room, "x".repeat(21), idSource, 0)).toMatchObject({ status: 400 });
    expect(joinRoom(table.room, "Cy", idSource, 0)).toHaveProperty("player");
    expect(joinRoom(table.room, "Dee", idSource, 0)).toMatchObject({ error: "This room is full." });
  });

  it("checks the room token", () => {
    const table = new Table("colorCards", ["Ana", "Ben"]);
    const ana = table.room.players[0];
    expect(authenticate(table.room, ana.id, ana.token)?.id).toBe(ana.id);
    expect(authenticate(table.room, ana.id, table.room.players[1].token)).toBeNull();
    expect(authenticate(table.room, ana.id, "")).toBeNull();
    expect(authenticate(table.room, "nobody", ana.token)).toBeNull();
  });

  it("never sends tokens to clients", () => {
    const table = new Table("colorCards", ["Ana", "Ben"]);
    expect(JSON.stringify(publicRoom(table.room, table.now))).not.toContain("token");
  });

  it("lets only the owner change settings, kick and start", () => {
    const table = new Table("colorCards", ["Ana", "Ben", "Cy"]);
    const [ana, ben, cy] = table.ids;

    expect(table.send(ben, { type: "startGame" }).error?.code).toBe("notOwner");
    expect(table.send(ben, { type: "kick", playerId: cy }).error?.code).toBe("notOwner");
    expect(table.send(ben, { type: "updateSettings", settings: { targetScore: 100 } }).error?.code).toBe("notOwner");

    expect(table.send(ana, { type: "updateSettings", settings: { targetScore: 100 }, maxPlayers: 2 }).error?.code).toBe("tooSmall");
    table.send(ana, { type: "updateSettings", settings: { targetScore: 100, turnTimerSeconds: 30 } });
    expect(table.room.settings.targetScore).toBe(100);

    const kicked = table.send(ana, { type: "kick", playerId: cy });
    expect(kicked.removed).toEqual([{ playerId: cy, reason: "kicked" }]);
    expect(table.room.players.map((player) => player.id)).toEqual([ana, ben]);

    expect(table.send(ana, { type: "startGame" }).error).toBeUndefined();
    expect(table.room.phase).toBe("playing");
    expect(table.send(ana, { type: "updateSettings", settings: { targetScore: 200 } }).error?.code).toBe("started");
    expect(joinRoom(table.room, "Late", { newId: () => "x", newToken: () => "t" }, 0)).toMatchObject({ status: 409 });
  });

  it("needs two players to start", () => {
    const table = new Table("poker", ["Ana"]);
    expect(table.send(table.ids[0], { type: "startGame" }).error?.code).toBe("notEnoughPlayers");
  });

  it("removes lobby players who stay disconnected and passes the owner role", () => {
    const table = new Table("colorCards", ["Ana", "Ben", "Cy"]);
    const [ana, ben] = table.ids;

    table.disconnect(ana);
    table.wait(OWNER_TRANSFER_GRACE_MS);
    expect(table.room.ownerId).toBe(ben);

    table.wait(LOBBY_DISCONNECT_GRACE_MS);
    expect(table.room.players.map((player) => player.id)).not.toContain(ana);
  });

  it("keeps the owner role through a short reconnect", () => {
    const table = new Table("colorCards", ["Ana", "Ben"]);
    table.disconnect(table.ids[0]);
    table.wait(5_000);
    table.connect(table.ids[0]);
    table.wait(OWNER_TRANSFER_GRACE_MS * 2);
    expect(table.room.ownerId).toBe(table.ids[0]);
  });

  it("closes an empty room after the grace period", () => {
    const table = new Table("colorCards", ["Ana", "Ben"]);
    table.ids.forEach((id) => table.disconnect(id));
    expect(table.wait(EMPTY_ROOM_TTL_MS - 1000).some((outcome) => outcome.closed)).toBe(false);
    expect(table.wait(2000).some((outcome) => outcome.closed)).toBe(true);
  });

  it("closes when the last player leaves", () => {
    const table = new Table("colorCards", ["Ana"]);
    expect(table.send(table.ids[0], { type: "leave" }).closed).toBe(true);
  });
});

describe("Color Cards room", () => {
  it("gives each player only their own hand", () => {
    const table = new Table("colorCards", ["Ana", "Ben", "Cy"]);
    table.send(table.ids[0], { type: "startGame" });
    assertNoLeak(table);

    for (const id of table.ids) {
      const view = table.view(id);
      expect(view.game).toBe("colorCards");
      if (view.game === "colorCards") expect(view.you.hand).toHaveLength(7);
    }
  });

  it("rejects out-of-turn, illegal and stale actions without changing anything", () => {
    const table = new Table("colorCards", ["Ana", "Ben"]);
    table.send(table.ids[0], { type: "startGame" });
    const current = table.turnPlayer()!;
    const other = table.ids.find((id) => id !== current)!;
    const before = JSON.stringify(table.room.match);

    expect(table.send(other, { type: "drawCard" }).error?.code).toBe("illegal");
    expect(table.send(current, { type: "playCard", cardId: "not-a-card" }).error?.code).toBe("illegal");
    expect(table.send(current, { type: "poker", action: "fold" }).error?.code).toBe("wrongGame");
    expect(table.send(current, { type: "drawCard", gameStateId: 999 }).error?.code).toBe("stale");
    expect(JSON.stringify(table.room.match)).toBe(before);
  });

  it("does not send the drawn card to other players in events", () => {
    const table = new Table("colorCards", ["Ana", "Ben"], 3);
    table.send(table.ids[0], { type: "startGame" });

    for (let step = 0; step < 300 && table.room.phase === "playing"; step += 1) {
      const outcome = table.botMove(table.turnPlayer()!);
      for (const event of outcome.events) {
        if (event.type === "cardDrawn") expect(event).not.toHaveProperty("cardId");
      }
    }
  });

  it.each([2, 4, 8])("plays a full bot match with %i players without leaks", (count) => {
    const names = ["Ana", "Ben", "Cy", "Dee", "Eli", "Fay", "Gus", "Hal"].slice(0, count);
    const table = new Table("colorCards", names, count * 11);
    table.send(table.ids[0], { type: "updateSettings", settings: { targetScore: 100 } });
    table.send(table.ids[0], { type: "startGame" });
    let steps = 0;

    while (table.room.phase !== "finished") {
      if (table.room.phase === "roundEnd") {
        expect(table.send(table.ids[0], { type: "nextRound" }).error).toBeUndefined();
        continue;
      }

      const before = table.room.match!.state.gameStateId;
      const outcome = table.botMove(table.turnPlayer()!);
      expect(outcome.error).toBeUndefined();
      expect(table.room.match!.state.gameStateId).toBeGreaterThan(before);
      assertNoLeak(table);
      if (steps % 25 === 0) table.restore();
      steps += 1;
      if (steps > 20000) throw new Error("Match did not finish.");
    }

    expect(table.room.matchWinnerIds).toHaveLength(1);
    expect(table.send(table.ids[1], { type: "playAgain" }).error?.code).toBe("notOwner");
    table.send(table.ids[0], { type: "playAgain" });
    expect(table.room.phase).toBe("lobby");
    expect(viewForPlayer(table.room, table.ids[0])).toBeNull();
  });

  it("times a player out by drawing, then marks them away and skips them", () => {
    const table = new Table("colorCards", ["Ana", "Ben", "Cy"], 5);
    table.send(table.ids[0], { type: "startGame" });
    const sleeper = table.turnPlayer()!;
    const handSize = () => {
      const view = table.view(sleeper);
      return view.game === "colorCards" ? view.you.hand.length : 0;
    };

    table.wait(45_000);
    expect(handSize()).toBe(8);
    expect(table.turnPlayer()).not.toBe(sleeper);

    // Everyone else plays; the sleeper misses a second turn and goes away.
    for (let step = 0; step < 50 && table.room.players.find((p) => p.id === sleeper)!.away === false; step += 1) {
      const current = table.turnPlayer()!;
      if (current === sleeper) table.wait(45_000);
      else table.botMove(current);
    }

    expect(publicRoom(table.room, table.now).players.find((p) => p.id === sleeper)?.presence).toBe("away");
    const awayHand = handSize();

    for (let step = 0; step < 12 && table.room.phase === "playing"; step += 1) {
      expect(table.turnPlayer()).not.toBe(sleeper);
      table.botMove(table.turnPlayer()!);
    }

    if (table.room.phase === "playing") expect(handSize()).toBe(awayHand);

    table.send(sleeper, { type: "imBack" });
    expect(publicRoom(table.room, table.now).players.find((p) => p.id === sleeper)?.presence).toBe("active");
  });

  it("pauses when everyone is away instead of spinning", () => {
    const table = new Table("colorCards", ["Ana", "Ben"], 9);
    table.send(table.ids[0], { type: "startGame" });
    table.wait(45_000 * 6);
    expect(table.room.paused).toBe(true);
    expect(publicRoom(table.room, table.now).turn).toBeUndefined();

    table.send(table.ids[0], { type: "imBack" });
    expect(table.room.paused).toBe(false);
    expect(table.turnPlayer()).toBe(table.ids[0]);
  });

  it("lets a disconnected player rejoin their seat with the same hand", () => {
    const table = new Table("colorCards", ["Ana", "Ben", "Cy"], 4);
    table.send(table.ids[0], { type: "startGame" });
    const ben = table.ids[1];
    const hand = JSON.stringify(table.view(ben));

    table.disconnect(ben);
    expect(publicRoom(table.room, table.now).players[1].presence).toBe("disconnected");
    table.restore();
    table.wait(20_000);
    table.connect(ben);

    expect(publicRoom(table.room, table.now).players[1].presence).toBe("active");
    const after = table.view(ben);
    const beforeView = JSON.parse(hand) as GameView;
    if (after.game === "colorCards" && beforeView.game === "colorCards") {
      expect(after.you.hand.length).toBeGreaterThanOrEqual(beforeView.you.hand.length);
    }
  });

  it("drops a player who stays disconnected and ends a two-player match", () => {
    const table = new Table("colorCards", ["Ana", "Ben"], 4);
    table.send(table.ids[0], { type: "updateSettings", settings: { turnTimerSeconds: 0 } });
    table.send(table.ids[0], { type: "startGame" });
    table.disconnect(table.ids[1]);
    table.wait(GAME_DISCONNECT_GRACE_MS + 1000);

    expect(table.room.players.map((player) => player.id)).toEqual([table.ids[0]]);
    expect(table.room.phase).toBe("finished");
    expect(table.room.matchWinnerIds).toEqual([table.ids[0]]);
  });

  it("passes the owner role when the owner leaves mid-game", () => {
    const table = new Table("colorCards", ["Ana", "Ben", "Cy"], 4);
    table.send(table.ids[0], { type: "startGame" });
    const outcome = table.send(table.ids[0], { type: "leave" });
    expect(outcome.removed).toEqual([{ playerId: table.ids[0], reason: "left" }]);
    expect(table.room.ownerId).toBe(table.ids[1]);
    expect(table.room.phase).toBe("playing");
    expect(table.turnPlayer()).not.toBe(table.ids[0]);
  });
});

describe("Action mode room", () => {
  it.each([2, 5])("plays a full bot game with %i players without leaks", (count) => {
    const names = ["Ana", "Ben", "Cy", "Dee", "Eli"].slice(0, count);
    const table = new Table("colorCards", names, count * 7);
    table.send(table.ids[0], { type: "updateSettings", settings: { colorMode: "action", stacking: "anyDraw" } });
    table.send(table.ids[0], { type: "startGame" });
    expect(table.room.match?.kind).toBe("colorAction");
    let steps = 0;

    while (table.room.phase !== "finished") {
      const outcome = table.botMove(table.turnPlayer()!);
      expect(outcome.error).toBeUndefined();
      assertNoLeak(table);
      steps += 1;
      if (steps > 20000) throw new Error("Game did not finish.");
    }

    expect(table.room.matchWinnerIds).toHaveLength(1);
  });

  it("rejects a suit declaration", () => {
    const table = new Table("colorCards", ["Ana", "Ben"]);
    table.send(table.ids[0], { type: "updateSettings", settings: { colorMode: "action" } });
    table.send(table.ids[0], { type: "startGame" });
    expect(
      table.send(table.turnPlayer()!, { type: "playCard", cardId: "x", declaredSuit: "hearts" }).error?.code,
    ).toBe("illegal");
  });
});

describe("Poker room", () => {
  it("hides hole cards until a showdown and deals the next hand by itself", () => {
    const table = new Table("poker", ["Ana", "Ben", "Cy"], 21);
    table.send(table.ids[0], { type: "startGame" });
    assertNoLeak(table);

    for (let step = 0; step < 200 && table.room.phase === "playing"; step += 1) {
      table.botMove(table.turnPlayer()!);
      assertNoLeak(table);
    }

    expect(table.room.phase).toBe("roundEnd");
    expect(publicRoom(table.room, table.now).nextRoundAt).toBe(table.now + POKER_NEXT_HAND_MS);
    table.wait(POKER_NEXT_HAND_MS);
    expect(table.room.phase).toBe("playing");
    const view = table.view(table.ids[0]);
    if (view.game === "poker") expect(view.handsCompleted).toBe(1);
  });

  it("rejects out-of-turn and oversized bets", () => {
    const table = new Table("poker", ["Ana", "Ben", "Cy"], 2);
    table.send(table.ids[0], { type: "startGame" });
    const current = table.turnPlayer()!;
    const other = table.ids.find((id) => id !== current)!;
    expect(table.send(other, { type: "poker", action: "fold" }).error?.code).toBe("illegal");
    expect(table.send(current, { type: "poker", action: "raise", amount: 1_000_000 }).error?.code).toBe("illegal");
    expect(table.send(current, { type: "poker", action: "raise", amount: 21 }).error?.code).toBe("illegal");
    expect(table.send(current, { type: "drawCard" }).error?.code).toBe("wrongGame");
  });

  it("checks or folds on a timeout, then sits the player out", () => {
    const table = new Table("poker", ["Ana", "Ben", "Cy"], 6);
    table.send(table.ids[0], { type: "startGame" });
    const sleeper = table.turnPlayer()!;

    for (let step = 0; step < 400; step += 1) {
      if (table.room.players.find((player) => player.id === sleeper)?.away) break;
      if (table.room.phase === "roundEnd") table.wait(POKER_NEXT_HAND_MS);
      else if (table.turnPlayer() === sleeper) table.wait(45_000);
      else table.botMove(table.turnPlayer()!);
    }

    expect(table.room.players.find((player) => player.id === sleeper)?.away).toBe(true);

    // While away the seat never holds up the table.
    for (let step = 0; step < 40 && table.room.phase !== "finished"; step += 1) {
      if (table.room.phase === "roundEnd") table.wait(POKER_NEXT_HAND_MS);
      else {
        expect(table.turnPlayer()).not.toBe(sleeper);
        table.botMove(table.turnPlayer()!);
      }
    }
  });

  it.each([2, 4, 8])("plays a last-player-standing match with %i players", (count) => {
    const names = ["Ana", "Ben", "Cy", "Dee", "Eli", "Fay", "Gus", "Hal"].slice(0, count);
    const table = new Table("poker", names, count * 13);
    table.send(table.ids[0], { type: "updateSettings", settings: { startingChips: 500, smallBlind: 50 } });
    table.send(table.ids[0], { type: "startGame" });
    const total = count * 500;
    let steps = 0;

    while (table.room.phase !== "finished") {
      if (table.room.phase === "roundEnd") {
        table.wait(POKER_NEXT_HAND_MS);
        continue;
      }

      const id = table.turnPlayer()!;
      const view = table.view(id);
      const outcome =
        view.game === "poker" && view.legal?.canAllIn && table.rng() < 0.15
          ? table.send(id, { type: "poker", action: "allIn" })
          : table.botMove(id);
      expect(outcome.error).toBeUndefined();
      assertNoLeak(table);

      const state = table.room.match!.state as { players: Array<{ chips: number }>; pot: number };
      expect(state.players.reduce((sum, player) => sum + player.chips, 0) + state.pot).toBe(total);
      if (steps % 40 === 0) table.restore();
      steps += 1;
      if (steps > 50000) throw new Error("Match did not finish.");
    }

    expect(table.room.matchWinnerIds).toHaveLength(1);
  });

  it("ends a hand-limit match with the chip leader", () => {
    const table = new Table("poker", ["Ana", "Ben", "Cy"], 8);
    table.send(table.ids[0], { type: "updateSettings", settings: { pokerFormat: "handLimit", handLimit: 10 } });
    table.send(table.ids[0], { type: "startGame" });
    let hands = 1;

    for (let step = 0; step < 5000 && table.room.phase !== "finished"; step += 1) {
      if (table.room.phase === "roundEnd") {
        table.wait(POKER_NEXT_HAND_MS);
        hands += 1;
      } else {
        table.botMove(table.turnPlayer()!);
      }
    }

    expect(table.room.phase).toBe("finished");
    expect(hands).toBeLessThanOrEqual(10);
    const state = table.room.match!.state as { players: Array<{ id: string; chips: number }> };
    const best = Math.max(...state.players.map((player) => player.chips));
    expect(table.room.matchWinnerIds).toEqual(
      state.players.filter((player) => player.chips === best).map((player) => player.id),
    );
  });

  it("folds a leaver's hand and keeps the game going", () => {
    const table = new Table("poker", ["Ana", "Ben", "Cy"], 12);
    table.send(table.ids[0], { type: "startGame" });
    const leaver = table.turnPlayer()!;
    table.send(leaver, { type: "leave" });

    expect(table.room.players.map((player) => player.id)).not.toContain(leaver);
    expect(table.room.phase === "playing" || table.room.phase === "roundEnd").toBe(true);
    if (table.room.phase === "playing") expect(table.turnPlayer()).not.toBe(leaver);

    for (let step = 0; step < 3000 && table.room.phase !== "finished"; step += 1) {
      if (table.room.phase === "roundEnd") table.wait(POKER_NEXT_HAND_MS);
      else table.botMove(table.turnPlayer()!);
    }

    expect(table.room.matchWinnerIds).not.toContain(leaver);
  });
});
