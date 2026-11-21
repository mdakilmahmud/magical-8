import type { ActionColor, ActionModePlayerView, StackingRule } from "../games/color-cards/action/types";
import type { ColorCardsPlayerView } from "../games/color-cards/types";
import type { PokerPlayerView } from "../games/poker/types";
import type { KitView } from "../games/kit/types";
import type { GameId, Suit } from "./types";

export type RoomPhase = "lobby" | "playing" | "roundEnd" | "finished";
export type Presence = "active" | "disconnected" | "away";
export type ColorMode = "classic" | "action";
export type PokerFormat = "lastStanding" | "handLimit";

export interface RoomSettings {
  /** Seconds per turn. 0 turns the timer off. */
  turnTimerSeconds: number;
  colorMode: ColorMode;
  /** Action mode only. Classic Eights never stacks. */
  stacking: StackingRule;
  targetScore: number;
  startingChips: number;
  smallBlind: number;
  pokerFormat: PokerFormat;
  handLimit: number;
  /** Options of the newer games, checked against the game catalog. */
  gameOptions?: Record<string, string | number>;
}

export const DEFAULT_SETTINGS: RoomSettings = {
  turnTimerSeconds: 45,
  colorMode: "classic",
  stacking: "sameValue",
  targetScore: 200,
  startingChips: 1000,
  smallBlind: 10,
  pokerFormat: "lastStanding",
  handLimit: 20,
};

export const SETTING_CHOICES = {
  turnTimerSeconds: [0, 15, 30, 45, 60, 90],
  colorMode: ["classic", "action"] as ColorMode[],
  stacking: ["off", "sameValue", "anyDraw"] as StackingRule[],
  targetScore: [50, 100, 200, 300, 500],
  startingChips: [500, 1000, 2000, 5000],
  smallBlind: [5, 10, 25, 50],
  pokerFormat: ["lastStanding", "handLimit"] as PokerFormat[],
  handLimit: [10, 20, 30, 50],
} as const;

export interface PublicPlayer {
  id: string;
  name: string;
  joinedAt: number;
  presence: Presence;
}

export interface PublicRoom {
  pin: string;
  game: GameId;
  maxPlayers: number;
  ownerId: string;
  players: PublicPlayer[];
  createdAt: number;
  phase: RoomPhase;
  settings: RoomSettings;
  /** Whose turn the timer is running for, and when it runs out (server clock). */
  turn?: { playerId: string; playerIds?: string[]; deadline?: number; seconds: number };
  /** When the next round or hand starts by itself (server clock). */
  nextRoundAt?: number;
  matchWinnerIds?: string[];
  /** True when every seated player is away and the game is waiting. */
  paused?: boolean;
  /** Server clock at send time, so clients can correct their countdowns. */
  serverNow: number;
}

export type ClassicGameView = ColorCardsPlayerView | ActionModePlayerView | PokerPlayerView;
export type GameView = ClassicGameView | KitView;

export interface PublicEvent {
  type: string;
  [key: string]: unknown;
}

export type ServerMessage =
  | { type: "sync"; seq: number; room: PublicRoom; view: GameView | null; events: PublicEvent[] }
  | { type: "error"; code: string; message: string }
  | { type: "removed"; reason: "kicked" | "left" | "disconnected" | "closed" | "replaced" }
  | { type: "pong" };

export type PokerActionName = "fold" | "check" | "call" | "raise" | "allIn";

export type ClientMessage =
  | { type: "authenticate"; playerId: string; token: string }
  | { type: "ping" }
  | { type: "updateSettings"; settings: Partial<RoomSettings>; maxPlayers?: number }
  | { type: "kick"; playerId: string }
  | { type: "startGame" }
  | { type: "playCard"; cardId: string; declaredSuit?: Suit; declaredColor?: ActionColor; gameStateId?: number }
  | { type: "drawCard"; gameStateId?: number }
  | { type: "endTurn"; gameStateId?: number }
  | { type: "poker"; action: PokerActionName; amount?: number; gameStateId?: number }
  | { type: "kit"; action: string; cards?: string[]; value?: string | number; gameStateId?: number }
  | { type: "nextRound" }
  | { type: "playAgain" }
  | { type: "imBack" }
  | { type: "leave" };

const SUITS = ["clubs", "diamonds", "hearts", "spades"];
const COLORS = ["red", "yellow", "green", "blue"];
const POKER_ACTIONS = ["fold", "check", "call", "raise", "allIn"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalStateId(value: unknown): boolean {
  return value === undefined || (typeof value === "number" && Number.isInteger(value));
}

/** Validates the settings a client sent. Unknown keys and values are rejected. */
export function parseSettingsPatch(value: unknown): Partial<RoomSettings> | null {
  if (!isRecord(value)) return null;
  const patch: Record<string, unknown> = {};

  for (const [key, entry] of Object.entries(value)) {
    if (key === "gameOptions") {
      if (!isRecord(entry) || Object.keys(entry).length > 12) return null;
      const options: Record<string, string | number> = {};
      for (const [name, choice] of Object.entries(entry)) {
        if (name.length > 24) return null;
        if (typeof choice === "string" ? choice.length > 24 : typeof choice !== "number" || !Number.isFinite(choice)) return null;
        options[name] = choice as string | number;
      }
      patch.gameOptions = options;
      continue;
    }
    const choices = (SETTING_CHOICES as Record<string, readonly unknown[]>)[key];
    if (!choices || !choices.includes(entry)) return null;
    patch[key] = entry;
  }

  return patch as Partial<RoomSettings>;
}

/**
 * Parses and validates one client message. Returns null for anything that is
 * not exactly one of the known message shapes.
 */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  let data: unknown = raw;

  if (typeof raw === "string") {
    if (raw.length > 2048) return null;
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }

  if (!isRecord(data) || typeof data.type !== "string") return null;

  switch (data.type) {
    case "authenticate":
      if (
        typeof data.playerId !== "string" ||
        typeof data.token !== "string" ||
        data.playerId.length > 64 ||
        data.token.length > 128
      ) {
        return null;
      }
      return { type: "authenticate", playerId: data.playerId, token: data.token };
    case "ping":
    case "startGame":
    case "nextRound":
    case "playAgain":
    case "imBack":
    case "leave":
      return { type: data.type };
    case "updateSettings": {
      const settings = parseSettingsPatch(data.settings ?? {});
      if (!settings) return null;
      if (
        data.maxPlayers !== undefined &&
        (typeof data.maxPlayers !== "number" ||
          !Number.isInteger(data.maxPlayers) ||
          data.maxPlayers < 2 ||
          data.maxPlayers > 8)
      ) {
        return null;
      }
      return {
        type: "updateSettings",
        settings,
        ...(data.maxPlayers === undefined ? {} : { maxPlayers: data.maxPlayers as number }),
      };
    }
    case "kick":
      if (typeof data.playerId !== "string" || data.playerId.length > 64) return null;
      return { type: "kick", playerId: data.playerId };
    case "playCard": {
      if (typeof data.cardId !== "string" || data.cardId.length > 64) return null;
      if (data.declaredSuit !== undefined && !SUITS.includes(data.declaredSuit as string)) return null;
      if (data.declaredColor !== undefined && !COLORS.includes(data.declaredColor as string)) return null;
      if (!optionalStateId(data.gameStateId)) return null;
      return {
        type: "playCard",
        cardId: data.cardId,
        ...(data.declaredSuit ? { declaredSuit: data.declaredSuit as Suit } : {}),
        ...(data.declaredColor ? { declaredColor: data.declaredColor as ActionColor } : {}),
        ...(data.gameStateId === undefined ? {} : { gameStateId: data.gameStateId as number }),
      };
    }
    case "drawCard":
    case "endTurn":
      if (!optionalStateId(data.gameStateId)) return null;
      return {
        type: data.type,
        ...(data.gameStateId === undefined ? {} : { gameStateId: data.gameStateId as number }),
      };
    case "poker": {
      if (!POKER_ACTIONS.includes(data.action as string)) return null;
      if (!optionalStateId(data.gameStateId)) return null;
      if (data.action === "raise") {
        if (
          typeof data.amount !== "number" ||
          !Number.isSafeInteger(data.amount) ||
          data.amount <= 0
        ) {
          return null;
        }
      } else if (data.amount !== undefined) {
        return null;
      }
      return {
        type: "poker",
        action: data.action as PokerActionName,
        ...(data.action === "raise" ? { amount: data.amount as number } : {}),
        ...(data.gameStateId === undefined ? {} : { gameStateId: data.gameStateId as number }),
      };
    }
    case "kit": {
      if (typeof data.action !== "string" || data.action.length < 1 || data.action.length > 32) return null;
      if (!optionalStateId(data.gameStateId)) return null;
      if (
        data.cards !== undefined &&
        (!Array.isArray(data.cards) ||
          data.cards.length > 60 ||
          data.cards.some((id) => typeof id !== "string" || id.length > 16))
      ) {
        return null;
      }
      if (
        data.value !== undefined &&
        (typeof data.value === "string"
          ? data.value.length > 64
          : typeof data.value !== "number" || !Number.isSafeInteger(data.value))
      ) {
        return null;
      }
      return {
        type: "kit",
        action: data.action,
        ...(data.cards === undefined ? {} : { cards: data.cards as string[] }),
        ...(data.value === undefined ? {} : { value: data.value as string | number }),
        ...(data.gameStateId === undefined ? {} : { gameStateId: data.gameStateId as number }),
      };
    }
    default:
      return null;
  }
}

const BLOCKED_WORDS = ["fuck", "shit", "bitch", "cunt", "nigg", "fag", "rape", "nazi", "hitler"];

/** Cleans a player name. Returns an error message when it cannot be used. */
export function cleanPlayerName(value: unknown): { name: string } | { error: string } {
  if (typeof value !== "string") return { error: "Enter your name." };

  const name = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (name.length < 1 || name.length > 20) {
    return { error: "Name must be between 1 and 20 characters." };
  }

  const squashed = name.toLowerCase().replace(/[^a-z]/g, "");
  if (BLOCKED_WORDS.some((word) => squashed.includes(word))) {
    return { error: "Please choose a different name." };
  }

  return { name };
}
