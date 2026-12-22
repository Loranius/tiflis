import { BellOff, CalendarDays, Cake, Check, ChevronRight, Gift, Info, Landmark, Lock, Moon, Phone, RefreshCw, Ticket, TreeDeciduous, Trees, Waves, X } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { m, useReducedMotion, useScroll, useTransform } from 'motion/react';
import goldWordmark from '../assets/brand/tiflis-wordmark-gold.png';
import { useAuth } from '../auth/AuthProvider';
import { useKyivDay } from '../hooks/useKyivDay';
import { Overlay } from '../components/Overlay';
import {
  loadDutyPlan,
  setPlannedDutyStatus,
  type DutyAssignment,
  type DutyPlanResponse,
} from '../lib/dutyPlannerClient';
import { peekSecureApi, secureApi } from '../lib/secureApi';
import { addDaysToDateKey, isKyivWeekday } from '../lib/time';
import { GoldBurst, spring, useDevelop, useFirstTime } from '../lib/motion';
import { CASH_SAVED_EVENT, type CashSavedDetail } from '../components/mascot/events';
import './home-v3.css';
import { initials, plural } from '../lib/text';
import { isWorkingShift } from '../lib/calendar';
import { NAV_ORDER, accessiblePages, pages } from '../lib/acl';
import { useDayOff } from '../hooks/useDayOff';
import { DAY_OFF_CLOSED_PAGES, REST_TIPS, closedUntilLabel, dayOffCopy, dayOffKind, isClosedOnDayOff, placesFor, type DayOffCopy, type DayOffKind, type Tip, type TipIcon } from '../lib/dayOff';

/* ---------- motion ----------
   Home is opened many times a shift. The first visit of a session plays the
   full entrance (greeting words, a cascade of cards); later visits only get
   the shared screen transition. The dark masthead (variant C, «Преміальний
   вечір») drifts slower than the page when scrolling, skipped under «reduce motion». */
function riseProps(play: boolean, order: number) {
  if (!play) return {};
  return {
    initial: { opacity: 0, y: 14, filter: 'blur(6px)' },
    animate: { opacity: 1, y: 0, filter: 'blur(0px)', transitionEnd: { filter: 'none' } },
    transition: { ...spring.settle, delay: 0.12 + order * 0.05 },
  };
}

function Greeting({ text, play }: { text: string; play: boolean }) {
  if (!play) return <h2 className="hv3-greeting">{text}</h2>;
  return (
    <h2 className="hv3-greeting" aria-label={text}>
      {/* The space sits between the words, not inside them, so a wrapped line starts flush left. */}
      {text.split(' ').map((word, index) => (
        <Fragment key={`${word}-${index}`}>
          {index ? ' ' : null}
          <m.span
            aria-hidden="true"
            style={{ display: 'inline-block' }}
            initial={{ opacity: 0, y: 10, filter: 'blur(8px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            transition={{ ...spring.settle, delay: 0.25 + index * 0.07 }}
          >
            {word}
          </m.span>
        </Fragment>
      ))}
    </h2>
  );
}

/** Today is someone's birthday: the gift wobbles and gold confetti bursts once per day. */
function BirthdayToday({ children, dayKey }: { children: ReactNode; dayKey: string }) {
  const burst = useFirstTime(`bday-${dayKey}`, 'day');
  return (
    <Link to="/staff" className="hv3-line hv3-link is-bday-today">
      <m.span
        className="hv3-line-ico"
        aria-hidden="true"
        style={{ position: 'relative', overflow: 'visible' }}
        initial={burst ? { rotate: 0, scale: 0.8 } : false}
        animate={{ rotate: [0, -14, 11, -7, 4, 0], scale: 1 }}
        transition={{ duration: 0.9, delay: 0.45, ease: 'easeInOut' }}
      >
        <Cake size={20} />
        {burst ? <GoldBurst /> : null}
      </m.span>
      {children}
    </Link>
  );
}

function childWord(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'дитина';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'дитини';
  return 'дітей';
}

/* ---------- data shapes (existing APIs, unchanged) ---------- */

interface ScheduleStaff {
  id: string;
  name: string;
  role: string;
  role2: string | null;
  avatar: string | null;
}

interface ScheduleBootstrapResponse {
  ok: true;
  me: { legacyUserId: string };
  users: ScheduleStaff[];
  entries: { user_id: string; date: string; shift: string | null }[];
}

interface BirthdayPerson {
  id: number;
  full_name: string;
  birthday_month: number | null;
  birthday_day: number | null;
  user_id?: string | null;
}

interface TodayReservation {
  id: number;
  time: string;
  durationMinutes: number;
  guests: number;
  guestName: string;
  note: string | null;
  menuNote: string | null;
  status: 'booked' | 'occupied';
  tableLabel: string;
  mergedTables: string[];
}

interface TodayReservationsResponse {
  ok: true;
  canView: boolean;
  publication: boolean;
  reservations: TodayReservation[];
}

interface TodayCashResponse {
  ok: true;
  date: string;
  canUseCash: boolean;
  entry: { cash: number | string | null; tips: number | string | null } | null;
}

/** 'off' = Х or О today (day-off home); 'none' = no code in today's cell. */
type Phase = 'off' | 'none' | 'before' | 'during' | 'after';

/* ---------- today's team sheet ---------- */

const ROLE_NAMES: Record<string, string> = {
  sysadmin: 'Системний адміністратор',
  admin: 'Адміністратор',
  chef: 'Шеф-кухар',
  cook: 'Кухар',
  waiter: 'Офіціант',
  bar: 'Бармен',
  barman: 'Бармен',
  bartender: 'Бармен',
  hostess: 'Хостес',
  runner: 'Ранер',
  sommelier: 'Сомельє',
  staff: 'Працівник',
};

function roleText(person: ScheduleStaff): string {
  return [person.role, person.role2]
    .filter((role): role is string => Boolean(role && role.trim()))
    .map((role) => ROLE_NAMES[role] || role)
    .filter((role, index, all) => all.indexOf(role) === index)
    .join(' · ');
}

function TeamAvatar({ person, me }: { person: ScheduleStaff; me: boolean }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={`hv3-face is-lg${me ? ' is-me' : ''}`} aria-hidden="true">
      <span>{initials(person.name) || '—'}</span>
      {person.avatar && !broken ? <img src={person.avatar} alt="" loading="lazy" onError={() => setBroken(true)} /> : null}
    </span>
  );
}

/** Who works today: everyone on a working shift, the viewer first, with role and shift hours. */
function TeamSheet({ team, meId, dateLabel, onClose }: {
  team: (ScheduleStaff & { code: string })[]; meId: string; dateLabel: string; onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="hv3-backdrop" onMouseDown={onClose}>
      <section className="hv3-sheet" role="dialog" aria-modal="true" aria-labelledby="hv3-team-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="hv3-sheet-head">
          <div>
            <h2 id="hv3-team-title">Сьогодні на зміні</h2>
            <p>{dateLabel} · {team.length} {peopleWord(team.length)}</p>
          </div>
          <button type="button" className="hv3-sheet-close" onClick={onClose} aria-label="Закрити"><X size={20} /></button>
        </div>
        <ul className="hv3-roster">
          {team.map((person) => {
            const me = person.id === meId;
            const role = roleText(person);
            return (
              <li key={person.id} className={me ? 'is-me' : undefined}>
                <TeamAvatar person={person} me={me} />
                <span className="hv3-roster-who">
                  <strong>{person.name}{me ? <em>ти</em> : null}</strong>
                  {role ? <small>{role}</small> : null}
                </span>
                <span className="hv3-roster-shift">
                  <b className={`hv3-code${person.code.startsWith('СН') ? ' is-breakfast' : ''}`}>{person.code}</b>
                  <small>{hhmm(shiftStart(person.code))}–{hhmm(SHIFT_END)}</small>
                </span>
              </li>
            );
          })}
        </ul>
        <Link to="/schedule" className="hv3-sheet-link" onClick={onClose}>
          <CalendarDays size={16} aria-hidden="true" /> Відкрити графік
        </Link>
      </section>
    </div>
  );
}

/* ---------- rules ---------- */

const SHIFT_END = 22 * 60;
const NEXT_DAY_CUTOFF_HOUR = 13;
const WEEKDAY_IN = ['у неділю', 'у понеділок', 'у вівторок', 'у середу', 'у четвер', 'у пʼятницю', 'у суботу'];
const MONTHS_NOMINATIVE = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];
const WEEKDAY_SHORT = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const MONTHS_GENITIVE = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];

/** Shift hours confirmed by the owner: breakfasts (СН) start at 11:00, every other working code at 12:00; all end at 22:00. */
function shiftStart(code: string): number {
  return code === 'СН' || code === 'СН/Б' ? 11 * 60 : 12 * 60;
}

function kyivClock(date: Date): { minutes: number; hour: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Kyiv',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value || 0);
  return { minutes: hour * 60 + minute, hour };
}

function hhmm(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours && rest) return `${hours} год ${rest} хв`;
  if (hours) return `${hours} год`;
  return `${rest} хв`;
}

function timeToMinutes(value: string): number {
  const [hours = '0', minutes = '0'] = value.split(':');
  return Number(hours) * 60 + Number(minutes);
}

function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Доброго ранку';
  if (hour >= 12 && hour < 18) return 'Добрий день';
  return 'Добрий вечір';
}

/** Days from today (Kyiv date key) to the next occurrence of month/day, on the real calendar.
    A 29 February birthday falls on 1 March in non-leap years. */
function daysUntilBirthday(month: number, day: number, todayKey: string): number {
  const year = Number(todayKey.slice(0, 4));
  const today = Date.UTC(year, Number(todayKey.slice(5, 7)) - 1, Number(todayKey.slice(8, 10)));
  const occurrence = (y: number) => Date.UTC(y, month - 1, day);
  const next = occurrence(year) >= today ? occurrence(year) : occurrence(year + 1);
  return Math.round((next - today) / 86_400_000);
}

function nextMonthKey(todayKey: string): string {
  const year = Number(todayKey.slice(0, 4));
  const month = Number(todayKey.slice(5, 7));
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
}

/** Ukrainian vocative for a first name; names it cannot decline (Latin, nicknames) stay as they are. */
function vocative(name: string): string {
  if (!/^[А-ЯЇІЄҐа-яїієґʼ'-]+$/.test(name) || name.length < 3) return name;
  const lower = name.toLowerCase();
  if (lower.endsWith('ія')) return `${name.slice(0, -1)}є`;
  if (lower.endsWith('я')) return `${name.slice(0, -1)}ю`;
  if (lower.endsWith('а')) return `${name.slice(0, -1)}о`;
  if (lower.endsWith('й')) return `${name.slice(0, -1)}ю`;
  if (lower.endsWith('о')) return `${name.slice(0, -1)}е`;
  if (/[бвгґджзклмнпрстфхцчшщ]$/.test(lower)) return `${name}е`;
  return name;
}

function whenLabel(days: number, todayKey: string): string {
  if (days === 0) return 'Сьогодні';
  if (days === 1) return 'Завтра';
  const date = new Date(`${addDaysToDateKey(todayKey, days)}T12:00:00`);
  if (days < 7) return WEEKDAY_IN[date.getDay()] || '';
  return `${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]}`;
}

/** Short «when» for a counter cell: «Завтра», «Ср, 16», «14 грудня». */
function nextWhenShort(days: number, todayKey: string): string {
  if (days <= 0) return 'Сьогодні';
  if (days === 1) return 'Завтра';
  const date = new Date(`${addDaysToDateKey(todayKey, days)}T12:00:00`);
  if (days < 7) return `${WEEKDAY_SHORT[date.getDay()]}, ${date.getDate()}`;
  return `${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]}`;
}

/** «Завтра, 11 листопада» / «У неділю, 15 листопада»; from a week out the date alone already says it. */
function birthdayWhen(days: number, todayKey: string): string {
  const when = whenLabel(days, todayKey).replace(/^у /, 'У ');
  if (days >= 7) return when;
  const date = new Date(`${addDaysToDateKey(todayKey, days)}T12:00:00`);
  return `${when}, ${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]}`;
}

function capitalize(value: string): string {
  return value ? value[0]!.toUpperCase() + value.slice(1) : value;
}

function amount(value: number | string | null | undefined): string {
  return `${new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 }).format(Number(value || 0))} ₴`;
}

/* ---------- page ---------- */

export function DashboardPage() {
  const { user } = useAuth();
  const todayKey = useKyivDay();
  const dayOff = useDayOff();
  const intro = useFirstTime('home-intro');
  const reduceMotion = useReducedMotion();
  const { scrollY } = useScroll();
  const mastY = useTransform(scrollY, [0, 260], [0, 60]);
  const mastFade = useTransform(scrollY, [0, 220], [1, 0.25]);
  const parallax = reduceMotion ? undefined : { y: mastY, opacity: mastFade };
  const tomorrowKey = useMemo(() => addDaysToDateKey(todayKey, 1), [todayKey]);
  const [now, setNow] = useState(() => new Date());
  const clock = kyivClock(now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const roles = useMemo(() => new Set([user?.role, user?.role2].filter(Boolean) as string[]), [user?.role, user?.role2]);
  const isWaiter = roles.has('waiter');
  const canCash = roles.has('waiter') || roles.has('bar') || roles.has('admin') || roles.has('sysadmin');

  // Returning to Home paints the last known day at once (see peekSecureApi);
  // load() below refreshes every piece in the background.
  const [schedule, setSchedule] = useState<ScheduleBootstrapResponse | null>(() => peekSecureApi({ action: 'schedule_bootstrap', month: todayKey.slice(0, 7) }));
  const [nextMonthSchedule, setNextMonthSchedule] = useState<ScheduleBootstrapResponse | null>(() => peekSecureApi({ action: 'schedule_bootstrap', month: nextMonthKey(todayKey) }));
  const [birthdays, setBirthdays] = useState<BirthdayPerson[]>(() => peekSecureApi<{ ok: true; people: BirthdayPerson[] }>({ action: 'birthdays_bootstrap' }, 'tiflis-staff-api')?.people || []);
  const [daily, setDaily] = useState<DutyPlanResponse | null>(() => peekSecureApi({ action: 'planner_bootstrap', plan_type: 'daily', date: todayKey }, 'tiflis-duty-planner-api'));
  const [handover, setHandover] = useState<DutyPlanResponse | null>(null);
  const [tomorrowPlan, setTomorrowPlan] = useState<DutyPlanResponse | null>(null);
  const [reservations, setReservations] = useState<TodayReservationsResponse | null>(() => peekSecureApi({ action: 'today_reservations_get' }, 'tiflis-today-reserve-api'));
  const [todayCash, setTodayCash] = useState<TodayCashResponse | null>(() => peekSecureApi({ action: 'today_cash_get' }, 'tiflis-today-cash-api'));
  const [loading, setLoading] = useState(true);
  const developing = useDevelop(!schedule && loading);
  const [failed, setFailed] = useState<string[]>([]);
  const [savingTask, setSavingTask] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const problems: string[] = [];
    const isTuesday = isKyivWeekday(todayKey, 2);
    const pastCutoff = kyivClock(new Date()).hour >= NEXT_DAY_CUTOFF_HOUR;
    await Promise.all([
      secureApi<ScheduleBootstrapResponse>({ action: 'schedule_bootstrap', month: todayKey.slice(0, 7) })
        .then(setSchedule).catch(() => problems.push('графік')),
      // Late in the month the next shift is often in next month's schedule; a missing one is not an error.
      Number(todayKey.slice(8, 10)) >= 15
        ? secureApi<ScheduleBootstrapResponse>({ action: 'schedule_bootstrap', month: nextMonthKey(todayKey) })
          .then(setNextMonthSchedule).catch(() => setNextMonthSchedule(null))
        : Promise.resolve(setNextMonthSchedule(null)),
      secureApi<{ ok: true; people: BirthdayPerson[] }>({ action: 'birthdays_bootstrap' }, 'tiflis-staff-api')
        .then((response) => setBirthdays(response.people || [])).catch(() => problems.push('дні народження')),
      loadDutyPlan('daily', todayKey).then(setDaily).catch(() => problems.push('обовʼязки')),
      isTuesday ? loadDutyPlan('handover', todayKey).then(setHandover).catch(() => undefined) : Promise.resolve(),
      pastCutoff ? loadDutyPlan('daily', tomorrowKey).then(setTomorrowPlan).catch(() => undefined) : Promise.resolve(),
      isWaiter
        ? secureApi<TodayReservationsResponse>({ action: 'today_reservations_get' }, 'tiflis-today-reserve-api', { cacheTtlMs: 15_000 })
          .then(setReservations).catch(() => problems.push('резерви'))
        : Promise.resolve(),
      canCash
        ? secureApi<TodayCashResponse>({ action: 'today_cash_get' }, 'tiflis-today-cash-api')
          .then(setTodayCash).catch(() => problems.push('каса'))
        : Promise.resolve(),
    ]);
    setFailed(problems);
    setLoading(false);
  }, [canCash, isWaiter, todayKey, tomorrowKey]);

  useEffect(() => { void load(); }, [load]);

  /* derived: my shift and phase */
  const meId = schedule?.me.legacyUserId || user?.id || '';
  const codeByUserToday = useMemo(() => {
    const map = new Map<string, string>();
    schedule?.entries.forEach((entry) => {
      if (entry.date === todayKey && entry.shift) map.set(entry.user_id, entry.shift);
    });
    return map;
  }, [schedule, todayKey]);
  const myCode = codeByUserToday.get(meId) || '';
  const working = isWorkingShift(myCode);
  // Х (вихідний) and О (відпустка) switch Home into the day-off mode; an empty cell does not.
  const offKind = schedule ? dayOffKind(myCode) : null;
  const start = working ? shiftStart(myCode) : 0;
  const phase: Phase = offKind ? 'off' : !working ? 'none' : clock.minutes < start ? 'before' : clock.minutes < SHIFT_END ? 'during' : 'after';

  const nextShift = useMemo(() => {
    if (!schedule) return null;
    return [...schedule.entries, ...(nextMonthSchedule?.entries || [])]
      .filter((entry) => entry.user_id === meId && entry.date > todayKey && isWorkingShift(entry.shift))
      .sort((left, right) => left.date.localeCompare(right.date))[0] || null;
  }, [meId, nextMonthSchedule, schedule, todayKey]);

  const team = useMemo(() => {
    if (!schedule) return [];
    return schedule.users
      .filter((person) => isWorkingShift(codeByUserToday.get(person.id)))
      .sort((left, right) => (left.id === meId ? -1 : right.id === meId ? 1 : left.name.localeCompare(right.name, 'uk')));
  }, [codeByUserToday, meId, schedule]);
  const colleagues = team.filter((person) => person.id !== meId).length;
  const [teamOpen, setTeamOpen] = useState(false);

  /* birthdays: nearest upcoming, the viewer's own only on the day itself */
  const birthday = useMemo(() => {
    const dated = birthdays
      .filter((person) => person.birthday_month && person.birthday_day)
      .map((person) => ({ person, days: daysUntilBirthday(person.birthday_month!, person.birthday_day!, todayKey) }));
    const mine = dated.find((item) => item.person.user_id && item.person.user_id === meId && item.days === 0) || null;
    const others = dated.filter((item) => !(item.person.user_id && item.person.user_id === meId));
    const nearest = Math.min(...others.map((item) => item.days));
    const people = others.filter((item) => item.days === nearest).map((item) => item.person.full_name);
    return { mine: Boolean(mine), days: Number.isFinite(nearest) ? nearest : null, people };
  }, [birthdays, meId, todayKey]);

  /* duties */
  const myDaily = daily?.publication ? daily.assignments.filter((item) => item.assignee_id === daily.me.id) : [];
  const myHandover = handover?.publication ? handover.assignments.filter((item) => item.assignee_id === handover.me.id) : [];
  const myTasks = [...myDaily, ...myHandover];
  const titleOf = (task: DutyAssignment) => {
    const plan = myDaily.includes(task) ? daily : handover;
    return plan?.definitions.find((item) => item.key === task.duty_key)?.title || task.duty_key;
  };
  const doneCount = myTasks.filter((task) => task.status === 'done').length;
  const zones = daily?.publication
    ? daily.zoneAssignments
      .filter((item) => item.assignee_id === daily.me.id)
      .map((item) => daily.zones.find((zone) => zone.key === item.zone_key)?.title || item.zone_key)
    : [];
  // Bookings the admin attached to my zones (Кабінки 1–5, банкети в залах).
  const myZoneKeys = new Set(daily?.publication
    ? daily.zoneAssignments.filter((item) => item.assignee_id === daily.me.id).map((item) => item.zone_key)
    : []);
  const zoneBookings = daily?.publication
    ? (daily.zoneBookings || []).filter((booking) => myZoneKeys.has(booking.zone_key))
    : [];
  const tomorrowTasks = tomorrowPlan?.publication ? tomorrowPlan.assignments.filter((item) => item.assignee_id === tomorrowPlan.me.id) : [];
  const tomorrowZones = tomorrowPlan?.publication
    ? tomorrowPlan.zoneAssignments.filter((item) => item.assignee_id === tomorrowPlan.me.id)
      .map((item) => tomorrowPlan.zones.find((zone) => zone.key === item.zone_key)?.title || item.zone_key)
    : [];

  async function toggleTask(task: DutyAssignment) {
    const next = task.status === 'done' ? 'pending' : 'done';
    setSavingTask(task.id);
    try {
      const response = await setPlannedDutyStatus(task.id, next);
      const status = response.assignment.status;
      const patch = (plan: DutyPlanResponse | null) => plan && ({
        ...plan,
        assignments: plan.assignments.map((item) => (item.id === task.id ? { ...item, status } : item)),
      });
      setDaily(patch);
      setHandover(patch);
    } catch {
      setFailed((current) => [...new Set([...current, 'статус обовʼязку'])]);
    } finally {
      setSavingTask(null);
    }
  }

  /* reservations */
  const reservationList = reservations?.canView && reservations.publication ? [...reservations.reservations].sort((a, b) => a.time.localeCompare(b.time)) : [];
  const guests = reservationList.reduce((sum, item) => sum + item.guests, 0);

  const rawFirstName = user?.displayName.trim().split(/\s+/)[0];
  const firstName = rawFirstName ? vocative(rawFirstName) : 'колего';
  const dateLabel = capitalize(new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', weekday: 'long', day: 'numeric', month: 'long' }).format(now));
  const zoneText = zones.length ? zones.join(' · ') : null;
  const offCopy = offKind ? dayOffCopy(offKind, firstName) : null;
  const greeting = birthday.mine
    ? `З днем народження, ${firstName}!`
    : offCopy ? offCopy.title : `${greetingFor(clock.hour)}, ${firstName}`;

  /* the day as a list of timed lines (C: «Вечір») */
  const timeline = working ? [
    ...reservationList.map((item) => {
      const at = timeToMinutes(item.time);
      const tables = [item.tableLabel, ...item.mergedTables].filter(Boolean);
      return {
        at,
        key: `r-${item.id}`,
        kind: 'reservation' as const,
        node: (
          <FeedLine key={`r-${item.id}`} time={item.time.slice(0, 5)} past={clock.minutes >= at + item.durationMinutes} title={`${tables.length > 1 ? 'Столи' : 'Стіл'} ${tables.join(' + ')} · ${item.guests} ${guestWord(item.guests)}`}>
            {item.note || item.menuNote ? <small>{[item.note, item.menuNote].filter(Boolean).join(' · ')}</small> : <small>Резерв{item.guestName ? ` на імʼя ${item.guestName}` : ''}</small>}
            {item.status === 'occupied' ? <span className="hv3-tag">гості вже за столом</span> : null}
          </FeedLine>
        ),
      };
    }),
    ...zoneBookings.map((booking) => {
      const at = timeToMinutes(booking.booked_time);
      const place = booking.slot > 0 ? `Кабінка ${booking.slot}` : daily?.zones.find((zone) => zone.key === booking.zone_key)?.title || 'Банкет';
      const key = `b-${booking.zone_key}-${booking.slot}`;
      return {
        at,
        key,
        kind: 'booking' as const,
        node: (
          <FeedLine key={key} time={booking.booked_time.slice(0, 5)} past={clock.minutes >= at + 120} title={`${place} · ${booking.guests} ${booking.guests % 10 === 1 && booking.guests % 100 !== 11 ? 'дорослий' : 'дорослих'}${booking.children ? ` · ${booking.children} ${childWord(booking.children)}` : ''}`}>
            <small>{[booking.guest_name, booking.has_menu ? 'з меню' : 'без меню', booking.fully_paid ? 'перерахунок, оплачено повністю' : typeof booking.advance === 'number' ? `аванс ${booking.advance.toLocaleString('uk-UA')} ₴` : null].filter(Boolean).join(' · ')}</small>
          </FeedLine>
        ),
      };
    }),
  ].sort((left, right) => left.at - right.at) : [];
  const nextEvent = timeline.find((item) => item.at > clock.minutes) || null;
  const nowHint = nextEvent
    ? `До ${nextEvent.kind === 'reservation' ? (timeline.some((item) => item.kind === 'reservation' && item.at <= clock.minutes) ? 'наступного' : 'першого') + ' резерву' : 'банкету'} ${duration(nextEvent.at - clock.minutes)}`
    : `До кінця зміни ${duration(SHIFT_END - clock.minutes)}`;

  const counts: { value: string; label: string }[] = isWaiter
    ? [
      { value: String(reservationList.length), label: reservationWord(reservationList.length) },
      { value: String(guests), label: guestWord(guests) },
      { value: myTasks.length ? `${doneCount}/${myTasks.length}` : '—', label: 'обовʼязки' },
    ]
    : [
      { value: myTasks.length ? `${doneCount}/${myTasks.length}` : '—', label: 'обовʼязки' },
      { value: String(team.length), label: 'на зміні' },
    ];

  const teamButton = team.length ? (
    <button type="button" className="hv3-team" onClick={() => setTeamOpen(true)} aria-haspopup="dialog">
      <span className="hv3-faces" aria-hidden="true">
        {team.slice(0, 3).map((person) => (
          <span key={person.id} className={`hv3-face${person.id === meId ? ' is-me' : ''}`}>
            <span>{initials(person.name) || '—'}</span>
            {person.avatar ? <img src={person.avatar} alt="" loading="lazy" onError={(event) => { event.currentTarget.hidden = true; }} /> : null}
          </span>
        ))}
      </span>
      <span className="hv3-team-text">
        {working ? `${colleagues} ${peopleWord(colleagues)} на зміні з тобою` : `${team.length} ${peopleWord(team.length)} на зміні`}
      </span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  ) : null;

  const birthdayLine = birthday.days === 0 && birthday.people.length ? (
    <BirthdayToday dayKey={todayKey}>
      <span className="hv3-line-body">
        <b>{birthdayWhen(birthday.days, todayKey)} — день народження</b>
        <small>{birthday.people.join(', ')}</small>
      </span>
      <ChevronRight size={16} aria-hidden="true" className="hv3-chev" />
    </BirthdayToday>
  ) : birthday.days !== null && birthday.people.length ? (
    <Link to="/staff" className="hv3-line hv3-link">
      <span className="hv3-line-ico" aria-hidden="true"><Gift size={20} /></span>
      <span className="hv3-line-body">
        <b>{birthdayWhen(birthday.days, todayKey)} — день народження</b>
        <small>{birthday.people.join(', ')}</small>
      </span>
      <ChevronRight size={16} aria-hidden="true" className="hv3-chev" />
    </Link>
  ) : null;

  const tomorrowLine = tomorrowPlan?.publication && (tomorrowTasks.length || tomorrowZones.length) ? (
    <Link to="/duties" className="hv3-line hv3-link">
      <span className="hv3-line-ico" aria-hidden="true"><CalendarDays size={20} /></span>
      <span className="hv3-line-body">
        <b>Завтра{tomorrowZones.length ? ` · ${tomorrowZones.join(' · ')}` : ''}</b>
        <small>{tomorrowTasks.length ? `${tomorrowTasks.length} ${taskWord(tomorrowTasks.length)} вже розподілено` : 'Зону вже призначено'}</small>
      </span>
      <ChevronRight size={16} aria-hidden="true" className="hv3-chev" />
    </Link>
  ) : null;

  const pending = myTasks.length - doneCount;
  const taskLines = working ? (
    myTasks.length ? myTasks.map((task) => (
      <button key={task.id} type="button" className={`hv3-line hv3-task${task.status === 'done' ? ' is-done' : ''}`} onClick={() => void toggleTask(task)} disabled={savingTask === task.id} role="checkbox" aria-checked={task.status === 'done'}>
        <span className="hv3-box" aria-hidden="true">{savingTask === task.id ? <RefreshCw size={12} className="hv3-spin" /> : task.status === 'done' ? <Check size={13} /> : null}</span>
        <span className="hv3-line-body">
          <b>{titleOf(task)}</b>
          <small>{task.status === 'done' ? 'Виконано' : pending > 1 ? `Ще ${pending} з ${myTasks.length} обовʼязків` : 'Останній обовʼязок'}</small>
        </span>
      </button>
    )) : (
      <div className="hv3-line">
        <span className="hv3-line-ico" aria-hidden="true"><Check size={18} /></span>
        <span className="hv3-line-body">
          <b>{daily?.publication ? 'Особистих обовʼязків немає' : 'Обовʼязки ще не розподілено'}</b>
          <small>{daily?.publication ? 'Розподіл на сьогодні опубліковано' : 'Адміністратор опублікує розподіл перед зміною'}</small>
        </span>
      </div>
    )
  ) : null;

  const month = Number(todayKey.slice(5, 7));

  /* day off: which work tabs are closed today (task 0005) */
  const myPages = user ? accessiblePages(user) : [];
  const closedTabs = DAY_OFF_CLOSED_PAGES.filter((key) => myPages.includes(key) && dayOff.locked(key));
  // Open tabs in the navigation's order; Home itself is where the card already is.
  const openTabs = NAV_ORDER.filter((key) => key !== 'today' && myPages.includes(key) && !(isClosedOnDayOff(key) && dayOff.locked(key)));

  return (
    <div className={`hv3${developing ? ' tm-develop' : ''}${offKind ? ' is-off' : ''}`}>
      <header className="hv3-mast">
        <m.div className="hv3-mast-inner" style={parallax}>
          <m.img
            className="hv3-mark"
            src={goldWordmark}
            alt="Tiflis restaurant"
            width={150}
            height={96}
            initial={intro ? { clipPath: 'inset(0 100% 0 0)', filter: 'blur(4px)' } : false}
            animate={{ clipPath: 'inset(0 0% 0 0)', filter: 'blur(0px)', transitionEnd: { clipPath: 'none', filter: 'none' } }}
            transition={{ duration: 0.95, ease: [0.77, 0, 0.175, 1], delay: 0.05 }}
          />
          <m.p className="hv3-mast-date" {...riseProps(intro, 1)}>{dateLabel} · <b>{hhmm(clock.minutes)}</b></m.p>
          <Greeting play={intro} text={greeting} />
          {offCopy ? <m.p className="hv3-lead" {...riseProps(intro, 2)}>{offCopy.lead}</m.p> : null}
        </m.div>
      </header>

      <m.section className="hv3-shift" aria-label={offKind ? 'Сьогодні' : 'Моя зміна'} {...riseProps(intro, 2)}>
        {offKind && offCopy ? (
          <DayOffHero copy={offCopy} nextShift={nextShift} todayKey={todayKey} kind={offKind} tomorrowZones={tomorrowZones} />
        ) : (
          <ShiftHero
            phase={phase}
            code={myCode}
            start={start}
            nowMinutes={clock.minutes}
            zoneText={zoneText}
            nextShift={nextShift}
            todayKey={todayKey}
            loading={loading && !schedule}
            unavailable={!schedule}
            marks={reservationList.map((item) => timeToMinutes(item.time))}
            cashPending={canCash && !todayCash?.entry}
            counts={counts}
          />
        )}
      </m.section>

      {teamOpen ? (
        <Overlay>
          <TeamSheet
            team={team.map((person) => ({ ...person, code: codeByUserToday.get(person.id) || '' }))}
            meId={meId}
            dateLabel={dateLabel}
            onClose={() => setTeamOpen(false)}
          />
        </Overlay>
      ) : null}

      {failed.length ? (
        <div className="hv3-alert" role="alert">
          <span>Не вдалося завантажити: {failed.join(', ')}.</span>
          <button type="button" onClick={() => void load()}>Спробувати ще раз</button>
        </div>
      ) : null}

      {phase === 'after' && canCash ? (
        <CloseShift todayKey={todayKey} cash={todayCash} onSaved={setTodayCash} />
      ) : null}

      {offKind ? (
        <>
          <m.section className="hv3-feed hv3-places" aria-labelledby="hv3-places-title" {...riseProps(intro, 3)}>
            <div className="hv3-sec"><h3 id="hv3-places-title">Куди піти у Вінниці</h3><span className="hv3-meta">{MONTHS_NOMINATIVE[month - 1]}</span></div>
            <div className="hv3-outline">
              {placesFor(month).map((place) => <TipLine key={place.name} tip={place} />)}
              <p className="hv3-note">
                <Info size={16} aria-hidden="true" />
                <span>Години роботи змінюються, тож перед виходом перевір графік на сайті місця чи в афіші.</span>
              </p>
            </div>
          </m.section>
          <m.section className="hv3-rest" aria-labelledby="hv3-rest-title" {...riseProps(intro, 4)}>
            <div className="hv3-sec"><h3 id="hv3-rest-title">Або просто відпочинь</h3></div>
            <div className="hv3-outline">
              {REST_TIPS.map((tip) => <TipLine key={tip.name} tip={tip} />)}
            </div>
          </m.section>
          {closedTabs.length ? (
            <m.section className="hv3-outline hv3-closed" aria-labelledby="hv3-closed-title" {...riseProps(intro, 5)}>
              <div className="hv3-closed-head">
                <span className="hv3-line-ico" aria-hidden="true"><Lock size={20} /></span>
                <span className="hv3-line-body">
                  <b id="hv3-closed-title">Робочі вкладки закриті {closedUntilLabel(todayKey, nextShift?.date ?? null)}</b>
                  <small>Якщо дуже треба, відкриємо, але спершу перепитаємо.</small>
                </span>
              </div>
              <p className="hv3-off-label">Закрито</p>
              <ul className="hv3-chips">
                {closedTabs.map((key) => (
                  <li key={key}><Link className="hv3-chip" to={pages[key].path} aria-label={`${pages[key].title}, закрито`}><Lock size={13} aria-hidden="true" />{pages[key].title}</Link></li>
                ))}
              </ul>
              <p className="hv3-off-label">Відкрито</p>
              <ul className="hv3-chips">
                {openTabs.map((key) => (
                  <li key={key}><Link className="hv3-chip is-open" to={pages[key].path}>{pages[key].title}</Link></li>
                ))}
              </ul>
            </m.section>
          ) : null}
          {birthdayLine ? <m.div className="hv3-outline hv3-notes" {...riseProps(intro, 6)}>{birthdayLine}</m.div> : null}
        </>
      ) : (
        <>
          {working || teamButton ? (
            <m.section className="hv3-feed" aria-labelledby="hv3-feed-title" {...riseProps(intro, 3)}>
              <div className="hv3-sec">
                <h3 id="hv3-feed-title">{working ? (clock.hour >= 17 || phase === 'after' ? 'Вечір' : 'День') : 'Сьогодні в залі'}</h3>
                {teamButton}
              </div>
              {working ? (
                <div className="hv3-outline">
                  <FeedLine time={hhmm(start)} past={clock.minutes >= start} title={phase === 'before' ? 'Початок зміни · підготовка' : 'Початок зміни'}>
                    <small>{myCode} {hhmm(start)}–{hhmm(SHIFT_END)}{zoneText ? ` · ${zoneText}` : ''}</small>
                  </FeedLine>
                  {[
                    ...timeline.map((item) => ({ at: item.at, node: item.node })),
                    ...(phase === 'during' ? [{ at: clock.minutes + 0.5, node: <FeedLine key="now" time={hhmm(clock.minutes)} now title="Зараз"><small>{nowHint}</small></FeedLine> }] : []),
                  ].sort((left, right) => left.at - right.at).map((item) => item.node)}
                  <FeedLine time={hhmm(SHIFT_END)} past={phase === 'after'} title="Кінець зміни">
                    <small>{canCash ? (phase !== 'after' ? 'Внеси касу й чайові' : todayCash?.entry ? 'Касу внесено' : 'Внеси касу за сьогодні') : 'Гарного вечора'}</small>
                  </FeedLine>
                </div>
              ) : null}
            </m.section>
          ) : null}

          {taskLines || birthdayLine || tomorrowLine ? (
            <m.div className="hv3-outline hv3-notes" {...riseProps(intro, 4)}>
              {taskLines}
              {birthdayLine}
              {tomorrowLine}
            </m.div>
          ) : null}
        </>
      )}
    </div>
  );
}

/* ---------- pieces ---------- */

function Counts({ items }: { items: { value: string; label: string }[] }) {
  return (
    <div className="hv3-count" role="list" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((item) => (
        <div key={item.label} role="listitem"><b>{item.value}</b><span>{item.label}</span></div>
      ))}
    </div>
  );
}

function ShiftHero({
  phase, code, start, nowMinutes, zoneText, nextShift, todayKey, loading, unavailable, marks, cashPending, counts,
}: {
  phase: Phase;
  code: string;
  start: number;
  nowMinutes: number;
  zoneText: string | null;
  nextShift: { date: string; shift: string | null } | null;
  todayKey: string;
  loading: boolean;
  /** The month's schedule did not load: say so instead of «no shift». */
  unavailable: boolean;
  marks: number[];
  cashPending: boolean;
  counts: { value: string; label: string }[];
}) {
  if (loading) return <div className="hv3-hero is-loading" aria-label="Завантажуємо зміну" />;

  if (unavailable) {
    return (
      <div className="hv3-hero">
        <p className="hv3-lbl"><b>Сьогодні</b> · зміну не видно</p>
        <p className="hv3-big is-word is-note">Графік не завантажився</p>
        <div className="hv3-rule" />
        <p className="hv3-hero-sub">Спробуй оновити трохи згодом або відкрий графік</p>
      </div>
    );
  }

  if (phase === 'none' || phase === 'off') {
    const days = nextShift ? Math.round((Date.parse(`${nextShift.date}T12:00:00Z`) - Date.parse(`${todayKey}T12:00:00Z`)) / 86_400_000) : null;
    return (
      <div className="hv3-hero">
        <p className="hv3-lbl"><b>Сьогодні</b> · у графіку зміни немає</p>
        <p className="hv3-big is-word">Без зміни</p>
        <div className="hv3-rule" />
        <p className="hv3-hero-sub">
          {nextShift && days !== null
            ? `Наступна зміна ${whenLabel(days, todayKey).toLowerCase()} о ${hhmm(shiftStart(nextShift.shift || ''))}`
            : 'Наступну зміну ще не поставили в графік'}
        </p>
      </div>
    );
  }

  const span = SHIFT_END - start;
  const progress = Math.min(1, Math.max(0, (nowMinutes - start) / span));
  const where = [code, zoneText].filter(Boolean).join(', ');
  const label = phase === 'before'
    ? <><b>Зміна о {hhmm(start)}</b> · {where} · до початку</>
    : phase === 'during'
      ? <><b>Зміна до {hhmm(SHIFT_END)}</b> · {where}</>
      : <><b>Зміну завершено</b> · {where}</>;
  const big = phase === 'before' ? duration(start - nowMinutes) : phase === 'during' ? duration(SHIFT_END - nowMinutes) : cashPending ? 'Чекає на касу' : 'Гарного вечора';

  return (
    <div className="hv3-hero">
      <p className="hv3-lbl">{label}</p>
      <p className={`hv3-big${phase === 'after' ? ' is-word' : ' is-gold'}`}>{big}</p>
      <div className="hv3-track" aria-hidden="true">
        <m.span
          className="hv3-track-fill"
          style={{ width: `${progress * 100}%`, transformOrigin: '0 50%' }}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.9, ease: [0.23, 1, 0.32, 1], delay: 0.2 }}
        />
        {marks.filter((mark) => mark >= start && mark <= SHIFT_END).map((mark, index) => (
          <span key={`${mark}-${index}`} className="hv3-track-mark" style={{ left: `${((mark - start) / span) * 100}%` }} />
        ))}
        {phase === 'during' ? (
          <m.span
            className="hv3-track-now"
            style={{ left: `${progress * 100}%` }}
            initial={{ opacity: 0, scale: 0.4 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ ...spring.pop, delay: 0.85 }}
          />
        ) : null}
      </div>
      <div className="hv3-rule" />
      <Counts items={counts} />
    </div>
  );
}

/** Day off (Х) or leave (О): what today is and when work comes back. */
function DayOffHero({ copy, kind, nextShift, todayKey, tomorrowZones }: {
  copy: DayOffCopy;
  kind: DayOffKind;
  nextShift: { date: string; shift: string | null } | null;
  todayKey: string;
  tomorrowZones: string[];
}) {
  const days = nextShift ? Math.round((Date.parse(`${nextShift.date}T12:00:00Z`) - Date.parse(`${todayKey}T12:00:00Z`)) / 86_400_000) : null;
  const items = nextShift && days !== null
    ? [
      { value: nextWhenShort(days, todayKey), label: kind === 'leave' ? 'перша зміна після' : 'наступна зміна' },
      { value: hhmm(shiftStart(nextShift.shift || '')), label: `початок, ${nextShift.shift || 'Р'}` },
      ...(days === 1 && tomorrowZones.length ? [{ value: tomorrowZones.join(' · '), label: 'зона на завтра' }] : []),
    ]
    : [];
  return (
    <div className="hv3-hero">
      <p className="hv3-lbl"><b>Сьогодні</b> <span className={`hv3-code ${kind === 'leave' ? 'is-leave' : 'is-off'}`}>{copy.code}</span> {copy.word}</p>
      <p className="hv3-big is-word">{copy.big}</p>
      <div className="hv3-rule" />
      {items.length ? <Counts items={items} /> : <p className="hv3-hero-sub">Наступну зміну ще не поставили в графік</p>}
    </div>
  );
}

const TIP_ICONS: Record<TipIcon, typeof Trees> = {
  park: Trees,
  theatre: Ticket,
  museum: Landmark,
  walk: TreeDeciduous,
  water: Waves,
  sleep: Moon,
  quiet: BellOff,
  call: Phone,
};

function TipLine({ tip }: { tip: Tip }) {
  const Icon = TIP_ICONS[tip.icon];
  return (
    <div className={`hv3-line hv3-tip${tip.season ? ' is-seasonal' : ''}`}>
      <span className="hv3-line-ico" aria-hidden="true"><Icon size={20} /></span>
      <span className="hv3-line-body">
        {tip.tag ? <span className="hv3-tip-tag">{tip.tag}</span> : null}
        <b>{tip.name}</b>
        <small>{tip.note}</small>
        {tip.season ? <span className="hv3-season">{tip.season}</span> : null}
      </span>
    </div>
  );
}

function FeedLine({ time, title, past = false, now = false, children }: { time: string; title: string; past?: boolean; now?: boolean; children?: ReactNode }) {
  return (
    <div className={`hv3-line hv3-ev${past ? ' is-past' : ''}${now ? ' is-now' : ''}`}>
      <span className="hv3-ev-time">{time}</span>
      <span className="hv3-line-body"><b>{title}</b>{children}</span>
    </div>
  );
}

function CloseShift({ todayKey, cash, onSaved }: { todayKey: string; cash: TodayCashResponse | null; onSaved: (next: TodayCashResponse) => void }) {
  const entered = Number(cash?.entry?.cash || 0) > 0;
  const [cashValue, setCashValue] = useState('');
  const [tips, setTips] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!cash?.canUseCash) return null;

  if (entered) {
    return (
      <Link to="/cash" className="hv3-close is-done">
        <span>
          <strong>Касу за сьогодні внесено</strong>
          <small>{amount(cash.entry?.cash)}{Number(cash.entry?.tips || 0) > 0 ? ` · чайові ${amount(cash.entry?.tips)}` : ''}</small>
        </span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>
    );
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!cashValue) return;
    setSaving(true);
    setError(null);
    try {
      const response = await secureApi<TodayCashResponse>({ action: 'today_cash_save', date: todayKey, cash: cashValue, tips }, 'tiflis-today-cash-api');
      // Close the phone keyboard, then let Хінкалик judge the day's cash (own cash only).
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const amountSaved = Number(cashValue) || 0;
      if (amountSaved > 0) window.dispatchEvent(new CustomEvent<CashSavedDetail>(CASH_SAVED_EVENT, { detail: { amount: amountSaved } }));
      onSaved(response);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Касу не збережено. Спробуй ще раз.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="hv3-close" onSubmit={(event) => void save(event)}>
      <strong>Закрий зміну: внеси касу</strong>
      <div className="hv3-close-fields">
        <label><span>Каса</span><span className="hv3-money"><input inputMode="decimal" type="number" min="0" placeholder="0" value={cashValue} onChange={(event) => setCashValue(event.target.value)} /><b>₴</b></span></label>
        <label><span>Чайові</span><span className="hv3-money"><input inputMode="decimal" type="number" min="0" placeholder="0" value={tips} onChange={(event) => setTips(event.target.value)} /><b>₴</b></span></label>
      </div>
      {error ? <p className="hv3-close-error" role="alert">{error}</p> : null}
      <button type="submit" disabled={saving || !cashValue}>{saving ? <RefreshCw size={17} className="hv3-spin" /> : <Check size={17} />} Зберегти касу</button>
    </form>
  );
}

const peopleWord = (count: number) => plural(count, 'людина', 'людини', 'людей');
const guestWord = (count: number) => plural(count, 'гість', 'гості', 'гостей');
const reservationWord = (count: number) => plural(count, 'резерв', 'резерви', 'резервів');
const taskWord = (count: number) => plural(count, 'обовʼязок', 'обовʼязки', 'обовʼязків');
