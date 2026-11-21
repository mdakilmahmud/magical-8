import type { Rank, Suit } from "../../shared/types";
import type { KitCard, KitCardView } from "./types";

export const SUITS: Suit[] = ["clubs", "diamonds", "hearts", "spades"];
export const RANKS: Rank[] = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
export const SUIT_SYMBOL: Record<Suit, string> = { clubs: "♣", diamonds: "♦", hearts: "♥", spades: "♠" };
export const SUIT_NAME: Record<Suit, string> = { clubs: "Clubs", diamonds: "Diamonds", hearts: "Hearts", spades: "Spades" };

/** 2 is 0 and the ace is 12. */
export function high(rank: Rank): number {
  return RANKS.indexOf(rank);
}

/** The ace is 1 and the king is 13. */
export function low(rank: Rank): number {
  return rank === "A" ? 1 : RANKS.indexOf(rank) + 2;
}

export function makeDeck(decks = 1, ranks: Rank[] = RANKS): KitCard[] {
  const cards: KitCard[] = [];

  for (let deck = 0; deck < decks; deck += 1) {
    for (const suit of SUITS) {
      for (const rank of ranks) {
        cards.push({ id: `${rank}${suit[0]}${decks > 1 ? `.${deck}` : ""}`, rank, suit });
      }
    }
  }

  return cards;
}

export function shuffle<T>(items: T[], rng: () => number): T[] {
  const result = [...items];

  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(rng() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }

  return result;
}

export function text(card: { rank: Rank; suit: Suit }): string {
  return `${card.rank}${SUIT_SYMBOL[card.suit]}`;
}

export function texts(cards: Array<{ rank: Rank; suit: Suit }>): string {
  return cards.map(text).join(" ");
}

/** Sorts by suit, then rank, using `value` for the rank order. */
export function sortCards<T extends KitCard>(cards: T[], value: (rank: Rank) => number = high): T[] {
  const suitOrder: Suit[] = ["spades", "hearts", "clubs", "diamonds"];
  return [...cards].sort(
    (a, b) => suitOrder.indexOf(a.suit) - suitOrder.indexOf(b.suit) || value(b.rank) - value(a.rank),
  );
}

export function faceDown(cards: KitCard[]): KitCardView[] {
  return cards.map((_, index) => ({ id: `back${index}` }));
}

export function take<T extends { id: string }>(hand: T[], ids: string[]): T[] | null {
  if (new Set(ids).size !== ids.length) return null;
  const picked: T[] = [];

  for (const id of ids) {
    const card = hand.find((candidate) => candidate.id === id);
    if (!card) return null;
    picked.push(card);
  }

  for (const card of picked) hand.splice(hand.indexOf(card), 1);
  return picked;
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function names(list: string[]): string {
  if (list.length <= 1) return list.join("");
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}
