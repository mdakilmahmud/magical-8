/**
 * The shared shape for the "kit" games. Each game is one module that owns its
 * rules and describes the table for a player as plain data: seats, card zones,
 * the hand and the controls that are legal right now. One table screen renders
 * every kit game from that description.
 */
import type { Rank, Suit } from "../../shared/types";
import type { GameId } from "../catalog";

export type KitGameId = Exclude<GameId, "poker" | "colorCards">;

export interface KitCard {
  id: string;
  rank: Rank;
  suit: Suit;
}

/** A card as a player sees it. Face-down cards carry no rank or suit. */
export interface KitCardView {
  id: string;
  rank?: Rank;
  suit?: Suit;
  /** Color-deck games (Uno) use color and kind instead of rank and suit. */
  color?: "red" | "yellow" | "green" | "blue" | "wild";
  kind?: "number" | "skip" | "reverse" | "draw2" | "wild" | "wild4";
  value?: number;
}

export interface KitSeatView {
  id: string;
  name: string;
  team?: number;
  /** Cards in hand. */
  count?: number;
  chips?: number;
  tags?: string[];
  line?: string;
  score?: string;
  /** Cards on the table in front of this seat. */
  cards?: KitCardView[];
  groups?: KitCardView[][];
  acting?: boolean;
  out?: boolean;
}

export interface KitZone {
  id: string;
  label?: string;
  cards: KitCardView[];
  /** Shown as a pile with this many cards under it. */
  count?: number;
  /** Who played each card, for tricks. */
  owners?: string[];
}

export interface KitCardNeed {
  min: number;
  max: number;
  /** Complete list of legal selections, when the choice is restricted. */
  sets?: string[][];
}

export type KitControl =
  | { kind: "button"; action: string; label: string; tone?: "primary" | "danger" | "plain"; cards?: KitCardNeed }
  | { kind: "choice"; action: string; label: string; options: Array<{ value: string | number; label: string }>; cards?: KitCardNeed }
  | { kind: "amount"; action: string; label: string; min: number; max: number; step: number };

export interface KitSummary {
  title: string;
  lines: string[];
  columns?: string[];
  rows?: Array<{ name: string; cells: string[] }>;
}

export interface KitStanding {
  id: string;
  name: string;
  value: string;
}

export interface KitViewBody {
  headline: string;
  hint?: string;
  seats: KitSeatView[];
  zones: KitZone[];
  info: string[];
  hand: KitCardView[];
  /** Cards that can be played with a single tap (action "play"). */
  playable: string[];
  /** Playable cards that also need a color named (Uno wilds). Sent as play with the color as value. */
  wild?: { cards: string[]; colors: string[] };
  controls: KitControl[];
  summary?: KitSummary;
  standings: KitStanding[];
}

export interface KitView extends KitViewBody {
  kit: true;
  game: KitGameId;
  gameStateId: number;
}

export interface KitAction {
  action: string;
  cards?: string[];
  value?: string | number;
}

export interface KitSeat {
  id: string;
  name: string;
}

export type KitOptions = Record<string, string | number>;

export interface KitCtx {
  rng: () => number;
  /** Tells the whole table what happened. Never put hidden cards in here. */
  say(text: string, sound?: "play" | "draw" | "chips" | "win" | "alert"): void;
}

export type KitStatus =
  | { phase: "playing" }
  | { phase: "roundEnd"; delayMs: number }
  | { phase: "finished"; winnerIds: string[] };

/**
 * Modules change the state they are given. The runtime hands them a copy, so
 * a refused action (a returned error string) leaves the real state untouched.
 */
export interface KitModule<S = unknown> {
  id: string;
  create(seats: KitSeat[], options: KitOptions, ctx: KitCtx): S;
  view(state: S, playerId: string): KitViewBody;
  act(state: S, playerId: string, action: KitAction, ctx: KitCtx): string | void;
  /** Players who may act right now. Empty between rounds and after the match. */
  actors(state: S): string[];
  /** The move made for a player who ran out of time or is away. */
  auto(state: S, playerId: string, ctx: KitCtx): void;
  /** Optional. Without it a leaver's seat is played on autopilot. */
  leave?(state: S, playerId: string, ctx: KitCtx): void;
  status(state: S): KitStatus;
  nextRound(state: S, ctx: KitCtx): void;
}

export interface KitState {
  gameStateId: number;
  inner: unknown;
}
