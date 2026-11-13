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
  /** Chips won by each player in the hand that just finished. */
  winnings?: Record<string, number>;
  /** Players whose hole cards are shown to the table after a real showdown. */
  revealed?: Record<string, { holeCards: PlayingCard[]; handName: string }>;
  /** Players who left the match; their chips are removed before the next hand. */
  leftPlayerIds?: string[];
}

export interface PokerLegalActions {
  canFold: boolean;
  canCheck: boolean;
  /** Chips needed to call (capped by the player's stack). 0 when checking is possible. */
  callAmount: number;
  canRaise: boolean;
  /** Smallest legal "raise to" total for this street. */
  minRaiseTo: number;
  /** Largest legal "raise to" total (the player's all-in total). */
  maxRaiseTo: number;
  canAllIn: boolean;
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
    committedThisHand: number;
  };
  others: Array<{
    id: string;
    name: string;
    chips: number;
    status: PokerPlayerStatus;
    cardCount: number;
    betThisStreet: number;
    committedThisHand: number;
    /** Present only after a showdown for players who did not fold. */
    holeCards?: PlayingCard[];
    handName?: string;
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
  winnings?: Record<string, number>;
  yourHandName?: string;
  /** Present only when it is this player's turn. */
  legal?: PokerLegalActions;
}