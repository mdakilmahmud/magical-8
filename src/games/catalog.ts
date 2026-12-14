/**
 * Every game the app offers: names, player counts and lobby options.
 * Pure data, shared by the client and the server.
 */
export interface GameOptionChoice {
  value: string | number;
  label: string;
}

export interface GameOption {
  key: string;
  label: string;
  choices: GameOptionChoice[];
  default: string | number;
}

export type GameGroup = "Trick-taking" | "Betting" | "Rummy" | "Shedding" | "Family";

export interface GameInfo {
  id: string;
  name: string;
  tagline: string;
  group: GameGroup;
  min: number;
  max: number;
  /** "classic" games have their own engine wiring and table screens. */
  engine: "classic" | "kit";
  options: GameOption[];
  /** Shown in the lobby, for example how partners are seated. */
  lobbyNote?: string;
  chips?: boolean;
}

const rounds = (label: string, values: number[], def: number): GameOption => ({
  key: "rounds",
  label,
  choices: values.map((value) => ({ value, label: String(value) })),
  default: def,
});

const target = (label: string, values: number[], def: number): GameOption => ({
  key: "target",
  label,
  choices: values.map((value) => ({ value, label: String(value) })),
  default: def,
});

const chips = (values: number[], def: number): GameOption => ({
  key: "chips",
  label: "Starting chips",
  choices: values.map((value) => ({ value, label: value.toLocaleString("en-US") })),
  default: def,
});

const stakes = (label: string): GameOption => ({
  key: "blind",
  label,
  choices: [10, 20, 50].map((value) => ({ value, label: String(value) })),
  default: 20,
});

const PARTNERS = "Partners sit across from each other: the 1st and 3rd players to join play the 2nd and 4th.";

export const GAMES = [
  { id: "poker", name: "Texas Hold’em", tagline: "Read the table. Play your hand.", group: "Betting", min: 2, max: 8, engine: "classic", options: [], chips: true },
  { id: "uno", name: "Color Cards", tagline: "Match the color, number, or symbol. Change the color with a wild card.", group: "Shedding", min: 2, max: 8, engine: "kit", options: [target("Play to", [200, 300, 500], 500)] },
  { id: "colorCards", name: "Crazy Eights", tagline: "Match the suit or rank. Eights are wild.", group: "Shedding", min: 2, max: 8, engine: "classic", options: [] },
  { id: "callBridge", name: "Call Bridge", tagline: "Call your tricks. Spades are trump.", group: "Trick-taking", min: 4, max: 4, engine: "kit", options: [rounds("Deals", [3, 5, 10], 5)] },
  { id: "twentyNine", name: "Twenty-Nine", tagline: "Bid, hide the trump, win the points.", group: "Trick-taking", min: 4, max: 4, engine: "kit", options: [target("Play to", [3, 6], 6)], lobbyNote: PARTNERS },
  { id: "hearts", name: "Hearts", tagline: "Dodge the hearts and the queen of spades.", group: "Trick-taking", min: 3, max: 5, engine: "kit", options: [target("Ends at", [50, 100], 100)] },
  { id: "spades", name: "Spades", tagline: "Bid with your partner. Make your tricks.", group: "Trick-taking", min: 4, max: 4, engine: "kit", options: [target("Play to", [200, 300, 500], 500)], lobbyNote: PARTNERS },
  { id: "rummy", name: "Rummy", tagline: "Draw, meld sets and runs, go out first.", group: "Rummy", min: 2, max: 6, engine: "kit", options: [target("Play to", [50, 100, 200], 100)] },
  { id: "teenPatti", name: "Teen Patti", tagline: "Three cards. Blind or seen. Hold your nerve.", group: "Betting", min: 2, max: 8, engine: "kit", options: [chips([500, 1000, 2000, 5000], 1000), { key: "boot", label: "Boot", choices: [5, 10, 20, 50].map((value) => ({ value, label: String(value) })), default: 10 }, rounds("Hands", [10, 20, 30], 20)], chips: true },
  { id: "blackjack", name: "Blackjack", tagline: "Beat the dealer to twenty-one.", group: "Betting", min: 1, max: 7, engine: "kit", options: [chips([500, 1000, 2000], 1000), rounds("Hands", [5, 10, 20], 10)], chips: true },
  { id: "bluff", name: "Bluff", tagline: "Play face down. Lie well. Call the liars.", group: "Shedding", min: 2, max: 8, engine: "kit", options: [] },
  { id: "ginRummy", name: "Gin Rummy", tagline: "Two players. Knock early or go gin.", group: "Rummy", min: 2, max: 2, engine: "kit", options: [target("Play to", [50, 100, 150], 100)] },
  { id: "president", name: "President", tagline: "Shed your cards. Climb from Scum to President.", group: "Shedding", min: 3, max: 7, engine: "kit", options: [rounds("Deals", [3, 5, 10], 5)] },
  { id: "omaha", name: "Omaha Poker", tagline: "Four hole cards. Use exactly two.", group: "Betting", min: 2, max: 8, engine: "kit", options: [chips([500, 1000, 2000, 5000], 1000), stakes("Big blind"), rounds("Hands", [10, 20, 30], 20)], chips: true },
  { id: "fiveCardDraw", name: "Five-Card Draw", tagline: "Five cards, one draw, best hand wins.", group: "Betting", min: 2, max: 6, engine: "kit", options: [chips([500, 1000, 2000, 5000], 1000), stakes("Minimum bet"), rounds("Hands", [10, 20, 30], 20)], chips: true },
  { id: "goFish", name: "Go Fish", tagline: "Ask for cards. Collect books of four.", group: "Family", min: 2, max: 6, engine: "kit", options: [] },
  { id: "oldMaid", name: "Old Maid", tagline: "Pair up your cards. Don’t keep the queen.", group: "Family", min: 2, max: 8, engine: "kit", options: [] },
  { id: "war", name: "War", tagline: "Turn a card. Higher card takes both.", group: "Family", min: 2, max: 2, engine: "kit", options: [{ key: "rounds", label: "Length", choices: [{ value: 0, label: "Until one player has every card" }, { value: 50, label: "50 battles" }, { value: 100, label: "100 battles" }], default: 0 }] },
] as const satisfies readonly GameInfo[];

export type GameId = (typeof GAMES)[number]["id"];

export const GAME_BY_ID: Record<string, GameInfo> = Object.fromEntries(
  GAMES.map((game) => [game.id, game]),
);

export function gameInfo(id: string): GameInfo | undefined {
  return GAME_BY_ID[id];
}

export function isGameId(value: unknown): value is GameId {
  return typeof value === "string" && value in GAME_BY_ID;
}

export function defaultOptions(id: string): Record<string, string | number> {
  const info = GAME_BY_ID[id];
  return Object.fromEntries((info?.options ?? []).map((option) => [option.key, option.default]));
}

/** Keeps only known option keys with allowed values. Returns null when anything is off. */
export function checkOptions(
  id: string,
  patch: Record<string, unknown>,
): Record<string, string | number> | null {
  const info = GAME_BY_ID[id];
  if (!info) return null;
  const clean: Record<string, string | number> = {};

  for (const [key, value] of Object.entries(patch)) {
    const option = info.options.find((candidate) => candidate.key === key);
    if (!option || !option.choices.some((choice) => choice.value === value)) return null;
    clean[key] = value as string | number;
  }

  return clean;
}
