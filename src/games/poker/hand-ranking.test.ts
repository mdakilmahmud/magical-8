import { describe, expect, it } from "vitest";
import {
  compareHands,
  evaluateBestHand,
  pokerCard,
} from "./hand-ranking";

describe("Poker hand ranking", () => {
  it("ranks all standard hand categories in order", () => {
    const hands = [
      [
        pokerCard("clubs", "A"),
        pokerCard("diamonds", "J"),
        pokerCard("hearts", "9"),
        pokerCard("spades", "5"),
        pokerCard("clubs", "2"),
      ],
      [
        pokerCard("clubs", "A"),
        pokerCard("diamonds", "A"),
        pokerCard("hearts", "9"),
        pokerCard("spades", "5"),
        pokerCard("clubs", "2"),
      ],
      [
        pokerCard("clubs", "A"),
        pokerCard("diamonds", "A"),
        pokerCard("hearts", "9"),
        pokerCard("spades", "9"),
        pokerCard("clubs", "2"),
      ],
      [
        pokerCard("clubs", "A"),
        pokerCard("diamonds", "A"),
        pokerCard("hearts", "A"),
        pokerCard("spades", "9"),
        pokerCard("clubs", "2"),
      ],
      [
        pokerCard("clubs", "9"),
        pokerCard("diamonds", "8"),
        pokerCard("hearts", "7"),
        pokerCard("spades", "6"),
        pokerCard("clubs", "5"),
      ],
      [
        pokerCard("hearts", "A"),
        pokerCard("hearts", "J"),
        pokerCard("hearts", "9"),
        pokerCard("hearts", "5"),
        pokerCard("hearts", "2"),
      ],
      [
        pokerCard("clubs", "A"),
        pokerCard("diamonds", "A"),
        pokerCard("hearts", "A"),
        pokerCard("spades", "9"),
        pokerCard("clubs", "9"),
      ],
      [
        pokerCard("clubs", "A"),
        pokerCard("diamonds", "A"),
        pokerCard("hearts", "A"),
        pokerCard("spades", "A"),
        pokerCard("clubs", "9"),
      ],
      [
        pokerCard("hearts", "9"),
        pokerCard("hearts", "8"),
        pokerCard("hearts", "7"),
        pokerCard("hearts", "6"),
        pokerCard("hearts", "5"),
      ],
    ];

    const expectedCategories = [
      "highCard",
      "onePair",
      "twoPair",
      "threeOfAKind",
      "straight",
      "flush",
      "fullHouse",
      "fourOfAKind",
      "straightFlush",
    ];

    const ranked = hands.map((hand) => evaluateBestHand(hand));

    expect(ranked.map((hand) => hand.category)).toEqual(expectedCategories);

    for (let index = 0; index < ranked.length - 1; index += 1) {
      expect(compareHands(ranked[index + 1], ranked[index])).toBeGreaterThan(0);
    }
  });

  it("recognizes an ace-low wheel straight with five-high", () => {
    const hand = evaluateBestHand([
      pokerCard("clubs", "A"),
      pokerCard("diamonds", "2"),
      pokerCard("hearts", "3"),
      pokerCard("spades", "4"),
      pokerCard("clubs", "5"),
    ]);

    expect(hand.category).toBe("straight");
    expect(hand.tiebreakers).toEqual([5]);
  });

  it("ranks a six-high straight above a wheel", () => {
    const wheel = evaluateBestHand([
      pokerCard("clubs", "A"),
      pokerCard("diamonds", "2"),
      pokerCard("hearts", "3"),
      pokerCard("spades", "4"),
      pokerCard("clubs", "5"),
    ]);
    const sixHigh = evaluateBestHand([
      pokerCard("clubs", "2"),
      pokerCard("diamonds", "3"),
      pokerCard("hearts", "4"),
      pokerCard("spades", "5"),
      pokerCard("clubs", "6"),
    ]);

    expect(compareHands(sixHigh, wheel)).toBeGreaterThan(0);
  });

  it("uses kickers to break a pair tie", () => {
    const acesWithKingKicker = evaluateBestHand([
      pokerCard("clubs", "A"),
      pokerCard("diamonds", "A"),
      pokerCard("hearts", "K"),
      pokerCard("spades", "Q"),
      pokerCard("clubs", "J"),
    ]);
    const acesWithQueenKicker = evaluateBestHand([
      pokerCard("clubs", "A"),
      pokerCard("diamonds", "A"),
      pokerCard("hearts", "Q"),
      pokerCard("spades", "J"),
      pokerCard("clubs", "10"),
    ]);

    expect(compareHands(acesWithKingKicker, acesWithQueenKicker)).toBeGreaterThan(0);
  });

  it("recognizes equal hands as a tie", () => {
    const first = evaluateBestHand([
      pokerCard("clubs", "A"),
      pokerCard("diamonds", "K"),
      pokerCard("hearts", "Q"),
      pokerCard("spades", "J"),
      pokerCard("clubs", "10"),
    ]);
    const second = evaluateBestHand([
      pokerCard("hearts", "A"),
      pokerCard("spades", "K"),
      pokerCard("clubs", "Q"),
      pokerCard("diamonds", "J"),
      pokerCard("hearts", "10"),
    ]);

    expect(compareHands(first, second)).toBe(0);
  });

  it("chooses the best five-card hand from seven cards", () => {
    const hand = evaluateBestHand([
      pokerCard("clubs", "A"),
      pokerCard("diamonds", "A"),
      pokerCard("hearts", "A"),
      pokerCard("spades", "A"),
      pokerCard("clubs", "K"),
      pokerCard("diamonds", "K"),
      pokerCard("hearts", "2"),
    ]);

    expect(hand.category).toBe("fourOfAKind");
    expect(hand.tiebreakers).toEqual([14, 13]);
  });

  it("rejects inputs with fewer than five or more than seven cards", () => {
    expect(() =>
      evaluateBestHand([
        pokerCard("clubs", "A"),
        pokerCard("diamonds", "K"),
        pokerCard("hearts", "Q"),
        pokerCard("spades", "J"),
      ]),
    ).toThrow("Poker hand evaluation requires 5 to 7 cards.");

    expect(() =>
      evaluateBestHand([
        pokerCard("clubs", "A"),
        pokerCard("diamonds", "K"),
        pokerCard("hearts", "Q"),
        pokerCard("spades", "J"),
        pokerCard("clubs", "10"),
        pokerCard("diamonds", "9"),
        pokerCard("hearts", "8"),
        pokerCard("spades", "7"),
      ]),
    ).toThrow("Poker hand evaluation requires 5 to 7 cards.");
  });
});