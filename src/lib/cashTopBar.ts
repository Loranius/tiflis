/**
 * Fill of a cash-top progress bar, in percent of the period leader's cash.
 * The server already sends `relative` rounded to 5% for other people, so the
 * bar never reveals more than the ranking allows. Returns null when there is
 * nothing to draw. A non-zero share keeps a sliver visible so the bar never
 * looks empty for someone who is in the ranking.
 */
export function cashTopBarPercent(relative: number | null | undefined): number | null {
  if (typeof relative !== 'number' || !Number.isFinite(relative)) return null;
  const clamped = Math.max(0, Math.min(100, relative));
  if (clamped === 0) return null;
  return Math.max(4, clamped);
}
