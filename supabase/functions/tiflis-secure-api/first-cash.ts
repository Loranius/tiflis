/* first_cash is what the cash top and the records rank. A worker cannot change
   it after the first save; an admin changing the day's sum is a correction and
   replaces it. A save that keeps the sum (tips or extra only) leaves it alone. */
export function nextFirstCash(
  existing: { cash?: number | string | null; first_cash?: number | string | null } | null,
  cash: number,
  byAdmin: boolean,
): number {
  const first = Number(existing?.first_cash ?? 0);
  if (!(first > 0)) return cash;
  if (byAdmin && Number(existing?.cash ?? 0) !== cash) return cash;
  return first;
}
