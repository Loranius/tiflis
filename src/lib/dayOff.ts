/*
 * Day-off mode of Home (task 0004, owner 2026-12-08). On a day whose own
 * schedule code is Х (вихідний) or О (відпустка) Home stops being a shift
 * dashboard and suggests rest and places in Vinnytsia instead. Both codes
 * share the mode; only the words differ. Same codes as OFF_SHIFTS in
 * src/components/mascot/lines.ts.
 *
 * Self-contained on purpose: the node:test suite imports it directly.
 */

export type DayOffKind = 'off' | 'leave';

/** Х → 'off', О → 'leave'; a working code or an empty cell is not a day off (null). */
export function dayOffKind(code: string | null | undefined): DayOffKind | null {
  const value = (code || '').trim();
  if (value === 'Х') return 'off';
  if (value === 'О') return 'leave';
  return null;
}

export interface DayOffCopy {
  code: 'Х' | 'О';
  word: string;
  title: string;
  lead: string;
  big: string;
}

/** Masthead and hero words. `name` is already in the vocative («Андрію»). */
export function dayOffCopy(kind: DayOffKind, name: string): DayOffCopy {
  if (kind === 'leave') {
    return {
      code: 'О',
      word: 'відпустка',
      title: `Ти у відпустці, ${name}`,
      lead: 'Відпочинь як слід: портал почекає. Ось кілька ідей, куди піти у Вінниці.',
      big: 'Відпустка',
    };
  }
  return {
    code: 'Х',
    word: 'вихідний',
    title: `Сьогодні вихідний, ${name}`,
    lead: 'Насолоджуйся днем: виспись, прогуляйся, сходи кудись у Вінниці. Робота почекає.',
    big: 'Відпочинок',
  };
}

export type TipIcon = 'park' | 'theatre' | 'museum' | 'walk' | 'water' | 'sleep' | 'quiet' | 'call';

export interface Tip {
  icon: TipIcon;
  tag?: string;
  name: string;
  note: string;
  /** Only seasonal places: what the season is and whether it is on now. */
  season?: string;
}

/* Real places in Vinnytsia. No opening hours here on purpose: they change, and
   Home asks to check the place's own schedule before going. */
export const VINNYTSIA_PLACES: readonly Tip[] = [
  { icon: 'park', tag: 'Парк', name: 'Центральний парк імені Леонтовича', note: 'Довгі алеї в центрі міста, у парку Подільський зоопарк' },
  { icon: 'theatre', tag: 'Театр', name: 'Театр імені Миколи Садовського', note: 'Вечірня вистава, афіша на сайті театру' },
  { icon: 'museum', tag: 'Музей', name: 'Музей-садиба Пирогова', note: 'Садиба й старий парк, трохи далі від центру: вистачить на півдня' },
  { icon: 'museum', tag: 'Музей', name: 'Краєзнавчий музей', note: 'Обласний, на Соборній, у самому центрі' },
  { icon: 'walk', tag: 'Прогулянка', name: 'Острів Кемпа', note: 'Тихий острів на Південному Бузі, пішки від центру' },
  { icon: 'water', tag: 'Прогулянка', name: 'Набережна Roshen', note: 'Прогулянка вздовж Бугу' },
];

export const REST_TIPS: readonly Tip[] = [
  { icon: 'sleep', name: 'Виспатися без будильника', note: 'Найкращий внесок у наступну зміну' },
  { icon: 'quiet', name: 'Вимкнути робочі сповіщення', note: 'Графік нікуди не дінеться, він відкритий' },
  { icon: 'call', name: 'Набрати когось, з ким давно не говорив', note: 'І не про роботу' },
];

/** The Roshen fountain runs from spring to autumn: April–October (month 1–12). */
export function fountainInSeason(month: number): boolean {
  return month >= 4 && month <= 10;
}

/** Places for a calendar month (1–12); the fountain is never shown as working November–March. */
export function placesFor(month: number): Tip[] {
  return VINNYTSIA_PLACES.map((place) => {
    if (!place.name.includes('Roshen')) return place;
    return {
      ...place,
      season: fountainInSeason(month)
        ? 'Фонтан сезонний, з весни до осені: дні шоу краще уточнити'
        : 'Фонтан сезонний, з весни до осені: зараз не працює',
    };
  });
}

/* ─── Closed work tabs (task 0005, owner 2026-12-08) ───
   On a day off the work tabs sit behind a joking barrier. One «Так, покажи»
   opens that tab until the end of the (Kyiv) day; the next day asks again. */

/** Same keys as PageKey in src/lib/acl.ts (kept literal: this file has no imports). */
export type ClosedPage = 'cash' | 'reserve' | 'records' | 'duties' | 'handover';

export const DAY_OFF_CLOSED_PAGES: readonly ClosedPage[] = ['cash', 'reserve', 'records', 'duties', 'handover'];

export function isClosedOnDayOff(page: string): page is ClosedPage {
  return (DAY_OFF_CLOSED_PAGES as readonly string[]).includes(page);
}

/** Здача зміни is a tab of the Обовʼязки page (/handover redirects there): one pass for both. */
function passKeyOf(page: ClosedPage): ClosedPage {
  return page === 'handover' ? 'duties' : page;
}

export interface PassStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const DAY_OFF_PASS_KEY = 'tiflis.dayoff.pass.v1';

interface SavedPass { user: string; day: string; pages: ClosedPage[] }

function readPass(storage: PassStorage): SavedPass | null {
  try {
    const raw = storage.getItem(DAY_OFF_PASS_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<SavedPass>;
    if (typeof saved.user !== 'string' || typeof saved.day !== 'string' || !Array.isArray(saved.pages)) return null;
    return { user: saved.user, day: saved.day, pages: saved.pages.filter(isClosedOnDayOff) };
  } catch {
    return null;
  }
}

/** Has `user` already said «Так, покажи» for this tab today (`day` is the Kyiv date key)? */
export function hasDayOffPass(storage: PassStorage, user: string, page: ClosedPage, day: string): boolean {
  const saved = readPass(storage);
  return Boolean(saved && saved.user === user && saved.day === day && saved.pages.includes(passKeyOf(page)));
}

/** Remember the pass for the rest of `day`; a pass from another day or person is dropped. */
export function grantDayOffPass(storage: PassStorage, user: string, page: ClosedPage, day: string): void {
  const saved = readPass(storage);
  const keep = saved && saved.user === user && saved.day === day ? saved.pages : [];
  const pages = [...new Set([...keep, passKeyOf(page)])];
  try {
    storage.setItem(DAY_OFF_PASS_KEY, JSON.stringify({ user, day, pages }));
  } catch {
    /* blocked storage: the barrier simply asks again next time */
  }
}

export interface BarrierCopy {
  title: string;
  text: string;
  cancel: string;
  confirm: string;
}

/* Per tab: how the joke names it (subject, verb in the right number) and the «покажи …» object. */
const BARRIER_TAB: Record<ClosedPage, { name: string; plural: boolean; show: string; instead: string }> = {
  cash: { name: 'Каса', plural: false, show: 'касу', instead: 'рахувати' },
  reserve: { name: 'Резерви', plural: true, show: 'резерви', instead: 'розсаджувати гостей' },
  records: { name: 'Рекорди', plural: true, show: 'рекорди', instead: 'змагатися' },
  duties: { name: 'Обовʼязки', plural: true, show: 'обовʼязки', instead: 'протирати меню' },
  handover: { name: 'Здача зміни', plural: false, show: 'здачу зміни', instead: 'здавати зміну' },
};

/** The joking barrier (owner-approved words from .studio/tasks/0002-task, extended to every closed tab). */
export function barrierCopy(kind: DayOffKind, page: ClosedPage): BarrierCopy {
  const tab = BARRIER_TAB[page];
  if (kind === 'leave') {
    return {
      title: 'Стоп, ти ж у відпустці',
      text: `${tab.name} ${tab.plural ? 'дочекаються' : 'дочекається'} твого повернення, а відпустка ні. Все одно відкрити?`,
      cancel: 'Ні, відпочиваю далі',
      confirm: `Так, покажи ${tab.show}`,
    };
  }
  return {
    title: 'Стоп, у тебе ж вихідний',
    text: `${tab.name} нікуди не ${tab.plural ? 'втечуть' : 'втече'}, а от вихідний може. Точно хочеш ${tab.instead} замість відпочивати?`,
    cancel: 'Ні, відпочиваю',
    confirm: `Так, покажи ${tab.show}`,
  };
}

const MONTHS_GENITIVE = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];

/** «Робочі вкладки закриті …»: until the next working shift (date keys YYYY-MM-DD). */
export function closedUntilLabel(todayKey: string, nextShiftDate: string | null): string {
  if (!nextShiftDate) return 'на сьогодні';
  const days = Math.round((Date.parse(`${nextShiftDate}T12:00:00Z`) - Date.parse(`${todayKey}T12:00:00Z`)) / 86_400_000);
  if (days === 1) return 'до завтра';
  const month = Number(nextShiftDate.slice(5, 7));
  return `до ${Number(nextShiftDate.slice(8, 10))} ${MONTHS_GENITIVE[month - 1]}`;
}

interface ScheduleLike {
  me: { legacyUserId: string };
  entries: { user_id: string; date: string; shift: string | null }[];
}

/** The viewer's own code on `day` ('' when the cell is empty or the schedule is missing). */
export function myCodeOn(schedule: ScheduleLike | null | undefined, day: string): string {
  if (!schedule) return '';
  const me = schedule.me.legacyUserId;
  return schedule.entries.find((entry) => entry.user_id === me && entry.date === day)?.shift?.trim() || '';
}
