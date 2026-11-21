import type { GameEvent } from "../../shared/types";
import type { KitAction, KitCtx, KitGameId, KitModule, KitOptions, KitSeat, KitState, KitStatus, KitView } from "./types";

export type KitResult = { state: KitState; events: GameEvent[] } | { error: string };

function context(rng: () => number): { ctx: KitCtx; events: GameEvent[] } {
  const events: GameEvent[] = [];
  return {
    events,
    ctx: {
      rng,
      say(text, sound) {
        events.push(sound ? { type: "note", text, sound } : { type: "note", text });
      },
    },
  };
}

export function kitCreate(
  module: KitModule,
  seats: KitSeat[],
  options: KitOptions,
  rng: () => number,
): { state: KitState; events: GameEvent[] } {
  const { ctx, events } = context(rng);
  return { state: { gameStateId: 1, inner: module.create(seats, options, ctx) }, events };
}

/** Runs one change on a copy, so a refused action leaves the state as it was. */
function change(
  state: KitState,
  rng: () => number,
  run: (inner: unknown, ctx: KitCtx) => string | void,
): KitResult {
  const { ctx, events } = context(rng);
  const inner = structuredClone(state.inner);
  const error = run(inner, ctx);
  if (typeof error === "string") return { error };
  return { state: { gameStateId: state.gameStateId + 1, inner }, events };
}

export function kitAct(
  module: KitModule,
  state: KitState,
  playerId: string,
  action: KitAction,
  rng: () => number,
): KitResult {
  if (!module.actors(state.inner).includes(playerId)) return { error: "It is not your turn." };
  return change(state, rng, (inner, ctx) => module.act(inner, playerId, action, ctx));
}

export function kitAuto(module: KitModule, state: KitState, playerId: string, rng: () => number): KitResult {
  if (!module.actors(state.inner).includes(playerId)) return { error: "It is not their turn." };
  return change(state, rng, (inner, ctx) => module.auto(inner, playerId, ctx));
}

export function kitLeave(module: KitModule, state: KitState, playerId: string, rng: () => number): KitResult {
  return change(state, rng, (inner, ctx) => module.leave?.(inner, playerId, ctx));
}

export function kitNextRound(module: KitModule, state: KitState, rng: () => number): KitResult {
  return change(state, rng, (inner, ctx) => module.nextRound(inner, ctx));
}

export function kitActors(module: KitModule, state: KitState): string[] {
  return module.actors(state.inner);
}

export function kitStatus(module: KitModule, state: KitState): KitStatus {
  return module.status(state.inner);
}

export function kitView(module: KitModule, state: KitState, playerId: string): KitView {
  return { ...module.view(state.inner, playerId), kit: true, game: module.id as KitGameId, gameStateId: state.gameStateId };
}
