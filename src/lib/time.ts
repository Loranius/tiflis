export const KYIV_TIME_ZONE = 'Europe/Kyiv';

const kyivDatePartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: KYIV_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function datePart(parts: Intl.DateTimeFormatPart[], type: 'year' | 'month' | 'day'): string {
  const value = parts.find((part) => part.type === type)?.value;
  if (!value) throw new Error(`Не вдалося визначити ${type} для часового поясу ${KYIV_TIME_ZONE}.`);
  return value;
}

function parseDateKey(value: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error(`Некоректна дата: ${value}`);

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day, 12));

  if (
    probe.getUTCFullYear() !== year
    || probe.getUTCMonth() !== month - 1
    || probe.getUTCDate() !== day
  ) {
    throw new Error(`Некоректна дата: ${value}`);
  }

  return { year, month, day };
}

export function getKyivDateKey(date = new Date()): string {
  const parts = kyivDatePartsFormatter.formatToParts(date);
  return `${datePart(parts, 'year')}-${datePart(parts, 'month')}-${datePart(parts, 'day')}`;
}

export function addDaysToDateKey(value: string, amount: number): string {
  const { year, month, day } = parseDateKey(value);
  const result = new Date(Date.UTC(year, month - 1, day + amount, 12));
  const resultYear = result.getUTCFullYear();
  const resultMonth = String(result.getUTCMonth() + 1).padStart(2, '0');
  const resultDay = String(result.getUTCDate()).padStart(2, '0');
  return `${resultYear}-${resultMonth}-${resultDay}`;
}

export function dateKeyToStableDate(value: string): Date {
  const { year, month, day } = parseDateKey(value);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

export function formatKyivDateKey(
  value: string,
  options: Intl.DateTimeFormatOptions,
  locale = 'uk-UA',
): string {
  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: KYIV_TIME_ZONE,
  }).format(dateKeyToStableDate(value));
}

/** «вівторок, 9 грудня» (з роком — «… 2026 р.») за київським часом. */
export function formatKyivLongDate(value: string, withYear = false): string {
  return formatKyivDateKey(value, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(withYear ? { year: 'numeric' as const } : {}),
  });
}

/** Момент часу коротко: «9 груд., 14:05» за київським часом; «—» для порожнього чи хибного. */
export function formatKyivMoment(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('uk-UA', {
    timeZone: KYIV_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function isKyivWeekday(value: string, weekday: number): boolean {
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
    throw new Error(`Некоректний день тижня: ${weekday}`);
  }
  return dateKeyToStableDate(value).getUTCDay() === weekday;
}

export function millisecondsUntilNextKyivDay(now = new Date()): number {
  const currentKey = getKyivDateKey(now);
  const start = now.getTime();
  let lowerBound = start;
  let upperBound = start + (36 * 60 * 60 * 1000);

  if (getKyivDateKey(new Date(upperBound)) === currentKey) {
    upperBound = start + (48 * 60 * 60 * 1000);
  }

  while (upperBound - lowerBound > 1000) {
    const midpoint = Math.floor((lowerBound + upperBound) / 2);
    if (getKyivDateKey(new Date(midpoint)) === currentKey) lowerBound = midpoint;
    else upperBound = midpoint;
  }

  return Math.max(1000, upperBound - start + 250);
}
