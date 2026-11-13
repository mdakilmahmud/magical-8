import type { GameEvent } from "../../../shared/types";

export type ActionColor = "red" | "yellow" | "green" | "blue";

export type ActionKind =
  | "number"
  | "block"
  | "flip"
  | "plus2"
  | "freeze"
  | "sweep"
  | "wild"
  | "wildPlus4"
  | "wildPlus6"
  | "wildSpin";

export interface ActionCard {
  id: string;
  color: ActionColor | "wild";
  kind: ActionKind;
  /** Only for number cards. */
  value?: number;
}

export type StackingRule = "off" | "sameValue" | "anyDraw";

/** What a card type does when played. A ruleset is data plus these hooks. */
export interface CardEffect {
  /** Cards the next player must draw (or stack on). */
  draw?: number;
  /** "next" skips one player, "all" skips everyone so the player goes again. */
  skip?: "next" | "all";
  reverse?: boolean;
  /** Discard every other card of the played color from the hand. */
  sweep?: boolean;
  /** Next player draws until they find the declared color, then loses the turn. */
  spin?: boolean;
}

export interface ActionRuleset {
  id: string;
  handSize: number;
  /** A player holding this many cards is knocked out. */
  cardLimit: number;
  /** Copies of each card type per color, and wild counts. */
  deck: {
    perColor: Array<{ kind: ActionKind; value?: number; count: number }>;
    wilds: Array<{ kind: ActionKind; count: number }>;
  };
  cardEffects: Partial<Record<ActionKind, CardEffect>>;
  canPlay(
    card: ActionCard,
    top: ActionCard,
    ctx: {
      activeColor: ActionColor;
      pendingDraw: number;
      pendingDrawValue: number;
      stacking: StackingRule;
    },
  ): boolean;
}

export type ActionModeAction =
  | { type: "playCard"; cardId: string; declaredColor?: ActionColor }
  | { type: "drawCard" }
  | { type: "timeoutDrawCard" }
  | { type: "endTurn" };

export type ActionPlayerStatus = "active" | "eliminated" | "left";

export interface ActionPlayer {
  id: string;
  name: string;
  hand: ActionCard[];
  status: ActionPlayerStatus;
}

export interface ActionModeConfig {
  players: Array<{ id: string; name: string }>;
  startingPlayerId?: string;
  stacking?: StackingRule;
}

export interface ActionModeState {
  gameStateId: number;
  players: ActionPlayer[];
  drawPile: ActionCard[];
  discardPile: ActionCard[];
  activeColor: ActionColor;
  currentPlayerIndex: number;
  direction: 1 | -1;
  /** Cards the current player must draw unless they stack. */
  pendingDraw: number;
  /** Draw amount of the last draw card played, for same-value stacking. */
  pendingDrawValue: number;
  stacking: StackingRule;
  cardLimit: number;
  drawnCardId?: string;
  winnerId?: string;
}

export interface ActionModePlayerView {
  game: "colorAction";
  gameStateId: number;
  you: {
    id: string;
    name: string;
    hand: ActionCard[];
    status: ActionPlayerStatus;
  };
  others: Array<{
    id: string;
    name: string;
    cardCount: number;
    status: ActionPlayerStatus;
  }>;
  topDiscard: ActionCard;
  activeColor: ActionColor;
  currentTurnPlayerId: string;
  direction: 1 | -1;
  pendingDraw: number;
  stacking: StackingRule;
  cardLimit: number;
  drawPileCount: number;
  playableCardIds: string[];
  canDraw: boolean;
  canEndTurn: boolean;
  drawnCardId?: string;
  winnerId?: string;
}

export type ActionModeResult =
  | { state: ActionModeState; events: GameEvent[] }
  | { error: string };
