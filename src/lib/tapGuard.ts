/**
 * A sheet that opens under the finger must not act on the same gesture:
 * on a phone the second tap of a quick double tap lands on whatever item
 * the sheet slid under the thumb. Destructive items ignore taps for this long:
 * the sheet's whole entrance (420ms, `playDialogEnter`) plus a margin.
 */
export const SHEET_TAP_GUARD_MS = 550;

/** True while a tap still belongs to the gesture that opened the sheet. */
export function isOpeningTap(openedAt: number | null, now: number, guardMs = SHEET_TAP_GUARD_MS): boolean {
  return openedAt !== null && now - openedAt < guardMs;
}
