/**
 * Room logic with no platform imports. The Durable Object is a thin shell
 * around these functions, and the tests drive them with fake clients.
 *
 * Every function that changes a room takes the current time and a random
 * source, so tests are deterministic.
 */
import {
  applyActionModeAction,
  createActionModeGame,
  playerLeavesActionModeGame,
  skipActionModeTurn,
  timeoutActionForActionMode,
  viewForActionMode,
} from "../games/color-cards/action/game";
import type { ActionModeState } from "../games/color-cards/action/types";
import {
  applyColorCardsAction,
  createColorCardsGame,
  playerLeavesColorCardsBetweenRounds,
  playerLeavesColorCardsGame,
  skipColorCardsTurn,
  startNextColorCardsRound,
  timeoutActionForColorCards,
  viewForColorCards,
} from "../games/color-cards/game";
import type { ColorCardsState } from "../games/color-cards/types";
import {
  applyPokerAction,
  createPokerGame,
  playerLeavesPokerGame,
  pokerChipLeaderIds,
  pokerMatchWinnerIds,
  startNextPokerHand,
  timeoutActionForPoker,
  viewForPoker,
} from "../games/poker/game";
import type { PokerState } from "../games/poker/types";
import {
  cleanPlayerName,
  DEFAULT_SETTINGS,
  type ClientMessage,
  type GameView,
  type PublicEvent,
  type PublicRoom,
  type RoomPhase,
  type RoomSettings,
} from "../shared/protocol";
import type { GameEvent, GameId } from "../shared/types";
import { checkOptions, defaultOptions, gameInfo } from "../games/catalog";
import { kitModule } from "../games/kit/registry";
import { kitAct, kitActors, kitAuto, kitCreate, kitLeave, kitNextRound, kitStatus, kitView } from "../games/kit/runtime";
import type { KitState } from "../games/kit/types";

export const LOBBY_DISCONNECT_GRACE_MS = 60_000;
export const GAME_DISCONNECT_GRACE_MS = 5 * 60_000;
export const OWNER_TRANSFER_GRACE_MS = 30_000;
export const EMPTY_ROOM_TTL_MS = 5 * 60_000;
export const FINISHED_ROOM_TTL_MS = 30 * 60_000;
export const IDLE_ROOM_TTL_MS = 6 * 60 * 60_000;
export const POKER_NEXT_HAND_MS = 9_000;
export const COLOR_NEXT_ROUND_MS = 30_000;
export const MISSED_TURNS_BEFORE_AWAY = 2;

export type GameKind = "colorCards" | "colorAction" | "poker" | "kit";

export type GameState =
  | { kind: "colorCards"; state: ColorCardsState }
  | { kind: "colorAction"; state: ActionModeState }
  | { kind: "poker"; state: PokerState }
  | { kind: "kit"; gameId: string; state: KitState };

export interface RoomPlayer {
  id: string;
  name: string;
  token: string;
  joinedAt: number;
  connected: boolean;
  away: boolean;
  missedTurns: number;
  disconnectedAt?: number;
}

export interface RoomData {
  pin: string;
  game: GameId;
  maxPlayers: number;
  ownerId: string;
  players: RoomPlayer[];
  createdAt: number;
  lastActivityAt: number;
  phase: RoomPhase;
  settings: RoomSettings;
  match?: GameState;
  /** gameStateId the running turn timer belongs to. */
  turnKey?: number;
  turnPlayerId?: string;
  /** Everyone who may act now. More than one while players choose at the same time. */
  turnActors?: string[];
  turnDeadline?: number;
  /** Players who left a running match; their seats are played on autopilot. */
  ghostIds?: string[];
  nextRoundAt?: number;
  matchWinnerIds?: string[];
  paused?: boolean;
  emptySince?: number;
  finishedAt?: number;
  /** Counts sync messages so clients can drop out-of-order ones. */
  seq: number;
}

export interface RoomDeps {
  now: number;
  rng: () => number;
}

export interface IdSource {
  newId(): string;
  newToken(): string;
}

export type RemovedReason = "kicked" | "left" | "disconnected" | "closed";

/** What a room change produced. The shell turns this into socket messages. */
export interface Outcome {
  events: PublicEvent[];
  removed: Array<{ playerId: string; reason: RemovedReason }>;
  /** The room is gone and its storage should be deleted. */
  closed: boolean;
  /** An error for the sender only. Nothing changed. */
  error?: { code: string; message: string };
  /** True when room data changed and must be saved and broadcast. */
  changed: boolean;
}

function newOutcome(): Outcome {
  return { events: [], removed: [], closed: false, changed: false };
}

function fail(code: string, message: string): Outcome {
  return { ...newOutcome(), error: { code, message } };
}

// ---------------------------------------------------------------------------
// Create and join (HTTP)
// ---------------------------------------------------------------------------

export function createRoom(
  input: { pin: string; game: GameId; maxPlayers: number; name: string },
  ids: IdSource,
  now: number,
): { room: RoomData; player: RoomPlayer } {
  const owner: RoomPlayer = {
    id: ids.newId(),
    name: input.name,
    token: ids.newToken(),
    joinedAt: now,
    connected: false,
    away: false,
    missedTurns: 0,
    disconnectedAt: now,
  };

  const room: RoomData = {
    pin: input.pin,
    game: input.game,
    maxPlayers: input.maxPlayers,
    ownerId: owner.id,
    players: [owner],
    createdAt: now,
    lastActivityAt: now,
    phase: "lobby",
    settings: { ...DEFAULT_SETTINGS },
    emptySince: now,
    seq: 0,
  };

  return { room, player: owner };
}

export function joinRoom(
  room: RoomData,
  rawName: unknown,
  ids: IdSource,
  now: number,
): { player: RoomPlayer } | { error: string; status: number } {
  if (room.phase !== "lobby") {
    return { error: "This game has already started.", status: 409 };
  }

  const cleaned = cleanPlayerName(rawName);
  if ("error" in cleaned) return { error: cleaned.error, status: 400 };

  const wanted = cleaned.name.toLocaleLowerCase();
  if (room.players.some((player) => player.name.toLocaleLowerCase() === wanted)) {
    return { error: "That name is already being used in this room.", status: 409 };
  }

  if (room.players.length >= room.maxPlayers) {
    return { error: "This room is full.", status: 409 };
  }

  const player: RoomPlayer = {
    id: ids.newId(),
    name: cleaned.name,
    token: ids.newToken(),
    joinedAt: now,
    connected: false,
    away: false,
    missedTurns: 0,
    disconnectedAt: now,
  };

  room.players.push(player);
  room.lastActivityAt = now;
  return { player };
}

export function authenticate(
  room: RoomData,
  playerId: string,
  token: string,
): RoomPlayer | null {
  const player = room.players.find((candidate) => candidate.id === playerId);
  if (!player || player.token.length !== token.length) return null;

  // Compare every character so timing does not reveal a partial match.
  let difference = 0;
  for (let index = 0; index < token.length; index += 1) {
    difference |= player.token.charCodeAt(index) ^ token.charCodeAt(index);
  }

  return difference === 0 ? player : null;
}

// ---------------------------------------------------------------------------
// Game adapter: one place that knows the three engines
// ---------------------------------------------------------------------------

type EngineResult = { state: unknown; events: GameEvent[] } | { error: string };

function actorIds(game: GameState): string[] {
  if (game.kind === "kit") {
    const module = kitModule(game.gameId);
    return module ? kitActors(module, game.state) : [];
  }

  const playerId = currentPlayerId(game);
  return playerId ? [playerId] : [];
}

function currentPlayerId(game: Exclude<GameState, { kind: "kit" }>): string | undefined {
  if (game.kind === "poker") {
    return game.state.street === "showdown" ? undefined : game.state.pendingPlayerIds[0];
  }

  if (game.kind === "colorCards") {
    if (game.state.roundWinnerId || game.state.matchWinnerId) return undefined;
  } else if (game.state.winnerId) {
    return undefined;
  }

  return game.state.players[game.state.currentPlayerIndex]?.id;
}

/** Seats that still take turns in the match. */
function seatedPlayerIds(room: RoomData, game: GameState): string[] {
  if (game.kind === "kit") return room.players.map((player) => player.id);

  if (game.kind === "poker") {
    return game.state.players
      .filter(
        (player) =>
          !game.state.leftPlayerIds?.includes(player.id) &&
          (player.chips > 0 || player.status === "active" || player.status === "allIn"),
      )
      .map((player) => player.id);
  }

  return game.state.players
    .filter((player) => player.status === "active")
    .map((player) => player.id);
}

function commit(room: RoomData, result: EngineResult, out: Outcome): boolean {
  if ("error" in result) return false;
  (room.match as { state: unknown }).state = result.state;
  out.events.push(...result.events.map(toPublicEvent));
  out.changed = true;
  return true;
}

/** Events go to everyone, so anything private is stripped here. */
function toPublicEvent(event: GameEvent): PublicEvent {
  if (event.type === "cardDrawn") {
    return { type: "cardDrawn", playerId: event.playerId };
  }

  return { ...event };
}

function kitAutoResult(game: Extract<GameState, { kind: "kit" }>, playerId: string, rng: () => number): EngineResult {
  const module = kitModule(game.gameId);
  return module ? kitAuto(module, game.state, playerId, rng) : { error: "Unknown game." };
}

function timeoutResult(game: GameState, playerId: string, rng: () => number): EngineResult {
  if (game.kind === "kit") return kitAutoResult(game, playerId, rng);

  if (game.kind === "colorCards") {
    return applyColorCardsAction(game.state, playerId, timeoutActionForColorCards(), rng);
  }

  if (game.kind === "colorAction") {
    return applyActionModeAction(game.state, playerId, timeoutActionForActionMode(), rng);
  }

  return applyPokerAction(game.state, playerId, timeoutActionForPoker(game.state, playerId));
}

/** Away players are passed over: no draw in Color Cards, check or fold in Poker. */
function awayResult(game: GameState, playerId: string, rng: () => number): EngineResult {
  if (game.kind === "kit") return kitAutoResult(game, playerId, rng);
  if (game.kind === "colorCards") return skipColorCardsTurn(game.state, playerId);
  if (game.kind === "colorAction") return skipActionModeTurn(game.state, playerId);
  return applyPokerAction(game.state, playerId, timeoutActionForPoker(game.state, playerId));
}

function leaveResult(room: RoomData, playerId: string, rng: () => number): EngineResult {
  const game = room.match!;

  if (game.kind === "kit") {
    const module = kitModule(game.gameId);
    if (module?.leave) return kitLeave(module, game.state, playerId, rng);
    room.ghostIds = [...(room.ghostIds ?? []), playerId];
    return { state: game.state, events: [] };
  }

  if (game.kind === "poker") return playerLeavesPokerGame(game.state, playerId);
  if (game.kind === "colorAction") return playerLeavesActionModeGame(game.state, playerId);

  return game.state.roundWinnerId
    ? playerLeavesColorCardsBetweenRounds(game.state, playerId)
    : playerLeavesColorCardsGame(game.state, playerId);
}

export function viewForPlayer(room: RoomData, playerId: string): GameView | null {
  const game = room.match;
  if (!game || room.phase === "lobby") return null;

  try {
    if (game.kind === "kit") {
      const module = kitModule(game.gameId);
      return module ? kitView(module, game.state, playerId) : null;
    }
    if (game.kind === "colorCards") return viewForColorCards(game.state, playerId);
    if (game.kind === "colorAction") return viewForActionMode(game.state, playerId);
    return viewForPoker(game.state, playerId);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Phase and turn handling
// ---------------------------------------------------------------------------

function clearTurn(room: RoomData): void {
  room.turnKey = undefined;
  room.turnPlayerId = undefined;
  room.turnActors = undefined;
  room.turnDeadline = undefined;
}

function finishMatch(room: RoomData, winnerIds: string[], now: number, out: Outcome): void {
  room.phase = "finished";
  room.matchWinnerIds = winnerIds;
  room.finishedAt = now;
  room.nextRoundAt = undefined;
  room.paused = false;
  clearTurn(room);
  out.events.push({ type: "matchEnded", winnerIds });
  out.changed = true;
}

function endRound(room: RoomData, now: number, delay: number, out: Outcome): void {
  room.phase = "roundEnd";
  room.nextRoundAt = now + delay;
  room.paused = false;
  clearTurn(room);
  out.changed = true;
}

/** Moves a playing room to roundEnd or finished when the engine says so. */
function updatePhase(room: RoomData, now: number, out: Outcome): void {
  const game = room.match;
  if (!game || (room.phase !== "playing" && room.phase !== "roundEnd")) return;

  if (game.kind === "kit") {
    const module = kitModule(game.gameId);
    const status = module ? kitStatus(module, game.state) : undefined;

    if (status?.phase === "finished") {
      finishMatch(room, status.winnerIds, now, out);
    } else if (status?.phase === "roundEnd" && room.phase === "playing") {
      endRound(room, now, status.delayMs, out);
    }
  } else if (game.kind === "colorCards") {
    const state = game.state;
    const active = state.players.filter((player) => player.status === "active");

    if (state.matchWinnerId) {
      finishMatch(room, [state.matchWinnerId], now, out);
    } else if (state.roundWinnerId && active.length < 2) {
      finishMatch(room, active.map((player) => player.id), now, out);
    } else if (state.roundWinnerId && room.phase === "playing") {
      endRound(room, now, COLOR_NEXT_ROUND_MS, out);
    }
  } else if (game.kind === "colorAction") {
    if (game.state.winnerId) finishMatch(room, [game.state.winnerId], now, out);
  } else if (game.state.street === "showdown") {
    const state = game.state;
    const winners = pokerMatchWinnerIds(state);
    const limitReached =
      room.settings.pokerFormat === "handLimit" &&
      state.handsCompleted + 1 >= room.settings.handLimit;

    if (winners) {
      finishMatch(room, winners, now, out);
    } else if (limitReached) {
      finishMatch(room, pokerChipLeaderIds(state), now, out);
    } else if (room.phase === "playing") {
      endRound(room, now, POKER_NEXT_HAND_MS, out);
    }
  }
}

/**
 * Runs after every change. Settles the phase, passes over away players and
 * starts the turn timer for whoever is up next.
 */
function advance(room: RoomData, deps: RoomDeps, out: Outcome): void {
  for (let guard = 0; guard < 600; guard += 1) {
    updatePhase(room, deps.now, out);

    const game = room.match;
    if (!game || room.phase !== "playing") return;

    const actors = actorIds(game);
    if (actors.length === 0) return;

    const someonePresent = seatedPlayerIds(room, game).some((id) =>
      room.players.some((candidate) => candidate.id === id && !candidate.away),
    );

    if (!someonePresent) {
      // Everyone is away. Wait instead of spinning through skipped turns.
      if (!room.paused) out.changed = true;
      room.paused = true;
      clearTurn(room);
      return;
    }

    room.paused = false;

    // Seats nobody is sitting at, and away players, are played for them.
    const absent = actors.find((id) => {
      const player = room.players.find((candidate) => candidate.id === id);
      return !player || player.away;
    });

    if (absent) {
      if (!commit(room, awayResult(game, absent, deps.rng), out)) return;
      continue;
    }

    const stateId = game.state.gameStateId;

    if (room.turnKey !== stateId) {
      // While several players choose at once, one of them finishing does not restart the clock.
      const sameStage =
        actors.length > 0 &&
        (room.turnActors?.length ?? 0) > 1 &&
        room.turnDeadline !== undefined &&
        actors.every((id) => room.turnActors!.includes(id));

      room.turnKey = stateId;
      room.turnPlayerId = actors[0];
      room.turnActors = actors;
      if (!sameStage) {
        room.turnDeadline =
          room.settings.turnTimerSeconds > 0
            ? deps.now + room.settings.turnTimerSeconds * 1000
            : undefined;
      }
      out.changed = true;
    }

    return;
  }
}

function startNextRound(room: RoomData, deps: RoomDeps, out: Outcome): void {
  const game = room.match;
  if (!game || room.phase !== "roundEnd") return;

  if (game.kind === "kit") {
    const module = kitModule(game.gameId);
    if (!module || !commit(room, kitNextRound(module, game.state, deps.rng), out)) return;
  } else if (game.kind === "colorCards") {
    game.state = startNextColorCardsRound(game.state, deps.rng);
    out.events.push({ type: "roundStarted", roundNumber: game.state.roundNumber });
  } else if (game.kind === "poker") {
    game.state = startNextPokerHand(game.state, deps.rng);
    out.events.push({
      type: "handStarted",
      handNumber: game.state.handsCompleted + 1,
      smallBlind: game.state.smallBlind,
      bigBlind: game.state.bigBlind,
    });
  }

  room.phase = "playing";
  room.nextRoundAt = undefined;
  clearTurn(room);
  out.changed = true;
  advance(room, deps, out);
}

// ---------------------------------------------------------------------------
// Presence
// ---------------------------------------------------------------------------

function transferOwner(room: RoomData, out: Outcome): void {
  const candidates = [...room.players]
    .filter((player) => player.id !== room.ownerId)
    .sort((a, b) => a.joinedAt - b.joinedAt);
  const next = candidates.find((player) => player.connected);

  if (!next) return;

  room.ownerId = next.id;
  out.events.push({ type: "ownerChanged", playerId: next.id });
  out.changed = true;
}

function updateEmptySince(room: RoomData, now: number): void {
  const anyone = room.players.some((player) => player.connected);
  if (anyone) room.emptySince = undefined;
  else if (room.emptySince === undefined) room.emptySince = now;
}

function removePlayer(
  room: RoomData,
  playerId: string,
  reason: RemovedReason,
  deps: RoomDeps,
  out: Outcome,
): void {
  const index = room.players.findIndex((player) => player.id === playerId);
  if (index < 0) return;

  if (room.match && (room.phase === "playing" || room.phase === "roundEnd")) {
    commit(room, leaveResult(room, playerId, deps.rng), out);
  }

  const [player] = room.players.splice(index, 1);
  out.removed.push({ playerId, reason });
  out.events.push({ type: "playerLeftRoom", playerId, name: player.name, reason });
  out.changed = true;

  if (room.players.length === 0) {
    out.closed = true;
    return;
  }

  if (room.ownerId === playerId) {
    transferOwner(room, out);
    // Nobody is connected right now: hand it to the longest-present player.
    if (room.ownerId === playerId) {
      room.ownerId = [...room.players].sort((a, b) => a.joinedAt - b.joinedAt)[0].id;
    }
  }

  if (room.turnPlayerId === playerId) clearTurn(room);
  updateEmptySince(room, deps.now);

  // A kit match cannot go on once too few people are left at the table.
  if (
    room.match?.kind === "kit" &&
    (room.phase === "playing" || room.phase === "roundEnd") &&
    room.players.length < Math.min(gameInfo(room.game)?.min ?? 2, 2)
  ) {
    finishMatch(room, room.players.map((candidate) => candidate.id), deps.now, out);
  }

  advance(room, deps, out);
}

export function playerConnected(room: RoomData, playerId: string, deps: RoomDeps): Outcome {
  const out = newOutcome();
  const player = room.players.find((candidate) => candidate.id === playerId);
  if (!player) return out;

  const wasAway = player.away;
  player.connected = true;
  player.disconnectedAt = undefined;
  player.away = false;
  player.missedTurns = 0;
  room.lastActivityAt = deps.now;
  updateEmptySince(room, deps.now);
  out.changed = true;
  if (wasAway) out.events.push({ type: "playerBack", playerId });

  // An owner who never connected, or a room with no connected owner.
  const owner = room.players.find((candidate) => candidate.id === room.ownerId);
  if (!owner) room.ownerId = player.id;

  advance(room, deps, out);
  return out;
}

export function playerDisconnected(room: RoomData, playerId: string, deps: RoomDeps): Outcome {
  const out = newOutcome();
  const player = room.players.find((candidate) => candidate.id === playerId);
  if (!player || !player.connected) return out;

  player.connected = false;
  player.disconnectedAt = deps.now;
  updateEmptySince(room, deps.now);
  out.changed = true;
  return out;
}

// ---------------------------------------------------------------------------
// Client messages
// ---------------------------------------------------------------------------

function startGame(room: RoomData, deps: RoomDeps, out: Outcome): Outcome {
  const info = gameInfo(room.game);
  const needed = info?.min ?? 2;

  if (room.players.length < needed) {
    return fail(
      "notEnoughPlayers",
      needed === 1 ? "Nobody is here to play." : `${info?.name ?? "This game"} needs ${needed === info?.max ? "exactly" : "at least"} ${needed} players.`,
    );
  }
  if (info && room.players.length > info.max) {
    return fail("tooManyPlayers", `${info.name} takes at most ${info.max} players.`);
  }

  const seats = room.players.map((player) => ({ id: player.id, name: player.name }));
  room.ghostIds = undefined;
  const module = info?.engine === "kit" ? kitModule(room.game) : undefined;

  if (info?.engine === "kit") {
    if (!module) return fail("unknownGame", "That game is not available yet.");
    const options = { ...defaultOptions(room.game), ...(room.settings.gameOptions ?? {}) };
    const created = kitCreate(module, seats, options, deps.rng);
    room.match = { kind: "kit", gameId: room.game, state: created.state };
    out.events.push(...created.events.map(toPublicEvent));
  } else if (room.game === "poker") {
    room.match = {
      kind: "poker",
      state: createPokerGame(
        {
          players: seats,
          startingChips: room.settings.startingChips,
          smallBlind: room.settings.smallBlind,
          bigBlind: room.settings.smallBlind * 2,
          buttonIndex: Math.floor(deps.rng() * seats.length),
        },
        deps.rng,
      ),
    };
  } else if (room.settings.colorMode === "action") {
    room.match = {
      kind: "colorAction",
      state: createActionModeGame(
        { players: seats, stacking: room.settings.stacking },
        deps.rng,
      ),
    };
  } else {
    room.match = {
      kind: "colorCards",
      state: createColorCardsGame(
        { players: seats, targetScore: room.settings.targetScore },
        deps.rng,
      ),
    };
  }

  for (const player of room.players) {
    player.away = false;
    player.missedTurns = 0;
  }

  room.phase = "playing";
  room.matchWinnerIds = undefined;
  room.finishedAt = undefined;
  room.nextRoundAt = undefined;
  room.paused = false;
  clearTurn(room);
  out.events.push({ type: "gameStarted", kind: room.match.kind });
  out.changed = true;
  advance(room, deps, out);
  return out;
}

function gameAction(
  room: RoomData,
  playerId: string,
  message: Extract<ClientMessage, { type: "playCard" | "drawCard" | "endTurn" | "poker" | "kit" }>,
  deps: RoomDeps,
  out: Outcome,
): Outcome {
  const game = room.match;

  if (!game || room.phase !== "playing") {
    return fail("noGame", "There is no turn to play right now.");
  }

  if (message.gameStateId !== undefined && message.gameStateId !== game.state.gameStateId) {
    return fail("stale", "The table changed. Try again.");
  }

  let result: EngineResult;

  if (message.type === "kit" || game.kind === "kit") {
    const module = game.kind === "kit" ? kitModule(game.gameId) : undefined;
    if (message.type !== "kit" || game.kind !== "kit" || !module) {
      return fail("wrongGame", "That action is not part of this game.");
    }
    result = kitAct(
      module,
      game.state,
      playerId,
      { action: message.action, cards: message.cards, value: message.value },
      deps.rng,
    );
  } else if (message.type === "poker") {
    if (game.kind !== "poker") return fail("wrongGame", "That action is not part of this game.");
    result = applyPokerAction(
      game.state,
      playerId,
      message.action === "raise"
        ? { type: "raise", amount: message.amount ?? 0 }
        : { type: message.action },
    );
  } else if (game.kind === "colorCards") {
    if (message.type === "playCard" && message.declaredColor) {
      return fail("illegal", "Choose a suit, not a color.");
    }
    result = applyColorCardsAction(
      game.state,
      playerId,
      message.type === "playCard"
        ? { type: "playCard", cardId: message.cardId, declaredSuit: message.declaredSuit }
        : { type: message.type },
      deps.rng,
    );
  } else if (game.kind === "colorAction") {
    if (message.type === "playCard" && message.declaredSuit) {
      return fail("illegal", "Choose a color, not a suit.");
    }
    result = applyActionModeAction(
      game.state,
      playerId,
      message.type === "playCard"
        ? { type: "playCard", cardId: message.cardId, declaredColor: message.declaredColor }
        : { type: message.type },
      deps.rng,
    );
  } else {
    return fail("wrongGame", "That action is not part of this game.");
  }

  if ("error" in result) return fail("illegal", result.error);

  commit(room, result, out);
  const player = room.players.find((candidate) => candidate.id === playerId);
  if (player) player.missedTurns = 0;
  advance(room, deps, out);
  return out;
}

export function handleMessage(
  room: RoomData,
  playerId: string,
  message: ClientMessage,
  deps: RoomDeps,
): Outcome {
  const out = newOutcome();
  const player = room.players.find((candidate) => candidate.id === playerId);
  if (!player) return fail("notInRoom", "You are no longer in this room.");

  room.lastActivityAt = deps.now;
  const isOwner = room.ownerId === playerId;

  // Any message from an away player brings them back.
  if (player.away && message.type !== "leave" && message.type !== "ping") {
    player.away = false;
    player.missedTurns = 0;
    out.events.push({ type: "playerBack", playerId });
    out.changed = true;
  }

  switch (message.type) {
    case "authenticate":
    case "ping":
      return out;

    case "imBack":
      advance(room, deps, out);
      return out;

    case "updateSettings": {
      if (!isOwner) return fail("notOwner", "Only the room owner can change settings.");
      if (room.phase !== "lobby") return fail("started", "Settings are locked once the game starts.");

      if (message.maxPlayers !== undefined) {
        if (message.maxPlayers < room.players.length) {
          return fail("tooSmall", "There are already more players than that in the room.");
        }
        const info = gameInfo(room.game);
        if (info && (message.maxPlayers < info.min || message.maxPlayers > info.max)) {
          return fail("badSize", info.min === info.max ? `${info.name} is played by exactly ${info.min}.` : `${info.name} takes ${info.min} to ${info.max} players.`);
        }
        room.maxPlayers = message.maxPlayers;
      }

      const patch = { ...message.settings };

      if (patch.gameOptions) {
        const options = checkOptions(room.game, patch.gameOptions);
        if (!options) return fail("badSettings", "Those options are not available for this game.");
        patch.gameOptions = { ...(room.settings.gameOptions ?? {}), ...options };
      }

      room.settings = { ...room.settings, ...patch };
      out.changed = true;
      return out;
    }

    case "kick": {
      if (!isOwner) return fail("notOwner", "Only the room owner can remove players.");
      if (room.phase !== "lobby") return fail("started", "Players can only be removed in the lobby.");
      if (message.playerId === playerId) return fail("self", "Use Leave to leave the room.");
      if (!room.players.some((candidate) => candidate.id === message.playerId)) {
        return fail("unknownPlayer", "That player is not in the room.");
      }
      removePlayer(room, message.playerId, "kicked", deps, out);
      return out;
    }

    case "startGame":
      if (!isOwner) return fail("notOwner", "Only the room owner can start the game.");
      if (room.phase !== "lobby") return fail("started", "This game has already started.");
      return startGame(room, deps, out);

    case "nextRound":
      if (!isOwner) return fail("notOwner", "Only the room owner can start the next round.");
      if (room.phase !== "roundEnd") return fail("noRound", "There is no round to start.");
      startNextRound(room, deps, out);
      return out;

    case "playAgain":
      if (!isOwner) return fail("notOwner", "Only the room owner can open the lobby again.");
      if (room.phase !== "finished") return fail("notFinished", "The match is still being played.");
      room.phase = "lobby";
      room.match = undefined;
      room.matchWinnerIds = undefined;
      room.finishedAt = undefined;
      room.paused = false;
      room.ghostIds = undefined;
      clearTurn(room);
      for (const candidate of room.players) {
        candidate.away = false;
        candidate.missedTurns = 0;
      }
      out.events.push({ type: "backToLobby" });
      out.changed = true;
      return out;

    case "leave":
      removePlayer(room, playerId, "left", deps, out);
      return out;

    case "playCard":
    case "drawCard":
    case "endTurn":
    case "poker":
    case "kit": {
      const result = gameAction(room, playerId, message, deps, out);
      // Coming back from away is kept even when the action itself was refused.
      if (result.error && out.changed) {
        advance(room, deps, out);
        return { ...out, error: result.error };
      }
      return result;
    }
  }
}

// ---------------------------------------------------------------------------
// Timers
// ---------------------------------------------------------------------------

/** Runs everything that is due at `deps.now`. Called from the alarm. */
export function tick(room: RoomData, deps: RoomDeps): Outcome {
  const out = newOutcome();
  const now = deps.now;

  // Turn timer.
  if (
    room.phase === "playing" &&
    room.match &&
    room.turnDeadline !== undefined &&
    now >= room.turnDeadline
  ) {
    const waitingFor = room.turnActors ?? (room.turnPlayerId ? [room.turnPlayerId] : []);

    for (const playerId of waitingFor) {
      if (room.phase !== "playing" || !actorIds(room.match).includes(playerId)) continue;
      const player = room.players.find((candidate) => candidate.id === playerId);
      if (!commit(room, timeoutResult(room.match, playerId, deps.rng), out)) continue;
      out.events.push({ type: "playerTimedOut", playerId });

      if (player) {
        player.missedTurns += 1;

        if (player.missedTurns >= MISSED_TURNS_BEFORE_AWAY && !player.away) {
          player.away = true;
          out.events.push({ type: "playerAway", playerId });
        }
      }
    }

    clearTurn(room);
    out.changed = true;
    advance(room, deps, out);
  }

  // Next round or hand starts by itself.
  if (room.phase === "roundEnd" && room.nextRoundAt !== undefined && now >= room.nextRoundAt) {
    startNextRound(room, deps, out);
  }

  // Players who stayed disconnected past the grace period lose their seat.
  const grace = room.phase === "lobby" ? LOBBY_DISCONNECT_GRACE_MS : GAME_DISCONNECT_GRACE_MS;

  for (const player of [...room.players]) {
    if (out.closed) break;
    if (
      !player.connected &&
      player.disconnectedAt !== undefined &&
      now - player.disconnectedAt >= grace &&
      room.players.some((candidate) => candidate.connected)
    ) {
      removePlayer(room, player.id, "disconnected", deps, out);
    }
  }

  // An owner who has been gone for a while hands over the room.
  const owner = room.players.find((player) => player.id === room.ownerId);

  if (
    !out.closed &&
    owner &&
    !owner.connected &&
    owner.disconnectedAt !== undefined &&
    now - owner.disconnectedAt >= OWNER_TRANSFER_GRACE_MS
  ) {
    transferOwner(room, out);
  }

  // Expiry.
  if (!out.closed) {
    const empty = room.emptySince !== undefined && now - room.emptySince >= EMPTY_ROOM_TTL_MS;
    const finished = room.finishedAt !== undefined && now - room.finishedAt >= FINISHED_ROOM_TTL_MS;
    const idle = now - room.lastActivityAt >= IDLE_ROOM_TTL_MS;

    if (empty || finished || idle) {
      for (const player of room.players) {
        out.removed.push({ playerId: player.id, reason: "closed" });
      }
      out.closed = true;
      out.changed = true;
    }
  }

  return out;
}

/** The next moment `tick` has work to do, or undefined. */
export function nextAlarm(room: RoomData): number | undefined {
  const times: number[] = [room.lastActivityAt + IDLE_ROOM_TTL_MS];

  if (room.phase === "playing" && room.turnDeadline !== undefined) times.push(room.turnDeadline);
  if (room.phase === "roundEnd" && room.nextRoundAt !== undefined) times.push(room.nextRoundAt);
  if (room.emptySince !== undefined) times.push(room.emptySince + EMPTY_ROOM_TTL_MS);
  if (room.finishedAt !== undefined) times.push(room.finishedAt + FINISHED_ROOM_TTL_MS);

  const grace = room.phase === "lobby" ? LOBBY_DISCONNECT_GRACE_MS : GAME_DISCONNECT_GRACE_MS;
  const anyoneConnected = room.players.some((player) => player.connected);

  for (const player of room.players) {
    if (player.connected || player.disconnectedAt === undefined) continue;
    if (anyoneConnected) times.push(player.disconnectedAt + grace);
    if (player.id === room.ownerId && anyoneConnected) {
      times.push(player.disconnectedAt + OWNER_TRANSFER_GRACE_MS);
    }
  }

  return Math.min(...times);
}

// ---------------------------------------------------------------------------
// What clients see
// ---------------------------------------------------------------------------

export function publicRoom(room: RoomData, now: number): PublicRoom {
  return {
    pin: room.pin,
    game: room.game,
    maxPlayers: room.maxPlayers,
    ownerId: room.ownerId,
    players: room.players.map((player) => ({
      id: player.id,
      name: player.name,
      joinedAt: player.joinedAt,
      presence: player.away ? "away" : player.connected ? "active" : "disconnected",
    })),
    createdAt: room.createdAt,
    phase: room.phase,
    settings: { ...room.settings },
    turn:
      room.phase === "playing" && room.turnPlayerId
        ? {
            playerId: room.turnPlayerId,
            playerIds: room.turnActors,
            deadline: room.turnDeadline,
            seconds: room.settings.turnTimerSeconds,
          }
        : undefined,
    nextRoundAt: room.phase === "roundEnd" ? room.nextRoundAt : undefined,
    matchWinnerIds: room.matchWinnerIds,
    paused: room.paused || undefined,
    serverNow: now,
  };
}
