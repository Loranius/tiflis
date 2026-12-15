/*
 * The Tiflis group bot's decisions: command parsing, roles and departments,
 * mentions, stable daily picks, horoscopes and every message text. No runtime
 * imports, so it is unit-tested from Node (`npm test`) and used by index.ts.
 *
 * Rules (spec 2026-11-23): Latin command names, Ukrainian text, «ти», teasing
 * only about work, and never any money in the chat.
 */

export type RoleKey = 'waiter' | 'bar' | 'cook' | 'chef' | 'runner' | 'hostess' | 'admin';
export type Department = 'all' | 'waiters' | 'kitchen' | 'bar' | 'hostess' | 'admins';

export interface Member {
  tgId: number;
  username: string | null;
  firstName: string;
  lastName: string | null;
  manualRole: RoleKey | null;
  portal: { name: string; role: string | null; role2: string | null } | null;
}

/** A line break, kept out of string literals (no escapes in this file). */
export const NL = String.fromCharCode(10);
/** A zero-width space: the text of a mention nobody sees. */
export const ZWSP = String.fromCharCode(0x200b);

export const ROLE_LABELS: Record<RoleKey, string> = {
  waiter: 'офіціант',
  bar: 'бармен',
  cook: 'кухар',
  chef: 'шеф',
  runner: 'ранер',
  hostess: 'хостес',
  admin: 'адмін',
};

const DEPARTMENT_ROLES: Record<Exclude<Department, 'all'>, RoleKey[]> = {
  waiters: ['waiter'],
  kitchen: ['cook', 'chef'],
  bar: ['bar'],
  hostess: ['hostess'],
  admins: ['admin'],
};

export const COMMANDS: Array<{ command: string; description: string }> = [
  { command: 'today', description: 'Хто сьогодні на зміні' },
  { command: 'lunch', description: 'Комплексний обід на сьогодні' },
  { command: 'weather', description: 'Погода у Вінниці' },
  { command: 'who', description: 'Хто сьогодні…? /who миє посуд' },
  { command: 'best', description: 'Найкращий офіціант дня' },
  { command: 'birthdays', description: 'Найближчі дні народження' },
  { command: 'horoscope', description: 'Гороскоп на сьогодні' },
  { command: 'thanks', description: 'Топ подяк місяця' },
  { command: 'notes', description: 'Збережені нотатки' },
  { command: 'roles', description: 'Хто є хто' },
  { command: 'all', description: 'Покликати всіх у чаті' },
  { command: 'stats', description: 'Статистика чату: хто скільки пише' },
  { command: 'find', description: 'Пошук повідомлень (адмін): /find слово' },
  { command: 'poll', description: 'Опитування: /poll Питання | Так | Ні' },
  { command: 'ask', description: 'Спитати ШІ: /ask яке вино до хінкалі?' },
  { command: 'menu', description: 'Кнопки під полем вводу' },
  { command: 'help', description: 'Що я вмію' },
  { command: 'note', description: 'Зберегти нотатку (адмін): /note wifi текст' },
  { command: 'delnote', description: 'Видалити нотатку (адмін)' },
  { command: 'role', description: 'Призначити роль (адмін, відповіддю)' },
];

export const HELP_TEXT = [
  '🥟 <b>Бот Тифлісу.</b> Тисни /menu — і внизу зʼявляться кнопки.',
  '',
  '<b>Робоче</b>',
  '/today — хто сьогодні на зміні',
  '/lunch — комплексний обід · /weather — погода у Вінниці',
  '/all або <i>Тифліс всі</i> — покликати всіх одним рядком (можна з причиною: <i>Тифліс всі на збори</i>)',
  '/poll Питання | Так | Ні — опитування (видно, хто як відповів)',
  '',
  '<b>Команда</b>',
  '/who миє посуд — хто сьогодні це робить (обираю з усіх у чаті)',
  '/best — найкращий офіціант дня · /birthdays — найближчі днюхи',
  '«+» або «дякую» у відповідь на повідомлення — подякувати · /thanks — топ місяця',
  '#wifi — показати нотатку · /notes — усі нотатки',
  '/roles — хто є хто · /horoscope — гороскоп · /stats — хто скільки пише',
  '',
  '<b>Для адмінів</b>',
  '/note wifi текст (або відповіддю на повідомлення) · /delnote wifi',
  '/role кухар — відповіддю на повідомлення людини; /role - — прибрати',
  '/find слово — пошук повідомлень; відповіддю на чиєсь — останні повідомлення людини',
  '💬 Можна й словами: <i>Тифліс хто на зміні</i> · <i>Тифліс обід</i> · <i>Тифліс хто миє посуд</i>',
  '🤖 Будь-яке інше питання — відповість ШІ: <i>Тифліс, яке вино до хінкалі?</i> або /ask питання',
  '🗂 Повідомлення чату я памʼятаю 90 днів — для /stats і /find. Ролі беру з порталу.',
].join(NL);

/** «/all», «/all@TiflisBot args»; null for text, or a command addressed to another bot. */
export function parseCommand(text: string, botUsername: string): { command: string; args: string } | null {
  const trimmed = (text || '').trim();
  if (!trimmed.startsWith('/')) return null;
  let space = -1;
  for (let index = 0; index < trimmed.length; index += 1) {
    if (trimmed.charCodeAt(index) <= 32) { space = index; break; }
  }
  const head = space === -1 ? trimmed.slice(1) : trimmed.slice(1, space);
  const args = space === -1 ? '' : trimmed.slice(space + 1).trim();
  const [command = '', target] = head.split('@');
  if (!command || !/^[A-Za-z_]+$/.test(command)) return null;
  if (target !== undefined && target.toLowerCase() !== botUsername.toLowerCase()) return null;
  return { command: command.toLowerCase(), args };
}

export function normalizeRole(value: string | null | undefined): RoleKey | null {
  const role = (value || '').trim().toLowerCase();
  if (role === 'barman' || role === 'bartender' || role === 'bar') return 'bar';
  if (role === 'sysadmin' || role === 'admin') return 'admin';
  if (role === 'waiter' || role === 'cook' || role === 'chef' || role === 'runner' || role === 'hostess') return role;
  return null;
}

const ROLE_WORDS: Record<string, RoleKey> = Object.fromEntries(
  Object.entries(ROLE_LABELS).map(([key, label]) => [label, key as RoleKey]),
);

export function parseRoleArg(text: string): RoleKey | 'clear' | null {
  const word = (text || '').trim().toLowerCase();
  if (word === '-' || word === '—') return 'clear';
  return ROLE_WORDS[word] ?? null;
}

/** A manual role wins on its own; otherwise the portal role and second role. */
export function rolesOf(member: Member): RoleKey[] {
  if (member.manualRole) return [member.manualRole];
  if (!member.portal) return [];
  return [normalizeRole(member.portal.role), normalizeRole(member.portal.role2)]
    .filter((role, index, all): role is RoleKey => Boolean(role) && all.indexOf(role) === index);
}

export function inDepartment(member: Member, department: Department): boolean {
  if (department === 'all') return true;
  const wanted = DEPARTMENT_ROLES[department];
  return rolesOf(member).some((role) => wanted.includes(role));
}

export function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function displayName(member: Member): string {
  const name = member.portal?.name || [member.firstName, member.lastName].filter(Boolean).join(' ');
  return name.trim() || 'Учасник';
}

export function mentionHtml(member: Member): string {
  if (member.username) return `@${member.username}`;
  return `<a href="tg://user?id=${member.tgId}">${escapeHtml(displayName(member))}</a>`;
}

/**
 * A mention nobody sees: Telegram notifies by the `tg://user` link, not by its
 * text, so a zero-width space keeps the call to one short line (owner, December 2026).
 */
export function silentMention(member: Member): string {
  return `<a href="tg://user?id=${member.tgId}">${ZWSP}</a>`;
}

/**
 * «Тифліс всі» / «/all»: one visible line per message, everyone pinged invisibly.
 * `reason` is what follows the command («Тифліс всі на збори!»). Mentions go in
 * parts of `perMessage`; the parts after the first say only «ще».
 */
export function formatCall(caller: string, title: string, reason: string, members: Member[], perMessage: number): string[] {
  const why = (reason || '').trim();
  const head = `📣 <b>${escapeHtml(caller)}</b> ${title}${why ? `: ${escapeHtml(why)}` : '!'} 👥 ${members.length}`;
  return chunk(members.map(silentMention), perMessage)
    .map((part, index) => (index === 0 ? head : '📣 ще') + part.join(''));
}

export function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

/** FNV-1a: the same seed always picks the same item. */
function hash(seed: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    value ^= seed.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

export function dailyPick<T>(items: T[], seed: string): T | null {
  if (!items.length) return null;
  return items[hash(seed) % items.length] ?? null;
}

export function isWorkingShift(code: string | null | undefined): boolean {
  const value = (code || '').trim();
  return Boolean(value) && value !== 'Х' && value !== 'О';
}

/* ─── Zodiac ─── */

const SIGNS = ['Козеріг', 'Водолій', 'Риби', 'Овен', 'Телець', 'Близнюки', 'Рак', 'Лев', 'Діва', 'Терези', 'Скорпіон', 'Стрілець'] as const;
/** First day of each sign, by month: [month, day, sign]. */
const SIGN_STARTS: Array<[number, number, string]> = [
  [1, 20, 'Водолій'], [2, 19, 'Риби'], [3, 21, 'Овен'], [4, 20, 'Телець'], [5, 21, 'Близнюки'], [6, 21, 'Рак'],
  [7, 23, 'Лев'], [8, 23, 'Діва'], [9, 23, 'Терези'], [10, 23, 'Скорпіон'], [11, 22, 'Стрілець'], [12, 22, 'Козеріг'],
];

/** From the portal's «♐ Стрілець», else from a «YYYY-MM-DD» or «MM-DD» birthday. */
export function zodiacSign(zodiac: string | null, birthday: string | null): string | null {
  const named = SIGNS.find((sign) => (zodiac || '').includes(sign));
  if (named) return named;
  const value = (birthday || '').trim();
  const [monthText = '', dayText = ''] = value.slice(-5).split('-');
  const before = value.length > 5 ? value.charAt(value.length - 6) : '-';
  if (!/^[0-9]{2}$/.test(monthText) || !/^[0-9]{2}$/.test(dayText) || before !== '-') return null;
  const month = Number(monthText);
  const day = Number(dayText);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  let sign = 'Козеріг';
  for (const [startMonth, startDay, name] of SIGN_STARTS) {
    if (month > startMonth || (month === startMonth && day >= startDay)) sign = name;
  }
  return sign;
}

/* ─── Horoscope ─── */

const BY_SIGN: Record<string, string[]> = {
  'Овен': ['Зірки кажуть: сьогодні ти першим біжиш до нового столу. Головне — не збити ранера.', 'Енергії в тебе на три зміни. Витрать її на допродаж, а не на суперечки на кухні.', 'Марс радить: менше «е-е-е», більше «рекомендую».', 'Сьогодні ти таран. Пробивай стоп-лист і настрій гостей.'],
  'Телець': ['Сьогодні тобі пощастить з тими, хто замовляє десерт. Не проґав їх.', 'Зірки радять: не сперечайся з гостем про прожарку. Просто кивай.', 'Твій день для неквапливої, але дорогої подачі.', 'Венера обіцяє добрі чайові. Але тільки якщо посміхнешся.'],
  'Близнюки': ['Сьогодні ти зможеш тримати в голові пʼять замовлень одразу. Запиши все одно.', 'Зірки радять балакати з гостями, а не з колегами на роздачі.', 'Твоя чарівність сьогодні продає вино. Користуйся.', 'Двоє в одному: офіціант і стендап. Публіка твоя.'],
  'Рак': ['Сьогодні ти відчуваєш гостя з першого погляду. Відчуй і його бажання взяти хінкалі.', 'Зірки радять не ховатися в підсобці. Зал чекає.', 'Тебе захистить панцир спокою навіть від найвибагливішого столу.', 'Місяць каже: обійми свій поднос — він твій найкращий друг сьогодні.'],
  'Лев': ['Сьогодні ти зірка залу. Сяй, але не забувай про рахунки.', 'Сонце радить: ходи так, ніби ти власник ресторану. Тільки працюй як офіціант.', 'Гості аплодуватимуть твоїй подачі. Ну, майже.', 'Твій рик сьогодні — «чи бажаєте ще щось?». Повторюй частіше.'],
  'Діва': ['Сьогодні ти помітиш крихту на скатертині за три столи. Прибери.', 'Зірки радять: перевір замовлення двічі, ти ж Діва.', 'Твій порядок сьогодні врятує зміну. І серветки.', 'Ідеальна сервіровка — твоя суперсила. Не витрачай її на сварки.'],
  'Терези': ['Сьогодні ти знайдеш баланс між швидкістю і посмішкою. Рідкісний день.', 'Зірки радять не вагатися між вином і чачею. Пропонуй обидва.', 'Твоя дипломатія сьогодні рятує стіл, що сперечається через рахунок.', 'Гармонія у залі починається з тебе. І закінчується на кухні.'],
  'Скорпіон': ['Сьогодні твій погляд продає краще за меню. Дивись уважно.', 'Зірки радять жалити лише цінами на вино.', 'Таємничість — твоя фішка. Але назву страви все-таки скажи.', 'Сьогодні ти розкусиш будь-якого гостя. Головне — не вголос.'],
  'Стрілець': ['Сьогодні ти влучаєш у ціль: кожна рекомендація — в яблучко.', 'Зірки радять не стріляти очима в колег, а замовленнями — на кухню.', 'Пригода дня: стіл на 12 без попередження. Ти впораєшся.', 'Твій оптимізм сьогодні заразний. Заражай гостей десертами.'],
  'Козеріг': ['Сьогодні ти будуєш касу цеглинка за цеглинкою. Наполегливо.', 'Зірки радять: план — це добре, але гостю теж треба посміхнутися.', 'Твоя дисципліна сьогодні тримає всю зміну. Не розслабляйся.', 'Сатурн каже: робота сама себе не зробить. Але ти зробиш.'],
  'Водолій': ['Сьогодні в тебе зʼявиться геніальна ідея подачі. Спершу спитай шефа.', 'Зірки радять бути оригінальним, але меню не переписувати.', 'Твоя дивакуватість сьогодні подобається гостям. Користуйся.', 'Свіжий погляд на старий стіл — і чайові вже інші.'],
  'Риби': ['Сьогодні ти пливеш залом, як риба у воді. Не забудь про воду для гостей.', 'Зірки радять менше мріяти біля бару, більше носити.', 'Інтуїція підкаже, хто з гостей хоче хінкалі. Усі.', 'Твоя мʼякість сьогодні рятує зміну. І нерви колег.'],
};

const GENERAL = [
  'Зірки кажуть: сьогодні все вийде, якщо ти перестанеш дивитися в телефон.',
  'Гороскоп простий: посміхайся, допродавай, не спізнюйся.',
  'Сьогодні сприятливий день для хінкалі. Як і завжди.',
  'Зірки радять: кожен стіл — шанс. Не проґав.',
  'Космос шепоче: десерт сам себе не продасть.',
  'Сьогодні ти зможеш більше, ніж учора. Але менше, ніж завтра.',
  'Знак не вказаний на порталі, тож зірки імпровізують: буде нормальна зміна.',
  'Енергія дня: бульйон гарячий, гості щедрі, кухня в гуморі.',
];

/** The day's horoscope for one person: the same answer all day. */
export function horoscope(sign: string | null, dateKey: string, tgId: number): string {
  const seed = `${dateKey}:${tgId}`;
  if (sign && BY_SIGN[sign]) return `🔮 <b>${escapeHtml(sign)}</b>: ${dailyPick(BY_SIGN[sign], seed)}`;
  return `🔮 ${dailyPick(GENERAL, seed)}`;
}

/* ─── Messages ─── */

export function formatToday(rows: Array<{ name: string; shift: string; department: string }>): string {
  if (!rows.length) return '📅 Сьогодні в графіку нікого немає. Або графік ще не заповнили.';
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    const list = groups.get(row.department) ?? [];
    list.push(`${escapeHtml(row.name)} <i>(${escapeHtml(row.shift)})</i>`);
    groups.set(row.department, list);
  }
  return ['📅 <b>Сьогодні на зміні</b>', ...[...groups].map(([department, names]) => `${NL}<b>${escapeHtml(department)}:</b> ${names.join(', ')}`)].join(NL);
}

const BEST_LINES = [
  '🏆 Рада старійшин хінкалі зібралася і вирішила: найкращий офіціант дня — {name}! Оплески!',
  '🏆 Барабанний дріб… Сьогоднішній чемпіон залу — {name}!',
  '🏆 За результатами таємного голосування (голосував я) найкращий сьогодні — {name}.',
  '🏆 Корона дня їде до {name}. Носи гідно, не загуби на роздачі.',
];

export function formatBest(name: string | null, seed = ''): string {
  if (!name) return '🏆 Сьогодні в графіку немає офіціантів. Нікого нагороджувати — корону ховаю до завтра.';
  const line = dailyPick(BEST_LINES, seed) ?? BEST_LINES[0] as string;
  // «Ірина С.» already ends the sentence: drop the line's own full stop after it.
  const template = name.trim().endsWith('.') ? line.replace('{name}.', '{name}') : line;
  return template.replace('{name}', `<b>${escapeHtml(name)}</b>`);
}

export const MONTHS_NOMINATIVE = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];

const MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];

export function formatBirthdays(rows: Array<{ name: string; month: number; day: number }>, todayKey: string): string {
  if (!rows.length) return '🎂 Найближчих днів народження немає в списку.';
  const [, monthText = '1', dayText = '1'] = todayKey.split('-');
  const today = Number(monthText) * 100 + Number(dayText);
  const lines = rows.map((row) => {
    const isToday = row.month * 100 + row.day === today;
    return `${isToday ? '🎉 <b>сьогодні</b>' : `${row.day} ${MONTHS[row.month - 1] ?? ''}`} — ${escapeHtml(row.name)}`;
  });
  return ['🎂 <b>Найближчі дні народження</b>', ...lines].join(NL);
}

export type LunchDish = { name: string; kind: string | null; emoji: string | null };

/** «/lunch»: today's set lunch from the menu, or why there is none. */
export function formatLunch(day: string | null, dishes: LunchDish[]): string {
  if (!day) return '🥗 Комплексні обіди — з понеділка по пʼятницю. Сьогодні вихідний від них 🙂';
  if (!dishes.length) return `🥗 На ${escapeHtml(day)} комплексу в меню ще немає.`;
  const lines = dishes.map((dish) => `${dish.emoji || '•'} ${dish.kind ? `<i>${escapeHtml(dish.kind)}:</i> ` : ''}${escapeHtml(dish.name)}`);
  return [`🥗 <b>Комплексний обід · ${escapeHtml(day)}</b>`, '', ...lines].join(NL);
}

export function formatRoles(members: Member[]): string {
  if (!members.length) return '👥 Я ще нікого тут не знаю. Напишіть щось у чат — і я запамʼятаю.';
  const lines = members
    .map((member) => {
      const roles = rolesOf(member).map((role) => ROLE_LABELS[role]);
      const source = member.manualRole ? ' ✍️' : '';
      return `${escapeHtml(displayName(member))} — ${roles.length ? roles.join(', ') : 'без ролі'}${source}`;
    })
    .sort((left, right) => left.localeCompare(right, 'uk'));
  return ['👥 <b>Хто є хто</b>', ...lines, '', '✍️ — роль призначена вручну'].join(NL);
}

/* ─── Who today, thanks, notes, welcome (round 2, owner, November 2026) ─── */

const WHO_LINES = [
  '☝️ Я впевнений, що {name} {q}.',
  '🤔 Я думаю, що {name} {q}.',
  '🎱 Куля каже, що {name} {q}.',
  '🔭 Зірки кажуть, що {name} {q}.',
  '🥟 Хінкалі не брешуть: {name} {q}.',
  '🎲 Кістки кинуто: {name} {q}.',
  '👀 Я все бачу. {name} {q}.',
  '📜 Рада старійшин вирішила: {name} {q}. Оскарженню не підлягає.',
];
const WHO_LINES_NO_QUESTION = [
  '🔮 Сьогоднішній обранець — {name}!',
  '🎲 Випало на {name}. Тепер живи з цим.',
  '☝️ Я обираю {name}. Без коментарів.',
];

export type WhoPick = string | { name: string; tgId: number } | null;

/**
 * «Тифліс хто миє посуд?» → the day's pick for that question, in the order
 * «{name} {question}» (as Iris answers). A pick with a Telegram id becomes a
 * link to the person.
 */
export function formatWho(question: string, pick: WhoPick, seed: string): string {
  let q = (question || '').trim();
  while (q.endsWith('?')) q = q.slice(0, -1).trim();
  if (!pick) return '🤷 Я ще нікого тут не знаю — нікого й обирати. Напишіть щось у чат, і я запамʼятаю.';
  const name = typeof pick === 'string'
    ? `<b>${escapeHtml(pick)}</b>`
    : `<a href="tg://user?id=${pick.tgId}">${escapeHtml(pick.name)}</a>`;
  const pool = q ? WHO_LINES : WHO_LINES_NO_QUESTION;
  const line = dailyPick(pool, seed) ?? pool[0] as string;
  return line.replace('{q}', escapeHtml(q)).replace('{name}', name);
}

const THANKS_WORDS = ['дякую', 'дяка', 'дякс', 'спасибі', 'спасибо', 'мерсі', 'thanks', 'thx', 'thank you'];
const THANKS_MARKS = ['+', '+1', '👍', '🙏', '❤', '❤️'];

/** A reply that thanks the person: «+», «дякую», «спасибі!», «дякую дуже». */
export function isThanks(text: string): boolean {
  let value = (text || '').trim().toLowerCase();
  if (!value || value.length > 40) return false;
  while (value && '!.)'.includes(value.charAt(value.length - 1))) value = value.slice(0, -1).trim();
  if (THANKS_MARKS.includes(value)) return true;
  return THANKS_WORDS.some((word) => value === word || value.startsWith(word + ' ') || value.startsWith(word + ','));
}

/** Thanks this month, best first; `month` in the nominative («листопад»). */
export function formatThanksTop(rows: Array<{ name: string; count: number }>, month: string): string {
  if (!rows.length) return '🙏 Цього місяця ще ніхто нікому не дякував. Відповідай «+» або «дякую» на повідомлення колеги.';
  const medals = ['🥇', '🥈', '🥉'];
  const lines = rows.map((row, index) => `${index + 1}. ${medals[index] ?? '▫️'} ${escapeHtml(row.name)} — ${row.count}`);
  return [`🙏 <b>Подяки · ${escapeHtml(month)}</b>`, ...lines].join(NL);
}

const NOTE_NAME = /^[a-z0-9_а-яіїєґʼ]+$/;

export function parseNoteName(raw: string): string | null {
  let name = (raw || '').trim().toLowerCase();
  if (name.startsWith('#')) name = name.slice(1);
  if (!name || name.length > 32 || !NOTE_NAME.test(name)) return null;
  return name;
}

/** «/note wifi текст» → name and text (text may be empty when replying to a message). */
export function parseNoteArgs(args: string): { name: string; body: string } | null {
  const trimmed = (args || '').trim();
  if (!trimmed) return null;
  let space = -1;
  for (let index = 0; index < trimmed.length; index += 1) {
    if (trimmed.charCodeAt(index) <= 32) { space = index; break; }
  }
  const name = parseNoteName(space === -1 ? trimmed : trimmed.slice(0, space));
  if (!name) return null;
  return { name, body: space === -1 ? '' : trimmed.slice(space + 1).trim() };
}

/** A message that is only «#wifi» asks for the note. */
export function parseHashtagNote(text: string): string | null {
  const trimmed = (text || '').trim();
  if (!trimmed.startsWith('#')) return null;
  return parseNoteName(trimmed);
}

export function formatNotes(names: string[]): string {
  if (!names.length) return '🗒 Нотаток ще немає. Адмін може зберегти: <code>/note wifi пароль від гостьової мережі</code>';
  return ['🗒 <b>Нотатки</b>', names.map((name) => `#${escapeHtml(name)}`).join(' '), '', 'Напиши #назва — і я покажу нотатку.'].join(NL);
}

export function formatWelcome(name: string, roleLabel: string | null): string {
  const hello = `👋 Вітаю, <b>${escapeHtml(name)}</b>! Я бот Тифлісу.`;
  if (roleLabel) return `${hello} Бачу тебе на порталі — ${escapeHtml(roleLabel)}. /help — що я вмію.`;
  return `${hello} /help — що я вмію. Адміни, признач роль: відповідай на повідомлення людини <code>/role кухар</code> або в порталі «Управління → Ролі в чаті».`;
}

/* ─── Text commands by name, like Iris (owner, December 2026) ─── */

/** «Тифліс, хто…», «тифлис кухня», «Tiflis меню». */
const BOT_NAMES = ['тифліс', 'тифлис', 'tiflis'];
const TRIM_MARKS = ',.!:;?';

function splitWords(text: string): string[] {
  const words: string[] = [];
  let current = '';
  for (const char of text || '') {
    if (char.charCodeAt(0) <= 32) {
      if (current) words.push(current);
      current = '';
    } else current += char;
  }
  if (current) words.push(current);
  return words;
}

function bare(word: string): string {
  let value = (word || '').toLowerCase();
  while (value && TRIM_MARKS.includes(value.charAt(value.length - 1))) value = value.slice(0, -1);
  return value;
}

/** Phrase (first words after the name) → command. Longer phrases are tried first. */
const TEXT_ALIASES: Array<[string, string]> = [
  ['хто сьогодні на зміні', 'today'],
  ['хто на зміні', 'today'],
  ['зміна', 'today'],
  ['сьогодні', 'today'],
  ['хто', 'who'],
  ['гороскоп', 'horoscope'],
  ['найкращий', 'best'],
  ['кращий', 'best'],
  ['герой дня', 'best'],
  ['дні народження', 'birthdays'],
  ['днюхи', 'birthdays'],
  ['що на обід', 'lunch'],
  ['комплексний обід', 'lunch'],
  ['комплекс', 'lunch'],
  ['обід', 'lunch'],
  ['обіди', 'lunch'],
  ['яка погода', 'weather'],
  ['погода', 'weather'],
  ['хто найбільше пише', 'stats'],
  ['статистика', 'stats'],
  ['топ', 'stats'],
  ['знайди', 'find'],
  ['пошук', 'find'],
  ['подяки', 'thanks'],
  ['нотатки', 'notes'],
  ['ролі', 'roles'],
  ['всі', 'all'],
  ['усі', 'all'],
  ['всіх', 'all'],
  ['меню', 'menu'],
  ['команди', 'menu'],
  ['допомога', 'menu'],
  ['шанс', 'chance'],
  ['інфа', 'chance'],
  ['ймовірність', 'chance'],
  ['опитування', 'poll'],
  ['голосування', 'poll'],
  ['вибери', 'choose'],
  ['обери', 'choose'],
];
const ALIASES_BY_LENGTH = TEXT_ALIASES
  .map(([phrase, command]) => ({ words: phrase.split(' '), command }))
  .sort((left, right) => right.words.length - left.words.length);

/**
 * «Тифліс хто миє посуд?» → { command: 'who', args: 'миє посуд?' }. Only a
 * message that starts with the bot's name counts; the name alone opens the menu.
 */
export function parseTextCommand(text: string): { command: string; args: string } | null {
  const words = splitWords(text);
  if (!words.length || !BOT_NAMES.includes(bare(words[0] as string))) return null;
  const rest = words.slice(1);
  if (!rest.length) return { command: 'menu', args: '' };
  const lowered = rest.map(bare);
  for (const alias of ALIASES_BY_LENGTH) {
    if (alias.words.length > lowered.length) continue;
    if (!alias.words.every((word, index) => lowered[index] === word)) continue;
    const args = rest.slice(alias.words.length).join(' ').trim();
    return { command: alias.command, args };
  }
  return null;
}

/** «Тифліс шанс, що завтра буде банкет» → the same percent all day. */
export function formatChance(question: string, seed: string): string {
  let q = (question || '').trim();
  while (q.endsWith('?')) q = q.slice(0, -1).trim();
  if (q.startsWith('що ')) q = q.slice(3).trim();
  if (!q) return 'Спитай так: <code>Тифліс шанс, що сьогодні буде банкет</code>';
  const percent = hash(seed) % 101;
  return `🔮 Імовірність, що ${escapeHtml(q)}, — <b>${percent}%</b>.`;
}

/** «Тифліс вибери борщ або харчо» → one of the options, the same all day. */
export function formatChoice(args: string, seed: string): string {
  const options = splitChoice(args);
  if (options.length < 2) return 'Дай мені хоча б два варіанти: <code>Тифліс вибери борщ або харчо</code>';
  const pick = dailyPick(options, seed) as string;
  return `🤔 Я обираю <b>${escapeHtml(pick)}</b>.`;
}

export function splitChoice(args: string): string[] {
  let parts = [(args || '').trim()];
  for (const separator of [' або ', ' чи ', ', ']) parts = parts.flatMap((part) => part.split(separator));
  return parts.map((part) => {
    let value = part.trim();
    while (value && TRIM_MARKS.includes(value.charAt(value.length - 1))) value = value.slice(0, -1).trim();
    return value;
  }).filter(Boolean);
}

/* ─── The button menu (/menu, /help, «Тифліс») ─── */

export interface MenuButton { text: string; callback_data: string }
export interface MenuView { text: string; keyboard: MenuButton[][] }

const BACK: MenuButton = { text: '⬅️ Назад', callback_data: 'menu:main' };
const line = (text: string, command: string, about: string) => `<code>${text}</code> · /${command} — ${about}`;

const MENU: Record<string, MenuView> = {
  main: {
    text: [
      '🥟 <b>Меню Тифлісу</b>',
      '',
      'Пиши команду з «/» або просто звертайся на імʼя:',
      '<i>Тифліс хто сьогодні миє посуд</i>',
      '',
      'Обери розділ:',
    ].join(NL),
    keyboard: [
      [{ text: '🗓 Хто на зміні', callback_data: 'do:today' }, { text: '🥗 Обід', callback_data: 'do:lunch' }],
      [{ text: '🗓 Зміна', callback_data: 'menu:shift' }, { text: '🎲 Розваги', callback_data: 'menu:fun' }],
      [{ text: '🙏 Подяки й нотатки', callback_data: 'menu:notes' }, { text: '👥 Ролі', callback_data: 'menu:roles' }],
      [{ text: '📋 Усі команди списком', callback_data: 'do:help' }],
    ],
  },
  shift: {
    text: [
      '🗓 <b>Зміна</b>',
      '',
      line('Тифліс хто на зміні', 'today', 'хто сьогодні працює'),
      line('Тифліс обід', 'lunch', 'комплексний обід на сьогодні'),
      line('Тифліс погода', 'weather', 'погода у Вінниці'),
      line('Тифліс найкращий', 'best', 'найкращий офіціант дня'),
      line('Тифліс днюхи', 'birthdays', 'найближчі дні народження'),
      line('Тифліс всі', 'all', 'покликати всіх у чаті'),
      line('Тифліс опитування Питання | Так | Ні', 'poll', 'опитування для команди'),
    ].join(NL),
    keyboard: [
      [{ text: '🗓 Хто на зміні', callback_data: 'do:today' }, { text: '🥗 Обід', callback_data: 'do:lunch' }],
      [{ text: '🌤 Погода', callback_data: 'do:weather' }],
      [{ text: '🏆 Найкращий', callback_data: 'do:best' }, { text: '🎂 Днюхи', callback_data: 'do:birthdays' }],
      [BACK],
    ],
  },
  fun: {
    text: [
      '🎲 <b>Розваги</b>',
      '',
      line('Тифліс хто миє посуд', 'who', 'обираю когось із чату'),
      line('Тифліс гороскоп', 'horoscope', 'твій гороскоп на сьогодні'),
      '<code>Тифліс шанс, що буде банкет</code> — імовірність у відсотках',
      '<code>Тифліс вибери борщ або харчо</code> — обираю за тебе',
      '',
      'Відповіді однакові весь день — переграти не вийде 😏',
    ].join(NL),
    keyboard: [[{ text: '🔮 Мій гороскоп', callback_data: 'do:horoscope' }], [BACK]],
  },
  notes: {
    text: [
      '🙏 <b>Подяки й нотатки</b>',
      '',
      '«+» або «дякую» у відповідь на повідомлення — подякувати',
      line('Тифліс подяки', 'thanks', 'топ подяк місяця'),
      '<code>#wifi</code> — показати нотатку',
      line('Тифліс нотатки', 'notes', 'усі нотатки'),
      line('Тифліс статистика', 'stats', 'хто скільки пише (сьогодні, тиждень, місяць, усе)'),
      '/find слово — пошук повідомлень за 90 днів (адмін)',
      '/note wifi текст · /delnote wifi — зберегти чи видалити (адмін)',
    ].join(NL),
    keyboard: [
      [{ text: '🙏 Топ подяк', callback_data: 'do:thanks' }, { text: '🗒 Нотатки', callback_data: 'do:notes' }],
      [{ text: '📊 Хто скільки пише', callback_data: 'do:stats' }],
      [BACK],
    ],
  },
  roles: {
    text: [
      '👥 <b>Ролі</b>',
      '',
      line('Тифліс ролі', 'roles', 'хто є хто'),
      '/role кухар — призначити роль (адмін, відповіддю на повідомлення людини)',
      '/role - — прибрати ручну роль',
      '',
      'Ролі я беру з порталу Тифлісу.',
    ].join(NL),
    keyboard: [[{ text: '👥 Хто є хто', callback_data: 'do:roles' }], [BACK]],
  },
};

export function menuView(section: string): MenuView {
  return MENU[section] ?? MENU.main as MenuView;
}

/** Commands a menu button may run: no arguments, nobody is called. */
export const MENU_ACTIONS = ['today', 'lunch', 'weather', 'stats', 'best', 'birthdays', 'horoscope', 'thanks', 'notes', 'roles', 'help'];

/** «menu:fun» → { kind: 'menu', value: 'fun' }; «do:today» → { kind: 'do', value: 'today' }. */
export function parseMenuData(data: string): { kind: 'menu' | 'do'; value: string } | null {
  const [kind, value = ''] = (data || '').split(':');
  if (kind === 'menu' && MENU[value]) return { kind, value };
  if (kind === 'do' && MENU_ACTIONS.includes(value)) return { kind, value };
  return null;
}

/* ─── The keyboard under the message field (like Iris; owner, December 2026) ─── */

/**
 * A press on one of these buttons sends its text to the chat as an ordinary
 * message; the bot reads it back by the exact label. No button calls anyone.
 */
const KEYBOARD: Array<Array<[string, string]>> = [
  [['🗓 Хто на зміні', 'today'], ['🥗 Обід', 'lunch']],
  [['🏆 Найкращий', 'best'], ['🔮 Гороскоп', 'horoscope']],
  [['🎂 Днюхи', 'birthdays'], ['🙏 Топ подяк', 'thanks']],
  [['🗒 Нотатки', 'notes'], ['👥 Хто є хто', 'roles']],
  [['🌤 Погода', 'weather'], ['📊 Статистика', 'stats'], ['📋 Усі команди', 'sections']],
];

/**
 * Buttons of earlier keyboards that people may still have on screen: a press
 * on a removed one brings up the current keyboard instead of silence.
 */
const RETIRED_BUTTONS: Record<string, string> = {
  '⛔ Стоп-лист': 'menu',
  '✖️ Сховати клавіатуру': 'hidekeyboard',
};

const KEYBOARD_COMMANDS: Record<string, string> = { ...RETIRED_BUTTONS, ...Object.fromEntries(KEYBOARD.flat()) };

export const KEYBOARD_TEXT = [
  '🥟 <b>Клавіатура Тифлісу</b> — внизу, замість звичайної.',
  '',
  'Тисни кнопку — і я відповім. Або пиши на імʼя: <i>Тифліс хто миє посуд</i>.',
  'Сховати — значком клавіатури біля поля вводу або /hidekeyboard. Повернути — /menu або просто «Тифліс».',
].join(NL);

export function replyKeyboard() {
  return {
    keyboard: KEYBOARD.map((row) => row.map(([text]) => ({ text }))),
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: 'Тифліс хто…',
  };
}

/** «🗓 Хто на зміні» (a press on the keyboard) → { command: 'today', args: '' }. */
export function parseKeyboardButton(text: string): { command: string; args: string } | null {
  const command = KEYBOARD_COMMANDS[(text || '').trim()];
  return command ? { command, args: '' } : null;
}

/* ─── Reliability (Telegram limits, retries, logs; December 2026) ─── */

/**
 * How long to wait before one retry: only for Telegram's «Too Many Requests»
 * (429), as long as it asks but no longer than `capMs`, so the webhook still
 * answers in time. null means do not retry.
 */
export function retryDelayMs(result: { ok?: boolean; error_code?: number; parameters?: { retry_after?: number } }, capMs: number): number | null {
  if (result.ok || result.error_code !== 429) return null;
  const seconds = Number(result.parameters?.retry_after ?? 1);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  const wait = Math.ceil(seconds * 1000);
  return wait <= capMs ? wait : null;
}

/** Hides the bot token in anything that goes to the logs (error texts carry request URLs). */
export function redactToken(text: string, token: string): string {
  if (!token) return text;
  return String(text ?? '').replaceAll(token, '***');
}

/** A «not in this chat» mark younger than `hours` is trusted; an older one is checked again. */
export function isFreshAbsence(absentAt: string | null | undefined, now: Date, hours = 24): boolean {
  if (!absentAt) return false;
  const at = Date.parse(absentAt);
  return Number.isFinite(at) && now.getTime() - at < hours * 3_600_000;
}

/* ─── Polls (/poll; owner, December 2026) ─── */

/** Telegram's limits for a bot's poll (10 options is accepted by every Bot API version). */
export const POLL_LIMITS = { question: 300, option: 100, maxOptions: 10 };

export const POLL_USAGE = [
  '📊 Так: <code>/poll Хто вийде в суботу? | Я | Не можу | Подумаю</code>',
  'Або: <code>Тифліс опитування Що на корпоратив? | Піца | Хінкалі</code>',
  'Спереду можна дописати <code>анонімно</code> і/або <code>кілька</code> (кілька відповідей).',
].join(NL);

export type PollDraft = { question: string; options: string[]; anonymous: boolean; multiple: boolean };

/**
 * «/poll [анонімно] [кілька] Питання | Варіант | Варіант» (or one part per line)
 * → a poll to send, or the reason it cannot be sent. Named by default: for shift
 * swaps the team needs to see who answered.
 */
export function parsePoll(args: string): { ok: true; poll: PollDraft } | { ok: false; error: string } {
  let text = (args || '').trim();
  let anonymous = false;
  let multiple = false;
  for (;;) {
    const [first = ''] = splitWords(text);
    const flag = bare(first);
    if (flag === 'анонімно' && !anonymous) anonymous = true;
    else if (flag === 'кілька' && !multiple) multiple = true;
    else break;
    text = text.slice(text.indexOf(first) + first.length).trim();
  }
  const separator = text.includes('|') ? '|' : NL;
  const parts = text.split(separator).map((part) => part.trim()).filter(Boolean);
  const [question = '', ...rest] = parts;
  const options = rest.filter((option, index) => rest.findIndex((other) => other.toLowerCase() === option.toLowerCase()) === index);
  if (!question || options.length < 2) return { ok: false, error: POLL_USAGE };
  if (question.length > POLL_LIMITS.question) return { ok: false, error: `📊 Питання задовге: до ${POLL_LIMITS.question} символів.` };
  if (options.length > POLL_LIMITS.maxOptions) return { ok: false, error: `📊 Забагато варіантів: до ${POLL_LIMITS.maxOptions}.` };
  const long = options.find((option) => option.length > POLL_LIMITS.option);
  if (long) return { ok: false, error: `📊 Варіант «${escapeHtml(long.slice(0, 30))}…» задовгий: до ${POLL_LIMITS.option} символів.` };
  return { ok: true, poll: { question, options, anonymous, multiple } };
}

/* ─── Questions to the AI (/ask, «Тифліс, …»; owner, December 2026) ─── */

/** A day's share of the free Groq plan (1000 requests a day): per person and per chat. */
export const AI_LIMITS = { perUserPerDay: 20, perChatPerDay: 150, question: 1000, answer: 3500 };

/**
 * Who the bot is when it answers. Only the question goes to the AI service:
 * never names, shifts or anything else from the portal.
 */
export const AI_SYSTEM_PROMPT = [
  'Ти — бот Тифліс у робочому Telegram-чаті команди грузинського ресторану «Тифліс» у Вінниці.',
  'Відповідай українською, на «ти», коротко: до 5 речень, якщо не просять докладніше.',
  'Допомагай з роботою в залі, на кухні й у барі: грузинська кухня, вина, сервіс, гості, рецепти, побутові питання.',
  'Можна легкий гумор про роботу, без образ.',
  'Не вигадуй факти про сам ресторан (графік, ціни, акції, людей) — скажи, що цього не знаєш, і порадь /today, /lunch або адміна.',
  'Про погоду кажи лише за даними, які тобі дали; якщо їх немає — порадь /weather.',
  'Не обговорюй зарплати й гроші співробітників.',
  'Пиши звичайним текстом без Markdown: без зірочок, решіток і таблиць.',
].join(NL);

export const AI_USAGE = [
  '🤖 Спитай мене що завгодно:',
  '<code>/ask як правильно подати хачапурі по-аджарськи?</code>',
  'Або просто: <code>Тифліс, яке вино до хінкалі?</code>',
].join(NL);

/** First words after the name that belonged to removed commands: stay quiet, as before. */
const AI_QUIET_WORDS = ['стоп', 'кухня', 'бар', 'офіціанти', 'хостес', 'адміни', 'адмін'];

/**
 * «Тифліс, яке вино до хінкалі?» → the question, when no command phrase matched
 * (parseTextCommand is tried first). null for anything else.
 */
export function parseAiQuestion(text: string): string | null {
  const words = splitWords(text);
  if (words.length < 2 || !BOT_NAMES.includes(bare(words[0] as string))) return null;
  if (AI_QUIET_WORDS.includes(bare(words[1] as string))) return null;
  return words.slice(1).join(' ').trim() || null;
}

/** The model's answer as plain chat text: Markdown marks dropped, length capped. */
export function cleanAiAnswer(text: string): string {
  const lines = String(text ?? '').split(NL).map((row) => {
    let value = row.replaceAll('**', '').replaceAll('__', '');
    while (value.startsWith('#')) value = value.slice(1);
    return value.trimEnd();
  });
  let answer = lines.join(NL).trim();
  while (answer.includes(NL + NL + NL)) answer = answer.replaceAll(NL + NL + NL, NL + NL);
  return answer.length > AI_LIMITS.answer ? answer.slice(0, AI_LIMITS.answer - 1).trimEnd() + '…' : answer;
}

/** Why a question is not sent today, or null when it may go. */
export function aiQuotaMessage(userCount: number, chatCount: number): string | null {
  if (userCount >= AI_LIMITS.perUserPerDay) return `🤖 На сьогодні твої ${AI_LIMITS.perUserPerDay} питань вичерпано. Завтра я знову весь твій.`;
  if (chatCount >= AI_LIMITS.perChatPerDay) return '🤖 Чат сьогодні вже наговорився зі мною досхочу. Повернуся завтра.';
  return null;
}

/* ─── Weather in Vinnytsia (/weather, «Тифліс погода», and for the AI; owner, December 2026) ─── */

/** Open-Meteo: free, no key. Vinnytsia city centre. */
export const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=49.2331&longitude=28.4682'
  + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation'
  + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
  + '&timezone=Europe%2FKyiv&forecast_days=2';

export type WeatherDay = { code: number; max: number; min: number; rain: number | null };
export type Weather = {
  time: string;
  now: { temp: number; feels: number; code: number; wind: number };
  today: WeatherDay;
  tomorrow: WeatherDay | null;
};

/** WMO weather codes (Open-Meteo) → emoji and words. */
const WEATHER_CODES: Array<[number[], string, string]> = [
  [[0], '☀️', 'ясно'],
  [[1], '🌤', 'переважно ясно'],
  [[2], '⛅', 'мінлива хмарність'],
  [[3], '☁️', 'хмарно'],
  [[45, 48], '🌫', 'туман'],
  [[51, 53, 55, 56, 57], '🌦', 'мряка'],
  [[61, 63, 80, 81], '🌧', 'дощ'],
  [[65, 82], '🌧', 'сильний дощ'],
  [[66, 67], '🌧', 'крижаний дощ'],
  [[71, 73, 77, 85], '🌨', 'сніг'],
  [[75, 86], '❄️', 'сильний сніг'],
  [[95], '⛈', 'гроза'],
  [[96, 99], '⛈', 'гроза з градом'],
];

const SNOW_CODES = [71, 73, 75, 77, 85, 86];

export function describeWeatherCode(code: number): { emoji: string; text: string } {
  const found = WEATHER_CODES.find(([codes]) => codes.includes(code));
  return found ? { emoji: found[1], text: found[2] } : { emoji: '🌡', text: 'без опадів' };
}

const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Open-Meteo's JSON → the few numbers the bot shows; null when anything needed is missing. */
export function parseOpenMeteo(data: unknown): Weather | null {
  // deno-lint-ignore no-explicit-any
  const json = data as any;
  const current = json?.current;
  const daily = json?.daily;
  const day = (index: number): WeatherDay | null => {
    const max = finite(daily?.temperature_2m_max?.[index]);
    const min = finite(daily?.temperature_2m_min?.[index]);
    const code = finite(daily?.weather_code?.[index]);
    if (max === null || min === null || code === null) return null;
    return { code, max, min, rain: finite(daily?.precipitation_probability_max?.[index]) };
  };
  const temp = finite(current?.temperature_2m);
  const feels = finite(current?.apparent_temperature);
  const code = finite(current?.weather_code);
  const wind = finite(current?.wind_speed_10m);
  const today = day(0);
  if (temp === null || feels === null || code === null || wind === null || !today) return null;
  return { time: String(current.time ?? ''), now: { temp, feels, code, wind }, today, tomorrow: day(1) };
}

const degrees = (value: number) => {
  const rounded = Math.round(value);
  return `${rounded > 0 ? '+' : ''}${rounded}°`;
};

function dayLine(label: string, day: WeatherDay): string {
  const sky = describeWeatherCode(day.code);
  const rain = day.rain !== null && day.rain >= 20 ? `, опади ${day.rain}%` : '';
  return `${sky.emoji} <b>${label}:</b> ${degrees(day.min)}…${degrees(day.max)}, ${sky.text}${rain}`;
}

/** «/weather»: now, today and tomorrow in Vinnytsia. */
export function formatWeather(weather: Weather | null): string {
  if (!weather) return '🌡 Не вийшло дізнатися погоду. Спробуй трохи згодом.';
  const sky = describeWeatherCode(weather.now.code);
  const lines = [
    `${sky.emoji} <b>Вінниця зараз:</b> ${degrees(weather.now.temp)} (відчувається як ${degrees(weather.now.feels)}), ${sky.text}, вітер ${Math.round(weather.now.wind)} км/год`,
    dayLine('Сьогодні', weather.today),
  ];
  if (weather.tomorrow) lines.push(dayLine('Завтра', weather.tomorrow));
  const coldTip = weather.now.feels <= -5 ? '🧣 Одягайтеся тепліше дорогою на зміну.' : '';
  const wet = [weather.today, weather.tomorrow].filter((day): day is WeatherDay => Boolean(day) && (day?.rain ?? 0) >= 60);
  // Snow wants boots, not an umbrella.
  const snowy = wet.some((day) => SNOW_CODES.includes(day.code));
  const rainTip = !wet.length ? '' : snowy ? '❄️ Сніжно й слизько — обережно дорогою.' : '☂️ Не забудь парасолю.';
  return [...lines, coldTip || rainTip].filter(Boolean).join(NL);
}

/** The same numbers as one plain line, for the AI's context. */
export function weatherContext(weather: Weather): string {
  const part = (label: string, day: WeatherDay) => `${label}: від ${degrees(day.min)} до ${degrees(day.max)}, ${describeWeatherCode(day.code).text}${day.rain !== null ? `, ймовірність опадів ${day.rain}%` : ''}`;
  const now = `зараз ${degrees(weather.now.temp)}, відчувається як ${degrees(weather.now.feels)}, ${describeWeatherCode(weather.now.code).text}, вітер ${Math.round(weather.now.wind)} км/год`;
  return [`Погода у Вінниці (Open-Meteo, ${weather.time}): ${now}`, part('сьогодні', weather.today), weather.tomorrow ? part('завтра', weather.tomorrow) : ''].filter(Boolean).join('; ') + '.';
}

const WEATHER_WORDS = ['погод', 'дощ', 'сніг', 'снiг', 'мороз', 'холодн', 'тепло', 'спека', 'спекот', 'парасол', 'температур', 'градус', 'вітер', 'вітря', 'гроза', 'туман', 'ожелед', 'одягнут', 'вдягнут', 'weather'];

/** A question about the weather: the AI gets today's forecast with it. */
export function mentionsWeather(text: string): boolean {
  const value = (text || '').toLowerCase();
  return WEATHER_WORDS.some((word) => value.includes(word));
}

/* ─── Chat statistics and message search (/stats, /find; owner, December 2026) ─── */

/** How long messages are kept (the nightly job in the database forgets older ones). */
export const MESSAGE_KEEP_DAYS = 90;
export const FIND_LIMIT = 10;

/** What a message is, for the statistics: only text and captions are stored. */
// deno-lint-ignore no-explicit-any
export function messageKind(message: any): string {
  if (message?.text) return 'text';
  for (const kind of ['photo', 'video', 'voice', 'video_note', 'sticker', 'animation', 'document', 'audio', 'poll', 'location', 'contact']) {
    if (message?.[kind]) return kind;
  }
  return 'other';
}

// deno-lint-ignore no-explicit-any
export function messageText(message: any): string | null {
  const text = String(message?.text ?? message?.caption ?? '').trim();
  return text ? text.slice(0, 4000) : null;
}

/** Whether a message is worth keeping: people's posts, not joins, leaves or pins. */
// deno-lint-ignore no-explicit-any
export function isStoredMessage(message: any): boolean {
  if (!message?.from || message.from.is_bot) return false;
  if (message.new_chat_members || message.left_chat_member || message.pinned_message || message.new_chat_title) return false;
  return Boolean(messageText(message)) || messageKind(message) !== 'other';
}

export type StatsPeriod = { key: 'day' | 'week' | 'month' | 'all'; label: string };

const PERIOD_WORDS: Array<[string[], StatsPeriod]> = [
  [['сьогодні', 'день', 'today', 'day'], { key: 'day', label: 'сьогодні' }],
  [['тиждень', 'тижня', 'week', '7'], { key: 'week', label: 'за 7 днів' }],
  [['усе', 'все', 'всі', 'all', 'увесь', 'весь'], { key: 'all', label: `за ${MESSAGE_KEEP_DAYS} днів` }],
  [['місяць', 'місяця', 'month', '30'], { key: 'month', label: 'за 30 днів' }],
];

/** «/stats тиждень» → the period; anything unknown means the last 30 days. */
export function parseStatsPeriod(args: string): StatsPeriod {
  const words = splitWords(args).map(bare);
  for (const [names, period] of PERIOD_WORDS) {
    if (words.some((word) => names.includes(word))) return period;
  }
  return { key: 'month', label: 'за 30 днів' };
}

/** Where the period starts: Kyiv midnight for «сьогодні», N days back otherwise, null for everything kept. */
export function periodSince(period: StatsPeriod, now: Date, kyivMidnight: Date): Date | null {
  if (period.key === 'day') return kyivMidnight;
  if (period.key === 'week') return new Date(now.getTime() - 7 * 86_400_000);
  if (period.key === 'month') return new Date(now.getTime() - 30 * 86_400_000);
  return null;
}

const WEEKDAYS = ['', 'понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота', 'неділя'];

function busiest(counts: Record<string, number>): string | null {
  let best: string | null = null;
  for (const [key, count] of Object.entries(counts)) {
    if (best === null || count > (counts[best] ?? 0) || (count === counts[best] && Number(key) < Number(best))) best = key;
  }
  return best;
}

export type ChatStats = { total: number; people: number; top: Array<{ name: string; count: number }>; hours: Record<string, number>; weekdays: Record<string, number> };

/** «/stats»: totals, the top ten writers, and when the chat is busiest. */
export function formatStats(stats: ChatStats, period: StatsPeriod): string {
  if (!stats.total) return `📊 ${period.key === 'day' ? 'Сьогодні в чаті ще тихо.' : `Повідомлень ${escapeHtml(period.label)} ще немає.`} Я рахую з дня, коли мене цього навчили.`;
  const medals = ['🥇', '🥈', '🥉'];
  const lines = stats.top.map((row, index) => `${index + 1}. ${medals[index] ?? '▫️'} ${escapeHtml(row.name)} — ${row.count}`);
  const hour = busiest(stats.hours);
  const day = busiest(stats.weekdays);
  const when = [
    hour !== null ? `найактивніше о ${hour.padStart(2, '0')}:00–${String((Number(hour) + 1) % 24).padStart(2, '0')}:00` : '',
    day !== null && period.key !== 'day' ? `найбалакучіший день — ${WEEKDAYS[Number(day)] ?? ''}` : '',
  ].filter(Boolean).join(', ');
  return [
    `📊 <b>Статистика чату · ${escapeHtml(period.label)}</b>`,
    `Повідомлень: <b>${stats.total}</b> · людей: <b>${stats.people}</b>`,
    '',
    ...lines,
    ...(when ? ['', `🕐 ${when}`] : []),
    '',
    '<i>/stats сьогодні · тиждень · місяць · усе</i>',
  ].join(NL);
}

/** «/find хінкалі @olena» → the words to look for and, optionally, whose messages. */
export function parseFindArgs(args: string): { query: string; username: string | null } {
  let username: string | null = null;
  const words = splitWords(args).filter((word) => {
    if (!username && word.startsWith('@') && word.length > 1) {
      username = word.slice(1).toLowerCase();
      return false;
    }
    return true;
  });
  return { query: words.join(' ').trim().slice(0, 100), username };
}

/** An ILIKE pattern that matches the words literally (no wildcards from the user). */
export function likePattern(query: string): string {
  const slash = String.fromCharCode(92);
  return `%${query.replaceAll(slash, slash + slash).replaceAll('%', slash + '%').replaceAll('_', slash + '_')}%`;
}

/** A link that opens the message in a supergroup (members only); null for a basic group. */
export function messageLink(chatId: number, messageId: number): string | null {
  const id = String(chatId);
  return id.startsWith('-100') ? `https://t.me/c/${id.slice(4)}/${messageId}` : null;
}

export type FoundMessage = { name: string; when: string; text: string | null; kind: string; link: string | null };

const KIND_LABELS: Record<string, string> = {
  photo: '📷 фото', video: '🎬 відео', voice: '🎤 голосове', video_note: '⏺ кружечок', sticker: '🏷 стікер',
  animation: '🎞 GIF', document: '📎 файл', audio: '🎵 аудіо', poll: '📊 опитування', location: '📍 локація', contact: '👤 контакт',
};

function snippet(text: string, query: string, size = 140): string {
  const flat = text.split(NL).join(' ');
  if (flat.length <= size) return flat;
  const at = query ? flat.toLowerCase().indexOf(query.toLowerCase()) : -1;
  const start = at > 40 ? at - 40 : 0;
  const piece = flat.slice(start, start + size).trim();
  return `${start > 0 ? '…' : ''}${piece}${start + size < flat.length ? '…' : ''}`;
}

/** «/find»: the newest matches first, each with who, when and a link. */
export function formatFind(query: string, who: string | null, rows: FoundMessage[]): string {
  const about = [query ? `«${escapeHtml(query)}»` : '', who ? `від ${escapeHtml(who)}` : ''].filter(Boolean).join(' ');
  if (!rows.length) return `🔎 Нічого не знайшов${about ? ` ${about}` : ''} за останні ${MESSAGE_KEEP_DAYS} днів.`;
  const lines = rows.map((row) => {
    const body = row.text ? escapeHtml(snippet(row.text, query)) : (KIND_LABELS[row.kind] ?? 'повідомлення');
    const open = row.link ? ` <a href="${row.link}">↗</a>` : '';
    return `<b>${escapeHtml(row.when)}</b> · ${escapeHtml(row.name)}${open}${NL}${body}`;
  });
  return [`🔎 <b>Знайшов ${about}</b> (нові зверху, до ${FIND_LIMIT}):`, '', lines.join(NL + NL)].join(NL);
}

export const FIND_USAGE = [
  '🔎 Пошук повідомлень за останні 90 днів:',
  '<code>/find банкет</code> — де згадували слово',
  '<code>/find банкет @username</code> — лише від цієї людини',
  'Відповідаю <code>/find</code> на чиєсь повідомлення — покажу останні повідомлення людини.',
].join(NL);
