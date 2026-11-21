import type { Rank, Suit } from "../../shared/types";
import { high } from "./cards";
import type { KitCard, KitSeatView } from "./types";

export interface TrickPlay {
  seat: number;
  card: KitCard;
}

/** The winning play: highest trump, otherwise highest card of the suit led. */
export function trickWinner(
  plays: TrickPlay[],
  trump?: Suit,
  value: (rank: Rank) => number = high,
): TrickPlay {
  const led = plays[0].card.suit;
  let best = plays[0];

  for (const play of plays.slice(1)) {
    const bestTrump = trump !== undefined && best.card.suit === trump;
    const playTrump = trump !== undefined && play.card.suit === trump;

    if (playTrump && !bestTrump) best = play;
    else if (playTrump === bestTrump && play.card.suit === best.card.suit && value(play.card.rank) > value(best.card.rank)) best = play;
    else if (!playTrump && !bestTrump && play.card.suit === led && best.card.suit !== led) best = play;
  }

  return best;
}

export function you(seat: KitSeatView, playerId: string): KitSeatView {
  return seat.id === playerId ? { ...seat, name: seat.name } : seat;
}

/** "Your turn" for the player to act, "Asha’s turn" for everyone else. */
export function turnLine(actor: { id: string; name: string } | undefined, playerId: string, yours = "Your turn"): string {
  if (!actor) return "";
  return actor.id === playerId ? yours : `${actor.name}’s turn`;
}
