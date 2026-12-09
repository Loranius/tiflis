/* Pure helpers for Управління → Онлайн: who counts as online and how to say
   when someone was last on the portal. No imports, so tests run them in Node. */

/** Online means a ping within this window: one missed ping (60 s apart) is still online. */
export const ONLINE_WINDOW_MS = 150_000;

export interface PresencePerson {
  user_id: string;
  legacy_user_id: string | null;
  display_name: string | null;
  role: string | null;
  role2: string | null;
  active: boolean | null;
  avatar: string | null;
  job_title: string | null;
  last_seen: string | null;
  last_sign_in: string | null;
}

export type PresenceState = 'online' | 'today' | 'earlier' | 'never';

const KYIV = 'Europe/Kyiv';

function kyivDay(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: KYIV }).format(date);
}

function kyivTime(date: Date): string {
  return new Intl.DateTimeFormat('uk-UA', { timeZone: KYIV, hour: '2-digit', minute: '2-digit' }).format(date);
}

function parse(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function presenceState(person: PresencePerson, now: Date): PresenceState {
  const seen = parse(person.last_seen);
  if (!seen) return 'never';
  if (now.getTime() - seen.getTime() <= ONLINE_WINDOW_MS) return 'online';
  return kyivDay(seen) === kyivDay(now) ? 'today' : 'earlier';
}

/** «щойно», «12 хв тому», «сьогодні о 09:14», «вчора о 21:40», «3 груд. о 18:05», «2 груд. 2025». */
export function whenLabel(value: string | null, now: Date): string {
  const date = parse(value);
  if (!date) return '';
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return 'щойно';
  if (minutes < 60) return `${minutes} хв тому`;
  const day = kyivDay(date);
  if (day === kyivDay(now)) return `сьогодні о ${kyivTime(date)}`;
  if (day === kyivDay(new Date(now.getTime() - 86_400_000))) return `вчора о ${kyivTime(date)}`;
  const sameYear = day.slice(0, 4) === kyivDay(now).slice(0, 4);
  const dayMonth = new Intl.DateTimeFormat('uk-UA', { timeZone: KYIV, day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(date);
  return sameYear ? `${dayMonth} о ${kyivTime(date)}` : dayMonth;
}

/** Online first (by name), then the most recently seen, then people never seen on the new portal. */
export function sortPresence(people: PresencePerson[], now: Date): PresencePerson[] {
  const rank: Record<PresenceState, number> = { online: 0, today: 1, earlier: 1, never: 2 };
  const time = (value: string | null) => parse(value)?.getTime() ?? 0;
  return [...people].sort((left, right) => {
    const byState = rank[presenceState(left, now)] - rank[presenceState(right, now)];
    if (byState) return byState;
    if (presenceState(left, now) === 'online') return (left.display_name || '').localeCompare(right.display_name || '', 'uk');
    return time(right.last_seen) - time(left.last_seen)
      || time(right.last_sign_in) - time(left.last_sign_in)
      || (left.display_name || '').localeCompare(right.display_name || '', 'uk');
  });
}
