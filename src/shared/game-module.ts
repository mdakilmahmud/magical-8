import type { ActionResult, GameEvent } from "./types";

export interface GameModule<Config, State, Action, PlayerView> {
  createGame(config: Config, rng: () => number): State;

  applyAction(
    state: State,
    playerId: string,
    action: Action,
    rng: () => number,
  ): ActionResult<State> | { error: string };

  viewFor(state: State, playerId: string): PlayerView;

  legalActions(state: State, playerId: string): Action[];

  timeoutAction(state: State, playerId: string): Action;

  /** Optional convenience type for game-specific event lists. */
  readonly eventType?: GameEvent["type"];
}
