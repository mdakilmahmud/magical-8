import { describe, expect, it } from "vitest";
import type { PlayingCard } from "../../shared/types";
import { canPlayCard, cardScore, handScore } from "./rules";

const card = (
  suit: PlayingCard["suit"],
  rank: PlayingCard["rank"],
): PlayingCard => ({
  id: `${suit}-${rank}`,
  suit,
  rank,
});

describe("Classic Eights rules", () => {
  const topDiscard = card("hearts", "5");

  it("allows a card matching the active suit", () => {
    expect(canPlayCard(card("hearts", "9"), topDiscard, "hearts")).toBe(true);
  });

  it("allows a card matching the top discard rank", () => {
    expect(canPlayCard(card("spades", "5"), topDiscard, "hearts")).toBe(true);
  });

  it("allows an 8 regardless of suit or rank", () => {
    expect(canPlayCard(card("clubs", "8"), topDiscard, "hearts")).toBe(true);
  });

  it("rejects a card matching neither suit nor rank", () => {
    expect(canPlayCard(card("clubs", "9"), topDiscard, "hearts")).toBe(false);
  });

  it("scores number cards, Ace, face cards, and 8 as specified", () => {
    expect(cardScore(card("clubs", "7"))).toBe(7);
    expect(cardScore(card("clubs", "A"))).toBe(1);
    expect(cardScore(card("clubs", "J"))).toBe(10);
    expect(cardScore(card("clubs", "Q"))).toBe(10);
    expect(cardScore(card("clubs", "K"))).toBe(10);
    expect(cardScore(card("clubs", "8"))).toBe(50);
  });

  it("adds the values in a hand", () => {
    expect(
      handScore([
        card("clubs", "7"),
        card("hearts", "A"),
        card("spades", "8"),
      ]),
    ).toBe(58);
  });
});
