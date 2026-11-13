import type { PlayingCard, Rank, Suit } from "../../shared/types";

const SUITS: Suit[] = ["clubs", "diamonds", "hearts", "spades"];

const RANKS: Rank[] = [
  "A",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
];

/**
 * Build one or two standard 52-card decks.
 * The ID includes the deck number so duplicate cards are unique.
 */
export function createDeck(deckCount: 1 | 2): PlayingCard[] {
  const cards: PlayingCard[] = [];

  for (let deckNumber = 0; deckNumber < deckCount; deckNumber += 1) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        cards.push({
          id: `${deckNumber}-${suit}-${rank}`,
          suit,
          rank,
        });
      }
    }
  }

  return cards;
}

/**
 * Return a shuffled copy using Fisher-Yates.
 * rng must return a number from 0 (inclusive) to 1 (exclusive).
 */
export function shuffleDeck(
  cards: PlayingCard[],
  rng: () => number,
): PlayingCard[] {
  const shuffled = [...cards];

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomValue = rng();

    if (randomValue < 0 || randomValue >= 1) {
      throw new Error("rng must return a value in the range [0, 1).");
    }

    const swapIndex = Math.floor(randomValue * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [
      shuffled[swapIndex],
      shuffled[index],
    ];
  }

  return shuffled;
}

/**
 * Choose how many decks to use based on players seated when the game starts.
 */
export function deckCountForPlayers(playerCount: number): 1 | 2 {
  if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 8) {
    throw new Error("Player count must be an integer from 2 to 8.");
  }

  return playerCount <= 4 ? 1 : 2;
}
