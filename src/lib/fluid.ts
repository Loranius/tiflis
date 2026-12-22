/** Pure geometry of the fluid effects (tested by scripts/fluid-motion.test.ts). */

interface Drop {
  /** The bar: its inner width and height. */
  width: number;
  height: number;
  /** The tab at rest: offset from the top, height and width. */
  top: number;
  tall: number;
  rest: number;
  /** The drop's edges right now, measured from the bar's left. */
  left: number;
  right: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The drop as a clip of the gold layer: longer means thinner, by a third at most. */
export function dropClip({ width, height, top, tall, rest, left, right }: Drop): string {
  const from = clamp(Math.min(left, right), 0, width);
  const to = clamp(Math.max(left, right), 0, width);
  const stretch = rest > 0 ? Math.max(0, (to - from) / rest - 1) : 0;
  const squeeze = (tall / 6) * Math.min(1, stretch / 1.5);
  const px = (value: number) => `${Math.max(0, value).toFixed(1)}px`;
  return `inset(${px(top + squeeze)} ${px(width - to)} ${px(height - top - tall + squeeze)} ${px(from)} round 999px)`;
}

/** Degrees a card leans when touched at (px, py), both 0–1 across the card. */
export function tilt(px: number, py: number, max: number): { x: number; y: number } {
  return { x: (0.5 - clamp(py, 0, 1)) * 2 * max, y: (clamp(px, 0, 1) - 0.5) * 2 * max };
}
