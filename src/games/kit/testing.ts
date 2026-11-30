/** Test helpers for kit games: a seeded table and a bot that plays from the view alone. */
import { createRoom, handleMessage, joinRoom, nextAlarm, playerConnected, tick, viewForPlayer, type Outcome, type RoomData } from "../../server/room";
import type { ClientMessage } from "../../shared/protocol";
import type { GameId } from "../catalog";
import type { KitCtx, KitView } from "./types";

export function seeded(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

export function testCtx(seed = 1): KitCtx & { said: string[] } {
  const said: string[] = [];
  return { rng: seeded(seed), said, say: (text) => void said.push(text) };
}

export class KitTableSim {
  room: RoomData;
  now = 1_000_000;
  rng: () => number;
  ids: string[] = [];
  errors: string[] = [];
  private counter = 0;
  private idSource = {
    newId: () => `p${(this.counter += 1)}`,
    newToken: () => `token-${this.counter}-${"x".repeat(20)}`,
  };

  constructor(game: GameId, players: number, seed = 1, options: Record<string, string | number> = {}) {
    this.rng = seeded(seed);
    const names = Array.from({ length: players }, (_, index) => `Player${index + 1}`);
    const created = createRoom({ pin: "123456", game, maxPlayers: Math.max(players, 2), name: names[0] }, this.idSource, this.now);
    this.room = created.room;
    this.ids.push(created.player.id);

    for (const name of names.slice(1)) {
      const joined = joinRoom(this.room, name, this.idSource, this.now);
      if ("error" in joined) throw new Error(joined.error);
      this.ids.push(joined.player.id);
    }

    for (const id of this.ids) playerConnected(this.room, id, this.deps);
    this.must(this.send(this.ids[0], { type: "updateSettings", settings: { turnTimerSeconds: 30, gameOptions: options } }));
    this.must(this.send(this.ids[0], { type: "startGame" }));
  }

  get deps() {
    return { now: this.now, rng: this.rng };
  }

  must(outcome: Outcome): Outcome {
    if (outcome.error) throw new Error(outcome.error.message);
    return outcome;
  }

  send(id: string, message: ClientMessage): Outcome {
    return handleMessage(this.room, id, message, this.deps);
  }

  view(id: string): KitView {
    const view = viewForPlayer(this.room, id);
    if (!view || !("kit" in view)) throw new Error("No kit view.");
    return view;
  }

  inner<State>(): State {
    const match = this.room.match;
    if (!match || match.kind !== "kit") throw new Error("No kit match.");
    return match.state.inner as State;
  }

  /** Runs the next alarm, the way the Durable Object would. */
  alarm(): boolean {
    const at = nextAlarm(this.room);
    if (at === undefined) return false;
    this.now = Math.max(this.now, at);
    tick(this.room, this.deps);
    return true;
  }

  /** One move for a player, chosen only from what their view offers. False when they have none. */
  botMove(id: string): boolean {
    const view = this.view(id);
    const pick = <T,>(items: T[]): T => items[Math.floor(this.rng() * items.length)];
    const moves: ClientMessage[] = [];

    for (const cardId of view.playable) {
      const value = view.wild?.cards.includes(cardId) ? pick(view.wild.colors) : undefined;
      moves.push({ type: "kit", action: "play", cards: [cardId], value });
    }

    for (const control of view.controls) {
      if (control.kind === "amount") {
        moves.push({ type: "kit", action: control.action, value: this.rng() < 0.8 ? control.min : control.max });
        continue;
      }

      let cards: string[] | undefined;
      if (control.cards) {
        if (control.cards.sets) {
          if (control.cards.sets.length === 0) continue;
          cards = pick(control.cards.sets);
        } else {
          const size = control.cards.min + Math.floor(this.rng() * (Math.min(control.cards.max, view.hand.length) - control.cards.min + 1));
          if (size > view.hand.length) continue;
          const pool = view.hand.map((card) => card.id);
          cards = [];
          while (cards.length < size) cards.push(...pool.splice(Math.floor(this.rng() * pool.length), 1));
        }
      }

      if (control.kind === "choice") {
        if (control.options.length === 0) continue;
        moves.push({ type: "kit", action: control.action, cards, value: pick(control.options).value });
      } else {
        moves.push({ type: "kit", action: control.action, cards });
      }
    }

    if (moves.length === 0) return false;
    const outcome = this.send(id, pick(moves));
    if (outcome.error) {
      this.errors.push(`${view.game}: ${outcome.error.message}`);
      return false;
    }
    return true;
  }

  /**
   * Plays until the match is over. Bots move from their views; when none can,
   * the clock runs so timeouts and next-round timers do the work.
   */
  playOut(maxSteps = 20_000, check?: (table: KitTableSim) => void): number {
    let steps = 0;

    while (this.room.phase !== "finished" && steps < maxSteps) {
      steps += 1;
      let moved = false;

      if (this.room.phase === "playing") {
        for (const id of this.ids) {
          if (this.room.phase !== "playing") break;
          if (this.botMove(id)) moved = true;
        }
      }

      if (!moved && !this.alarm()) throw new Error("The table is stuck: nobody can move and no timer is set.");
      for (const id of this.ids) {
        const player = this.room.players.find((candidate) => candidate.id === id);
        if (player?.away) this.send(id, { type: "imBack" });
      }
      check?.(this);
    }

    return steps;
  }
}
