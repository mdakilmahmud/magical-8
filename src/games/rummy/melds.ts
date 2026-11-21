/** Sets and runs, shared by Rummy and Gin Rummy. The ace is low. */
import { low } from "../kit/cards";
import type { KitCard } from "../kit/types";

export function cardValue(card: KitCard): number {
  return Math.min(10, low(card.rank));
}

export function handValue(cards: KitCard[]): number {
  return cards.reduce((sum, card) => sum + cardValue(card), 0);
}

export function isSet(cards: KitCard[]): boolean {
  return (
    cards.length >= 3 &&
    cards.length <= 4 &&
    cards.every((card) => card.rank === cards[0].rank) &&
    new Set(cards.map((card) => card.suit)).size === cards.length
  );
}

export function isRun(cards: KitCard[]): boolean {
  if (cards.length < 3 || cards.some((card) => card.suit !== cards[0].suit)) return false;
  const values = cards.map((card) => low(card.rank)).sort((a, b) => a - b);
  return values.every((value, index) => index === 0 || value === values[index - 1] + 1);
}

export function isMeld(cards: KitCard[]): boolean {
  return isSet(cards) || isRun(cards);
}

export function orderMeld(cards: KitCard[]): KitCard[] {
  return [...cards].sort((a, b) => low(a.rank) - low(b.rank) || a.suit.localeCompare(b.suit));
}

/** Every set and run that can be made from these cards. */
export function allMelds(hand: KitCard[]): KitCard[][] {
  const melds: KitCard[][] = [];
  const byRank = new Map<string, KitCard[]>();
  const bySuit = new Map<string, KitCard[]>();

  for (const card of hand) {
    byRank.set(card.rank, [...(byRank.get(card.rank) ?? []), card]);
    bySuit.set(card.suit, [...(bySuit.get(card.suit) ?? []), card]);
  }

  for (const cards of byRank.values()) {
    if (cards.length === 3) melds.push(cards);
    if (cards.length === 4) {
      melds.push(cards);
      for (const left of cards) melds.push(cards.filter((card) => card !== left));
    }
  }

  for (const cards of bySuit.values()) {
    const sorted = orderMeld(cards);
    for (let start = 0; start < sorted.length; start += 1) {
      for (let end = start + 1; end < sorted.length; end += 1) {
        if (low(sorted[end].rank) !== low(sorted[end - 1].rank) + 1) break;
        if (end - start >= 2) melds.push(sorted.slice(start, end + 1));
      }
    }
  }

  return melds;
}

/**
 * The cards left over after the best possible melds, and those melds.
 * Tries every combination; hands are small enough for that.
 */
export function bestMelds(hand: KitCard[]): { melds: KitCard[][]; deadwood: KitCard[] } {
  const options = allMelds(hand);
  let best = { melds: [] as KitCard[][], deadwood: hand, value: handValue(hand) };

  function search(from: number, used: Set<string>, chosen: KitCard[][]): void {
    const rest = hand.filter((card) => !used.has(card.id));
    const value = handValue(rest);
    if (value < best.value) best = { melds: [...chosen], deadwood: rest, value };

    for (let index = from; index < options.length; index += 1) {
      const meld = options[index];
      if (meld.some((card) => used.has(card.id))) continue;
      for (const card of meld) used.add(card.id);
      chosen.push(meld);
      search(index + 1, used, chosen);
      chosen.pop();
      for (const card of meld) used.delete(card.id);
    }
  }

  search(0, new Set(), []);
  return { melds: best.melds, deadwood: best.deadwood };
}
