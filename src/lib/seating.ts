import type { CSSProperties } from "react";

/**
 * Where a seat sits on the oval table, as left/top percentages of the table.
 * The viewer sits at the bottom, so other players are spread from the lower
 * left, over the top, to the lower right.
 */
export function aroundTable(index: number, count: number, gap = 55): CSSProperties {
  const span = 360 - gap * 2;
  const angle = ((90 + gap + (span * (index + 0.5)) / Math.max(count, 1)) * Math.PI) / 180;
  return { left: `${50 + Math.cos(angle) * 50}%`, top: `${50 + Math.sin(angle) * 50}%` };
}

/** Every seat evenly around the table, the first at the bottom. */
export function evenlyAround(index: number, count: number): CSSProperties {
  const angle = ((90 + (360 * index) / Math.max(count, 1)) * Math.PI) / 180;
  return { left: `${50 + Math.cos(angle) * 50}%`, top: `${50 + Math.sin(angle) * 50}%` };
}

/** How far a seat in the row above the table drops down its curved edge. */
export function arcSeat(index: number, count: number): CSSProperties {
  const t = count > 1 ? (index / (count - 1)) * 2 - 1 : 0;
  return { "--drop": (t * t).toFixed(3) } as CSSProperties;
}

/** Position of a card in a fanned hand. */
export function fanCard(index: number, count: number): CSSProperties {
  return { "--d": (index - (count - 1) / 2).toFixed(2) } as CSSProperties;
}
