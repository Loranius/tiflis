/*
 * Екскурсія Хінкалика для стажера: що він показує і що каже на кожному кроці.
 * Без імпортів (крім типів) навмисно: файл тестується з Node (`npm test`).
 *
 * Тон тут м'якший, ніж у звичайних репліках: людина перший день у команді.
 * Підколки — лише легкі й лише про роботу.
 */

import type { Mood } from './lines';

/** Сторінки, які бачить екскурсія (ключі з src/lib/acl.ts). */
export type TourPage = 'today' | 'menu' | 'training' | 'schedule' | 'staff' | 'duties';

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
    title: 'Меню',
    text: 'Тут усі страви закладу: фото, склад, ціна, алергени. Це твій довідник — гість питає, а ти за секунду знаходиш відповідь. Ходімо, покажу.',
    mood: 'smug',
    page: 'menu',
  },
  {
    id: 'menu-guide',
    route: '/menu',
    target: ['.mv3-search'],
    optional: true,
    title: 'Довідник',
    text: 'Шукай за назвою, складником або алергеном. Тисни на страву — відкриється картка: що це, склад і подача, як запропонувати гостю і до чого порадити.',
    mood: 'happy',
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
    id: 'training-tab',
    route: '/today',
    target: NAV('/training'),
    title: 'А це — Навчання',
    text: 'Найважливіша вкладка для стажера. Тут курс офіціанта з нуля, правила нашого закладу і тренажер меню. Без цього в зал не випустять, тож тут ти проводитимеш найбільше часу.',
    mood: 'love',
    page: 'training',
  },
  {
    id: 'training-course',
    route: '/training',
    press: '[data-tour="training-course"]',
    target: ['[data-tour="training-hero"]'],
    optional: true,
    title: 'Курс: урок за уроком',
    text: 'Читаєш урок — як зустріти гостя, прийняти замовлення, сервірувати стіл — і проходиш короткий тест. Усі відповіді правильні — урок пройдено. Не вийшло — перечитай і спробуй ще раз, це нормально.',
    mood: 'happy',
    page: 'training',
  },
  {
    id: 'training-rules',
    route: '/training',
    title: 'Правила закладу',
    text: 'Після загальних уроків — наші власні правила, їх пише адміністратор. Якщо в нас заведено інакше, ніж у загальному уроці, — правило закладу головніше.',
    mood: 'neutral',
    page: 'training',
  },
  {
    id: 'training-menu',
    route: '/training',
    press: '[data-tour="training-menu"]',
    target: ['[data-tour="training-menu-plan"]'],
    optional: true,
    title: 'Тренажер меню',
    text: 'Тут видно, скільки страв ти вже знаєш і з якої теми продовжити. Картка показує страву — спершу згадай сам: склад, як запропонуєш, алергени. Тільки потім відкривай відповідь і чесно тисни «Знаю» або «Ще вчу».',
    mood: 'smug',
    page: 'training',
  },
  {
    id: 'menu-how',
    route: '/training',
    target: ['.tr-how'],
    optional: true,
    title: 'Як учити правильно',
    text: 'Одна тема за раз, 10–15 хвилин щодня — а не все меню за одну ніч. Кажи вголос, ніби гостю. «Ще вчу» — не сором: ці страви тренажер покаже першими.',
    mood: 'neutral',
    page: 'training',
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
    route: '/training',
    title: 'От і все!',
    text: 'Я житиму в кутку екрана. Натиснеш — щось скажу, перетягнеш — переїду. Утримаєш мене — у меню буде «Екскурсія ще раз». А тепер — перший урок. Удачі на стажуванні!',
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
      // Без Навчання фінал веде на головну.
      route: step.id === 'bye' && !pages.includes('training') ? '/today' : step.route,
    }));
}

/** Ключ «екскурсію пройдено» для цього акаунта (на цьому пристрої). */
export function tourDoneKey(userId: string): string {
  return `tiflis.tour.trainee.v1.${userId}`;
}
