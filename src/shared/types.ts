export type GameId = "colorCards" | "poker";

export type Suit = "clubs" | "diamonds" | "hearts" | "spades";

export type Rank =
  | "A"
  | "2"
  | "3"
  | "4"
  | "5"
  | "6"
  | "7"
  | "8"
  | "9"
  | "10"
  | "J"
  | "Q"
  | "K";

export interface PlayingCard {
  /** Unique even when using two decks with duplicate cards. */
  id: string;
  suit: Suit;
  rank: Rank;
}

export type ColorCardsAction =
  | { type: "playCard"; cardId: string; declaredSuit?: Suit }
  | { type: "drawCard" }
  | { type: "timeoutDrawCard" }
  | { type: "endTurn" };

export interface GameEvent {
  type: string;
  [key: string]: unknown;
}

export interface ActionResult<State> {
  state: State;
  events: GameEvent[];
}