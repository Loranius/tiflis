/*
 * How many working shifts a person still has in a payout half (1–14 or 15–end)
 * by the schedule. A working shift is any assigned code except Х (вихідний)
 * and О (відпустка); an empty cell is not counted. Today counts while its cash
 * is not entered yet: once it is, the shift is done.
 *
 * Self-contained on purpose: the node:test suite imports it directly.
 */

export interface ScheduleCell {
  user_id: string;
  date: string;
  shift: string | null;
}

const OFF_CODES = new Set(['Х', 'О']);

export function isWorkingShift(code: string | null | undefined): boolean {
  const value = (code || '').trim();
  return value !== '' && !OFF_CODES.has(value);
}

/**
 * @param cells    schedule entries of the month (any people)
 * @param userId   whose shifts to count (legacy user id)
 * @param today    «YYYY-MM-DD», Kyiv date
 * @param toDate   last date of the half, «YYYY-MM-DD», inclusive
 * @param todayDone true when today's cash is already entered
 */
export function remainingShifts(
  cells: readonly ScheduleCell[],
  userId: string,
  today: string,
  toDate: string,
  todayDone: boolean,
): number {
  return cells.filter((cell) => (
    cell.user_id === userId
    && cell.date <= toDate
    && (cell.date > today || (cell.date === today && !todayDone))
    && isWorkingShift(cell.shift)
  )).length;
}
