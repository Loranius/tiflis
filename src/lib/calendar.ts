/*
 * Month and day helpers shared by the schedule and cash screens. Months are
 * «YYYY-MM» keys, days «YYYY-MM-DD»; dates here are local calendar dates.
 */

export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function parseMonth(value: string): Date {
  const [yearText = '', monthText = ''] = value.split('-');
  return new Date(Number(yearText), Number(monthText) - 1, 1);
}

export function moveMonth(value: string, offset: number): string {
  const date = parseMonth(value);
  date.setMonth(date.getMonth() + offset);
  return monthKey(date);
}

export function dateForDay(month: string, day: number): string {
  return `${month}-${String(day).padStart(2, '0')}`;
}

/** «понеділок, 7 грудня». */
export function formatDay(date: string): string {
  return new Intl.DateTimeFormat('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date(`${date}T12:00:00`));
}

/** Any shift except Х (вихідний) and О (відпустка), and not empty. */
export function isWorkingShift(code: string | null | undefined): boolean {
  const value = code?.trim();
  return Boolean(value && !['Х', 'О'].includes(value));
}
