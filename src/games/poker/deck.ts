import type { PlayingCard, Rank, Suit } from "../../shared/types";

const SUITS: Suit[] = ["clubs", "diamonds", "hearts", "spades"];

const RANKS: Rank[] = [
  "2", "3", "4", "5", "6", "7", "8",
  "9", "10", "J", "Q", "K", "A",
];

export function createPokerDeck(): PlayingCard[] {
  return SUITS.flatMap((suit) =>
    RANKS.map((rank) => ({
      id: `${suit}-${rank}`,
      suit,
      rank,
    })),
  );
}

export function shufflePokerDeck(
  cards: PlayingCard[],
  rng: () => number,
): PlayingCard[] {
  const shuffled = [...cards];

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const value = rng();

    if (value < 0 || value >= 1) {
      throw new Error("rng must return a value in the range [0, 1).");
    }

    const swapIndex = Math.floor(value * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [
      shuffled[swapIndex],
      shuffled[index],
    ];
  }

  return shuffled;
}