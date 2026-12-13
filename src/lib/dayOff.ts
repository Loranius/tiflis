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
