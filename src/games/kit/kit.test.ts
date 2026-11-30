import { describe, expect, it } from "vitest";
import { GAMES } from "../catalog";
import { KIT_MODULES } from "./registry";
import { KitTableSim } from "./testing";

/** While a hand is being played, nobody's view may hold a card id from another player's hand. */
function noLeaks(table: KitTableSim): void {
  if (table.room.phase !== "playing") return;
  const inner = table.inner<{ players?: Array<{ id: string; hand?: Array<{ id: string }> }> }>();
  if (!inner.players) return;

  for (const id of table.ids) {
    const view = table.view(id);
    // Cards turned face up for the whole table are no secret.
    const text = JSON.stringify({ ...view, zones: view.zones.filter((zone) => zone.id !== "shown") });
    for (const other of inner.players) {
      if (other.id === id) continue;
      for (const card of other.hand ?? []) {
        if (text.includes(`"${card.id}"`)) throw new Error(`${id} can see ${card.id} in the hand of ${other.id}`);
      }
    }
  }
}

describe("every kit game", () => {
  for (const info of GAMES) {
    if (info.engine !== "kit" || !KIT_MODULES[info.id]) continue;

    for (const players of new Set([info.min, info.max, Math.ceil((info.min + info.max) / 2)])) {
      it(`${info.name} finishes with ${players} players and leaks nothing`, () => {
        for (const seed of [1, 2, 3]) {
          const table = new KitTableSim(info.id, players, seed * 7 + players);
          table.playOut(20_000, noLeaks);
          expect(table.room.phase).toBe("finished");
          expect(table.room.matchWinnerIds?.length).toBeGreaterThan(0);
          expect(table.view(table.ids[0]).standings.length).toBeGreaterThan(0);
        }
      }, 30_000);

      it(`${info.name} finishes with ${players} players who never move`, () => {
        const table = new KitTableSim(info.id, players, 99 + players);
        // Only timeouts and the autopilot play.
        for (let guard = 0; guard < 20_000 && table.room.phase !== "finished"; guard += 1) {
          if (!table.alarm()) break;
          const first = table.room.players[0];
          if (first.away) table.send(first.id, { type: "imBack" });
        }
        expect(table.room.phase).toBe("finished");
      }, 30_000);
    }

    it(`${info.name} keeps going when a player leaves mid-game`, () => {
      if (info.max < 3) return;
      const table = new KitTableSim(info.id, info.max, 5);
      for (let step = 0; step < 6; step += 1) for (const id of table.ids) table.botMove(id);
      table.send(table.ids[1], { type: "leave" });
      table.ids.splice(1, 1);
      table.playOut(20_000, noLeaks);
      expect(table.room.phase).toBe("finished");
    });

    it(`${info.name} refuses moves that the view does not offer`, () => {
      const table = new KitTableSim(info.id, info.max, 3);
      const before = JSON.stringify(table.room.match);
      for (const id of table.ids) {
        expect(table.send(id, { type: "kit", action: "nonsense" }).error).toBeDefined();
        expect(table.send(id, { type: "kit", action: "play", cards: ["not-a-card"] }).error).toBeDefined();
      }
      expect(JSON.stringify(table.room.match)).toBe(before);
    });
  }
});
