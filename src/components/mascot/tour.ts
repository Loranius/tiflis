/*
 * Екскурсія Хінкалика для стажера: що він показує і що каже на кожному кроці.
 * Без імпортів (крім типів) навмисно: файл тестується з Node (`npm test`).
 *
 * Тон тут м'якший, ніж у звичайних репліках: людина перший день у команді.
 * Підколки — лише легкі й лише про роботу.
 */

import type { Mood } from './lines';

/** Сторінки, які бачить екскурсія (ключі з src/lib/acl.ts). */
export type TourPage = 'today' | 'menu' | 'schedule' | 'staff' | 'duties';

export interface TourStep {
  id: string;
  /** Куди перейти перед кроком. */
  route: string;
  /** Що підсвітити: перший видимий елемент з цих селекторів. Без цілі — картка по центру. */
  target?: string[];
  /** Що натиснути перед показом (наприклад, перемкнути режим меню). */
  press?: string;
  /** Немає цілі на екрані — крок пропускається (а не показується по центру). */
  optional?: boolean;
  title: string;
  text: string;
  mood: Mood;
  /** Крок лише для тих, хто має доступ до цієї сторінки. */
  page?: TourPage;
}

const NAV = (path: string) => [`.mobile-nav a[href="#${path}"]`, `.sidebar-nav a[href="#${path}"]`];

const STEPS: TourStep[] = [
  {
    id: 'hello',
    route: '/today',
    title: 'Привіт, {name}!',
    text: 'Я Хінкалик, живу на цьому порталі. Ти в нас новенька людина в команді, тож я проведу тебе по всьому, що тобі тут знадобиться. Дві хвилини — і ти тут як удома.',
    mood: 'love',
  },
  {
    id: 'home',
    route: '/today',
    target: ['.hv3-shift'],
    optional: true,
    title: 'Головна: твій день',
    text: 'Тут твоя зміна: коли починаєш, скільки до кінця і коли наступна. Відкривай портал перед кожною зміною — це перше, що варто глянути.',
    mood: 'happy',
    page: 'today',
  },
  {
    id: 'team',
    route: '/today',
    target: ['.hv3-team'],
    optional: true,
    title: 'Хто сьогодні з тобою',
    text: 'Натиснеш сюди — побачиш усіх, хто сьогодні на зміні, і їхні ролі. Знайомся з людьми, питай — тут усі колись були стажерами.',
    mood: 'happy',
    page: 'today',
  },
  {
    id: 'home-tab',
    route: '/today',
    target: NAV('/today'),
    title: 'Кнопка «Головна»',
    text: 'Загубишся — тисни сюди, і ти знову на головній. Я завжди чекаю тебе в кутку екрана.',
    mood: 'neutral',
    page: 'today',
  },
  {
    id: 'menu-tab',
    route: '/today',
    target: NAV('/menu'),
    title: 'А це — Меню',
    text: 'Найважливіша вкладка для стажера. Без знання меню в зал не випустять, тож саме тут ти проводитимеш найбільше часу. Ходімо, покажу.',
    mood: 'smug',
    page: 'menu',
  },
  {
    id: 'menu-modes',
    route: '/menu',
    target: ['[data-tour="menu-modes"]'],
    title: 'Три режими меню',
    text: 'Довідник — щоб читати. Тренажер — щоб перевіряти себе. План — щоб бачити, скільки вже вивчено. Розберемо кожен.',
    mood: 'neutral',
    page: 'menu',
  },
  {
    id: 'menu-guide',
    route: '/menu',
    press: '[data-tour="menu-guide"]',
    target: ['[data-tour="menu-guide"]'],
    title: 'Довідник',
    text: 'Усі страви з фото, складом і алергенами. Тисни на страву — відкриється картка: що це, склад і подача, як запропонувати гостю і до чого порадити. Є пошук — шукай за назвою або інгредієнтом.',
    mood: 'happy',
    page: 'menu',
  },
  {
    id: 'menu-train',
    route: '/menu',
    press: '[data-tour="menu-train"]',
    target: ['[data-tour="menu-train"]'],
    title: 'Тренажер — твій головний друг',
    text: 'Бачиш назву страви — і спершу сам згадуєш: що входить, як запропонуєш, які алергени. Тільки потім «Перевірити себе». І чесно: «Знаю» або «Ще вчу».',
    mood: 'smug',
    page: 'menu',
  },
  {
    id: 'menu-how',
    route: '/menu',
    target: ['.mv3-train-pick', '.mv3-trainer'],
    optional: true,
    title: 'Як учити правильно',
    text: 'Одна тема за раз, 10–15 хвилин щодня — а не все меню за одну ніч. Кажи вголос, ніби гостю: склад → як запропонувати → що порадити до страви. «Ще вчу» — не сором: ці страви тренажер покаже першими.',
    mood: 'neutral',
    page: 'menu',
  },
  {
    id: 'menu-allergens',
    route: '/menu',
    title: 'Алергени — без жартів',
    text: 'Тут я серйозний: алергени кожної страви знай напам\'ять. Гість питає — відповідаєш одразу й точно. Не впевнений — не вигадуй, перепитай на кухні.',
    mood: 'surprised',
    page: 'menu',
  },
  {
    id: 'menu-plan',
    route: '/menu',
    press: '[data-tour="menu-plan"]',
    target: ['[data-tour="menu-plan"]'],
    title: 'План',
    text: 'Тут видно, скільки страв ти вже знаєш і з якої теми продовжити. Тисни «Продовжити» — і йди темами по черзі. Мета — щоб смужка дійшла до кінця.',
    mood: 'happy',
    page: 'menu',
  },
  {
    id: 'schedule-tab',
    route: '/today',
    target: NAV('/schedule'),
    title: 'Графік',
    text: 'Тут твої зміни на місяць. Свій рядок перевіряй заздалегідь, щоб не дізнатися про зміну за годину до неї.',
    mood: 'neutral',
    page: 'schedule',
  },
  {
    id: 'staff-page',
    route: '/staff',
    target: ['.st3-seg'],
    optional: true,
    title: 'Персонал',
    text: 'Уся команда: хто є хто, ролі, контакти. Натиснеш на людину — відкриється профіль. А у «Днях народження» — кого й коли вітати. Свій профіль заповни сам: фото, нік, контакти — щоб команда тебе впізнавала.',
    mood: 'love',
    page: 'staff',
  },
  {
    id: 'duties-page',
    route: '/duties',
    target: ['.duties-page-tabs-v1'],
    optional: true,
    title: 'Обов\'язки',
    text: 'Хто за що відповідає на зміні і хто в якій зоні, а у «Здачі зміни» — чек-лист на вівторок. Розподіляє адміністратор, ти дивишся й запам\'ятовуєш, як заведено. На телефоні ця вкладка — у кнопці «Ще».',
    mood: 'neutral',
    page: 'duties',
  },
  {
    id: 'bye',
    route: '/menu',
    title: 'От і все!',
    text: 'Я житиму в кутку екрана. Натиснеш — щось скажу, перетягнеш — переїду. Утримаєш мене — у меню буде «Екскурсія ще раз». А тепер — до тренажера. Удачі на стажуванні!',
    mood: 'happy',
  },
];

/** Кроки для людини з такими сторінками; {name} — її ім'я. */
export function tourSteps(pages: readonly string[], name: string): TourStep[] {
  const first = name.trim().split(/\s+/)[0] || '';
  return STEPS
    .filter((step) => !step.page || pages.includes(step.page))
    .map((step) => ({
      ...step,
      // Без імені «Привіт, !» не буває.
      title: first ? step.title.replace('{name}', first) : step.title.replace(', {name}', ''),
      // Без Меню фінал веде на головну.
      route: step.id === 'bye' && !pages.includes('menu') ? '/today' : step.route,
    }));
}

/** Ключ «екскурсію пройдено» для цього акаунта (на цьому пристрої). */
export function tourDoneKey(userId: string): string {
  return `tiflis.tour.trainee.v1.${userId}`;
}
