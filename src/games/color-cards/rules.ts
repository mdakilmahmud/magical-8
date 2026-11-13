import type { PlayingCard, Suit } from "../../shared/types";

/**
 * An 8 is wild. Otherwise, a card must match the active suit or
 * the rank of the top discard.
 */
export function canPlayCard(
  card: PlayingCard,
  topDiscard: PlayingCard,
  activeSuit: Suit,
): boolean {
  return card.rank === "8" || card.suit === activeSuit || card.rank === topDiscard.rank;
}

/**
 * An 8 scores 50, number cards score their face value,
 * an Ace scores 1, and J/Q/K score 10.
 */
export function cardScore(card: PlayingCard): number {
  if (card.rank === "8") return 50;
  if (card.rank === "A") return 1;
  if (card.rank === "J" || card.rank === "Q" || card.rank === "K") return 10;

  return Number(card.rank);
}

/** Sum the points in a hand at the end of a round. */
export function handScore(hand: PlayingCard[]): number {
  return hand.reduce((total, card) => total + cardScore(card), 0);
}
