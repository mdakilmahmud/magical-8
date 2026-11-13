import type { PlayingCard } from "../../shared/types";

export type PokerStreet = "preflop" | "flop" | "turn" | "river" | "showdown";
export type PokerPlayerStatus = "active" | "folded" | "allIn" | "eliminated";

export interface PokerPlayerConfig {
  id: string;
  name: string;
  chips?: number;
}

export interface PokerConfig {
  players: PokerPlayerConfig[];
  startingChips?: number;
  smallBlind?: number;
  bigBlind?: number;
  /** The dealer button for the first hand. Defaults to seat 0. */
  buttonIndex?: number;
  /** Number of hands completed before this game state. */
  completedHands?: number;
}

export interface PokerPlayer {
  id: string;
  name: string;
  chips: number;
  status: PokerPlayerStatus;
  holeCards: PlayingCard[];
  committedThisHand: number;
  betThisStreet: number;
}

export type PokerAction =
  | { type: "fold" }
  | { type: "check" }
  | { type: "call" }
  | {
      /** amount is the player's total bet for this street ("raise to"). */
      type: "raise";
      amount: number;
    }
  | { type: "allIn" };

export interface PokerState {
  gameStateId: number;
  players: PokerPlayer[];
  board: PlayingCard[];
  /** Remaining shuffled cards. Never include this in a player view. */
  deck: PlayingCard[];
  pot: number;
  currentBet: number;
  lastFullRaiseSize: number;
  street: PokerStreet;
  buttonIndex: number;
  currentPlayerIndex: number;
  smallBlind: number;
  bigBlind: number;
  handsCompleted: number;
  /** The order in which players still need to act this street. */
  pendingPlayerIds: string[];
  /**
   * Bet level and minimum full-raise increment when each player last acted
   * on this street. Cumulative short raises can reopen action by comparison.
   */
  actedAtBet: Record<string, { bet: number; minRaise: number }>;
  winnerIds: string[];
  message?: string;
}

export interface PokerPlayerView {
  game: "poker";
  gameStateId: number;
  you: {
    id: string;
    name: string;
    chips: number;
    status: PokerPlayerStatus;
    holeCards: PlayingCard[];
    betThisStreet: number;
  };
  others: Array<{
    id: string;
    name: string;
    chips: number;
    status: PokerPlayerStatus;
    cardCount: number;
    betThisStreet: number;
  }>;
  board: PlayingCard[];
  pot: number;
  currentBet: number;
  toCall: number;
  street: PokerStreet;
  buttonPlayerId: string;
  currentPlayerId?: string;
  smallBlind: number;
  bigBlind: number;
  handsCompleted: number;
  winnerIds: string[];
  message?: string;
}