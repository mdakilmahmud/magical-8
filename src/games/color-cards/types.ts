import type {
  ColorCardsAction,
  GameEvent,
  PlayingCard,
  Suit,
} from "../../shared/types";

export type PlayerStatus = "active" | "away" | "eliminated" | "left";

export interface ColorCardsPlayer {
  id: string;
  name: string;
  hand: PlayingCard[];
  status: PlayerStatus;
  score: number;
}

export interface ColorCardsConfig {
  players: Array<{
    id: string;
    name: string;
  }>;
  startingPlayerId?: string;
  targetScore?: number;
  turnOrderSeed?: number;
}

export interface ColorCardsState {
  gameStateId: number;
  players: ColorCardsPlayer[];
  drawPile: PlayingCard[];
  discardPile: PlayingCard[];
  activeSuit: Suit;
  currentPlayerIndex: number;
  direction: 1 | -1;
  roundNumber: number;
  targetScore: number;
  roundWinnerId?: string;
  matchWinnerId?: string;
  drawnCardId?: string;
}

export interface ColorCardsPlayerView {
  game: "colorCards";
  gameStateId: number;
  you: {
    id: string;
    name: string;
    hand: PlayingCard[];
    score: number;
    status: PlayerStatus;
  };
  others: Array<{
    id: string;
    name: string;
    cardCount: number;
    score: number;
    status: PlayerStatus;
  }>;
  topDiscard: PlayingCard;
  activeSuit: Suit;
  currentTurnPlayerId: string;
  direction: 1 | -1;
  roundNumber: number;
  targetScore: number;
  roundWinnerId?: string;
  matchWinnerId?: string;
  drawPileCount: number;
  /** Cards this player may play right now. Empty when it is not their turn. */
  playableCardIds: string[];
  canDraw: boolean;
  canEndTurn: boolean;
  /** The card this player just drew and may still play this turn. */
  drawnCardId?: string;
  /** Present once the round is over: every remaining hand and its points. */
  roundSummary?: Array<{
    playerId: string;
    hand: PlayingCard[];
    points: number;
  }>;
}

export type { ColorCardsAction, GameEvent };