import { describe, expect, it } from "vitest";
import {
  createDeck,
  deckCountForPlayers,
  shuffleDeck,
} from "./deck";

describe("Color Cards deck", () => {
  it("creates a 52-card deck with unique IDs", () => {
    const deck = createDeck(1);

    expect(deck).toHaveLength(52);
    expect(new Set(deck.map((card) => card.id)).size).toBe(52);
  });

  it("creates two decks with 104 uniquely identified cards", () => {
    const deck = createDeck(2);

    expect(deck).toHaveLength(104);
    expect(new Set(deck.map((card) => card.id)).size).toBe(104);
  });

  it("chooses one deck for 2–4 players and two decks for 5–8", () => {
    expect(deckCountForPlayers(2)).toBe(1);
    expect(deckCountForPlayers(4)).toBe(1);
    expect(deckCountForPlayers(5)).toBe(2);
    expect(deckCountForPlayers(8)).toBe(2);
  });

  it("rejects a player count outside 2–8", () => {
    expect(() => deckCountForPlayers(1)).toThrow();
    expect(() => deckCountForPlayers(9)).toThrow();
  });

  it("returns the same shuffle when given the same random sequence", () => {
    const sequence = [0.2, 0.8, 0.4, 0.6, 0.1, 0.9];
    let firstIndex = 0;
    let secondIndex = 0;

    const first = shuffleDeck(createDeck(1).slice(0, 7), () =>
      sequence[firstIndex++ % sequence.length],
    );
    const second = shuffleDeck(createDeck(1).slice(0, 7), () =>
      sequence[secondIndex++ % sequence.length],
    );

    expect(first.map((card) => card.id)).toEqual(
      second.map((card) => card.id),
    );
  });
});
