import type { PlayingCard, Rank, Suit } from "../../shared/types";

export type HandCategory =
  | "highCard"
  | "onePair"
  | "twoPair"
  | "threeOfAKind"
  | "straight"
  | "flush"
  | "fullHouse"
  | "fourOfAKind"
  | "straightFlush";

export interface EvaluatedHand {
  category: HandCategory;
  /** Numeric category strength: higher is stronger. */
  categoryValue: number;
  /** Tie-break ranks, listed from most important to least important. */
  tiebreakers: number[];
}

const CATEGORY_VALUES: Record<HandCategory, number> = {
  highCard: 0,
  onePair: 1,
  twoPair: 2,
  threeOfAKind: 3,
  straight: 4,
  flush: 5,
  fullHouse: 6,
  fourOfAKind: 7,
  straightFlush: 8,
};

const RANK_VALUES: Record<Rank, number> = {
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

function descendingNumbers(values: number[]): number[] {
  return [...values].sort((a, b) => b - a);
}

function getStraightHighCard(values: number[]): number | null {
  const unique = [...new Set(values)].sort((a, b) => b - a);

  if (unique.length !== 5) {
    return null;
  }

  // Ace can be low only for A-2-3-4-5.
  if (
    unique[0] === 14 &&
    unique[1] === 5 &&
    unique[2] === 4 &&
    unique[3] === 3 &&
    unique[4] === 2
  ) {
    return 5;
  }

  for (let index = 0; index < unique.length - 1; index += 1) {
    if (unique[index] - 1 !== unique[index + 1]) {
      return null;
    }
  }

  return unique[0];
}

function evaluateFiveCards(cards: PlayingCard[]): EvaluatedHand {
  const values = cards.map((card) => RANK_VALUES[card.rank]);
  const counts = new Map<number, number>();

  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  const groups = [...counts.entries()].sort((a, b) => {
    if (a[1] !== b[1]) {
      return b[1] - a[1];
    }

    return b[0] - a[0];
  });

  const isFlush = cards.every((card) => card.suit === cards[0].suit);
  const straightHighCard = getStraightHighCard(values);

  if (isFlush && straightHighCard !== null) {
    return {
      category: "straightFlush",
      categoryValue: CATEGORY_VALUES.straightFlush,
      tiebreakers: [straightHighCard],
    };
  }

  if (groups[0][1] === 4) {
    const fourRank = groups[0][0];
    const kicker = groups.find(([, count]) => count === 1)![0];

    return {
      category: "fourOfAKind",
      categoryValue: CATEGORY_VALUES.fourOfAKind,
      tiebreakers: [fourRank, kicker],
    };
  }

  if (groups[0][1] === 3 && groups[1][1] === 2) {
    return {
      category: "fullHouse",
      categoryValue: CATEGORY_VALUES.fullHouse,
      tiebreakers: [groups[0][0], groups[1][0]],
    };
  }

  if (isFlush) {
    return {
      category: "flush",
      categoryValue: CATEGORY_VALUES.flush,
      tiebreakers: descendingNumbers(values),
    };
  }

  if (straightHighCard !== null) {
    return {
      category: "straight",
      categoryValue: CATEGORY_VALUES.straight,
      tiebreakers: [straightHighCard],
    };
  }

  if (groups[0][1] === 3) {
    const kickers = groups
      .filter(([, count]) => count === 1)
      .map(([value]) => value)
      .sort((a, b) => b - a);

    return {
      category: "threeOfAKind",
      categoryValue: CATEGORY_VALUES.threeOfAKind,
      tiebreakers: [groups[0][0], ...kickers],
    };
  }

  if (groups[0][1] === 2 && groups[1][1] === 2) {
    const pairRanks = [groups[0][0], groups[1][0]].sort((a, b) => b - a);
    const kicker = groups.find(([, count]) => count === 1)![0];

    return {
      category: "twoPair",
      categoryValue: CATEGORY_VALUES.twoPair,
      tiebreakers: [...pairRanks, kicker],
    };
  }

  if (groups[0][1] === 2) {
    const pairRank = groups[0][0];
    const kickers = groups
      .filter(([, count]) => count === 1)
      .map(([value]) => value)
      .sort((a, b) => b - a);

    return {
      category: "onePair",
      categoryValue: CATEGORY_VALUES.onePair,
      tiebreakers: [pairRank, ...kickers],
    };
  }

  return {
    category: "highCard",
    categoryValue: CATEGORY_VALUES.highCard,
    tiebreakers: descendingNumbers(values),
  };
}

function combinationsOfFive(cards: PlayingCard[]): PlayingCard[][] {
  const combinations: PlayingCard[][] = [];

  for (let first = 0; first < cards.length - 4; first += 1) {
    for (let second = first + 1; second < cards.length - 3; second += 1) {
      for (let third = second + 1; third < cards.length - 2; third += 1) {
        for (let fourth = third + 1; fourth < cards.length - 1; fourth += 1) {
          for (let fifth = fourth + 1; fifth < cards.length; fifth += 1) {
            combinations.push([
              cards[first],
              cards[second],
              cards[third],
              cards[fourth],
              cards[fifth],
            ]);
          }
        }
      }
    }
  }

  return combinations;
}

/**
 * Evaluates five to seven cards and returns the strongest five-card hand.
 */
export function evaluateBestHand(cards: PlayingCard[]): EvaluatedHand {
  if (cards.length < 5 || cards.length > 7) {
    throw new Error("Poker hand evaluation requires 5 to 7 cards.");
  }

  let best: EvaluatedHand | undefined;

  for (const fiveCards of combinationsOfFive(cards)) {
    const evaluated = evaluateFiveCards(fiveCards);

    if (!best || compareHands(evaluated, best) > 0) {
      best = evaluated;
    }
  }

  return best!;
}

/**
 * Returns a positive number if left wins, a negative number if right wins,
 * and zero when the hands tie.
 */
export function compareHands(
  left: EvaluatedHand,
  right: EvaluatedHand,
): number {
  if (left.categoryValue !== right.categoryValue) {
    return left.categoryValue - right.categoryValue;
  }

  const length = Math.max(left.tiebreakers.length, right.tiebreakers.length);

  for (let index = 0; index < length; index += 1) {
    const leftValue = left.tiebreakers[index] ?? 0;
    const rightValue = right.tiebreakers[index] ?? 0;

    if (leftValue !== rightValue) {
      return leftValue - rightValue;
    }
  }

  return 0;
}

/** Convenience helper to construct a typed playing card in tests and examples. */
export function pokerCard(
  suit: Suit,
  rank: Rank,
  id = `${suit}-${rank}`,
): PlayingCard {
  return { id, suit, rank };
}