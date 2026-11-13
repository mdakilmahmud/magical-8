import { describe, expect, it } from "vitest";
import type { Suit } from "../../shared/types";
import {
  applyColorCardsAction,
  createColorCardsGame,
  legalActionsForColorCards,
  startNextColorCardsRound,
} from "./game";
import type { ColorCardsAction } from "./types";

function makeRng(seed: number): () => number {
  let value = seed >>> 0;

  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

const suits: Suit[] = ["clubs", "diamonds", "hearts", "spades"];

function chooseDeclaredSuit(
  hand: Array<{ suit: Suit; id: string }>,
  playedCardId: string,
): Suit {
  const counts = new Map<Suit, number>(suits.map((suit) => [suit, 0]));

  for (const card of hand) {
    if (card.id !== playedCardId) {
      counts.set(card.suit, (counts.get(card.suit) ?? 0) + 1);
    }
  }

  return suits.reduce((best, suit) =>
    (counts.get(suit) ?? 0) > (counts.get(best) ?? 0) ? suit : best,
  );
}

describe("Color Cards full-game simulation", () => {
  it("finishes a seeded bot-vs-bot match and preserves a valid winner", () => {
    const rng = makeRng(404);
    const targetScore = 200;
    let state = createColorCardsGame(
      {
        players: [
          { id: "p1", name: "Bot One" },
          { id: "p2", name: "Bot Two" },
        ],
        startingPlayerId: "p1",
        targetScore,
      },
      rng,
    );

    let steps = 0;
    const maxSteps = 30_000;

    while (!state.matchWinnerId && steps < maxSteps) {
      if (state.roundWinnerId) {
        state = startNextColorCardsRound(state, rng);
        steps += 1;
        continue;
      }

      const player = state.players[state.currentPlayerIndex];
      const legalActions = legalActionsForColorCards(state, player.id);
      expect(legalActions.length).toBeGreaterThan(0);

      // The deterministic bot always plays when possible; otherwise it draws.
      const candidate =
        legalActions.find((action) => action.type === "playCard") ??
        legalActions[0];
      let action: ColorCardsAction = candidate;

      if (candidate.type === "playCard") {
        const card = player.hand.find((entry) => entry.id === candidate.cardId);
        expect(card).toBeDefined();

        if (card?.rank === "8") {
          action = {
            ...candidate,
            declaredSuit: chooseDeclaredSuit(player.hand, card.id),
          };
        }
      }

      const result = applyColorCardsAction(state, player.id, action, rng);
      expect("error" in result).toBe(false);
      if ("error" in result) return;

      state = result.state;
      steps += 1;
    }

    expect(steps).toBeLessThan(maxSteps);
    expect(state.matchWinnerId).toBeDefined();
    const winner = state.players.find(
      (player) => player.id === state.matchWinnerId,
    );
    expect(winner).toBeDefined();
    expect(winner!.score).toBeGreaterThanOrEqual(targetScore);
    expect(state.roundWinnerId).toBe(state.matchWinnerId);
  });
});