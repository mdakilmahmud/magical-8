import type { ActionCard, ActionColor, ActionRuleset } from "./types";

export const ACTION_COLORS: ActionColor[] = ["red", "yellow", "green", "blue"];

const numbers = Array.from({ length: 10 }, (_, value) => ({
  kind: "number" as const,
  value,
  count: 2,
}));

/**
 * Action mode ruleset. Everything mode-specific lives here: deck contents,
 * hand size, the knock-out limit, what each card does and the matching rule.
 */
export const actionRuleset: ActionRuleset = {
  id: "action",
  handSize: 7,
  cardLimit: 25,
  deck: {
    perColor: [
      ...numbers,
      { kind: "block", count: 2 },
      { kind: "flip", count: 2 },
      { kind: "plus2", count: 2 },
      { kind: "freeze", count: 1 },
      { kind: "sweep", count: 1 },
    ],
    wilds: [
      { kind: "wild", count: 4 },
      { kind: "wildPlus4", count: 4 },
      { kind: "wildPlus6", count: 2 },
      { kind: "wildSpin", count: 2 },
    ],
  },
  cardEffects: {
    block: { skip: "next" },
    flip: { reverse: true },
    plus2: { draw: 2 },
    freeze: { skip: "all" },
    sweep: { sweep: true },
    wildPlus4: { draw: 4 },
    wildPlus6: { draw: 6 },
    wildSpin: { spin: true },
  },
  canPlay(card, top, ctx) {
    if (ctx.pendingDraw > 0) {
      const draw = this.cardEffects[card.kind]?.draw;
      if (!draw || ctx.stacking === "off") return false;
      return ctx.stacking === "anyDraw" || draw === ctx.pendingDrawValue;
    }

    if (card.color === "wild") return true;
    if (card.color === ctx.activeColor) return true;
    if (card.kind !== top.kind) return false;
    return card.kind !== "number" || card.value === top.value;
  },
};

export function buildActionDeck(ruleset: ActionRuleset): ActionCard[] {
  const cards: ActionCard[] = [];

  for (const color of ACTION_COLORS) {
    for (const entry of ruleset.deck.perColor) {
      for (let copy = 1; copy <= entry.count; copy += 1) {
        const label = entry.kind === "number" ? `n${entry.value}` : entry.kind;
        cards.push({
          id: `${color}-${label}-${copy}`,
          color,
          kind: entry.kind,
          ...(entry.kind === "number" ? { value: entry.value } : {}),
        });
      }
    }
  }

  for (const entry of ruleset.deck.wilds) {
    for (let copy = 1; copy <= entry.count; copy += 1) {
      cards.push({ id: `${entry.kind}-${copy}`, color: "wild", kind: entry.kind });
    }
  }

  return cards;
}

export function shuffleActionDeck(
  cards: ActionCard[],
  rng: () => number,
): ActionCard[] {
  const shuffled = cards.map((card) => ({ ...card }));

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }

  return shuffled;
}
