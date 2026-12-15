import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFind,
  formatStats,
  isStoredMessage,
  likePattern,
  messageKind,
  messageLink,
  messageText,
  parseFindArgs,
  parseStatsPeriod,
  periodSince,
  describeWeatherCode,
  formatWeather,
  mentionsWeather,
  parseOpenMeteo,
  weatherContext,
  parseKeyboardButton as parseKeyboardButtonForWeather,
  AI_LIMITS,
  aiQuotaMessage,
  cleanAiAnswer,
  parseAiQuestion,
  parsePoll,
  POLL_LIMITS,
  retryDelayMs,
  redactToken,
  isFreshAbsence,
  parseKeyboardButton,
  MENU_ACTIONS,
  replyKeyboard,
  chunk,
  dailyPick,
  formatBest,
  formatBirthdays,
  formatRoles,
  formatLunch,
  formatNotes,
  formatThanksTop,
  formatWelcome,
  formatWho,
  formatChance,
  formatChoice,
  menuView,
  parseMenuData,
  parseTextCommand,
  splitChoice,
  isThanks,
  parseHashtagNote,
  parseNoteArgs,
  parseNoteName,
  formatToday,
  HELP_TEXT,
  COMMANDS,
  horoscope,
  inDepartment,
  isWorkingShift,
  formatCall,
  mentionHtml,
  silentMention,
  parseCommand,
  parseRoleArg,
  rolesOf,
  zodiacSign,
  type Member,
  type RoleKey,
} from '../supabase/functions/tiflis-telegram-bot/logic.ts';

test('parseCommand', () => {
  assert.deepEqual(parseCommand('/all', 'TiflisBot'), { command: 'all', args: '' });
  assert.deepEqual(parseCommand('/all@TiflisBot ', 'TiflisBot'), { command: 'all', args: '' });
  assert.deepEqual(parseCommand('/ALL@tiflisbot', 'TiflisBot'), { command: 'all', args: '' });
  assert.equal(parseCommand('/all@OtherBot', 'TiflisBot'), null);
  assert.deepEqual(parseCommand('/role кухар', 'TiflisBot'), { command: 'role', args: 'кухар' });
  assert.equal(parseCommand('привіт /all', 'TiflisBot'), null);
  assert.equal(parseCommand('', 'TiflisBot'), null);
});

const m = (role: string | null, role2: string | null = null, manual: RoleKey | null = null): Member =>
  ({ tgId: 1, username: null, firstName: 'A', lastName: null, manualRole: manual, portal: role ? { name: 'A', role, role2 } : null });

test('roles and departments', () => {
  assert.deepEqual(rolesOf(m('waiter', 'barman')), ['waiter', 'bar']);
  assert.ok(inDepartment(m('waiter', 'barman'), 'bar'));
  assert.ok(inDepartment(m(null, null, 'cook'), 'kitchen'));
  assert.ok(inDepartment(m('chef'), 'kitchen'));
  assert.ok(inDepartment(m('sysadmin'), 'admins'));
  assert.ok(inDepartment(m(null), 'all'));
  assert.deepEqual(rolesOf(m('waiter', null, 'cook')), ['cook']);
  assert.deepEqual(rolesOf(m(null)), []);
  assert.equal(parseRoleArg('Кухар'), 'cook');
  assert.equal(parseRoleArg(' бармен '), 'bar');
  assert.equal(parseRoleArg('-'), 'clear');
  assert.equal(parseRoleArg('космонавт'), null);
});

test('mentions escape names and fall back to text mentions', () => {
  const plain: Member = { tgId: 42, username: null, firstName: 'Ан<я> & Ко', lastName: null, manualRole: null, portal: null };
  assert.equal(mentionHtml(plain), '<a href="tg://user?id=42">Ан&lt;я&gt; &amp; Ко</a>');
  assert.equal(mentionHtml({ ...plain, username: 'anya' }), '@anya');
  assert.equal(mentionHtml({ ...plain, firstName: '' }), '<a href="tg://user?id=42">Учасник</a>');
  assert.equal(chunk([1, 2, 3, 4, 5], 2).length, 3);
  assert.deepEqual(chunk([], 40), []);
});

test('a call to everyone is one short line with invisible mentions', () => {
  const people: Member[] = [1, 2, 3].map((tgId) => ({ tgId, username: tgId === 2 ? 'anya' : null, firstName: 'X', lastName: null, manualRole: null, portal: null }));
  assert.equal(silentMention(people[1] as Member), '<a href="tg://user?id=2">\u200b</a>');
  const [one, ...rest] = formatCall('Ді<ма>', 'кличе всіх', '', people, 40);
  assert.equal(rest.length, 0);
  assert.ok((one as string).startsWith('📣 <b>Ді&lt;ма&gt;</b> кличе всіх! 👥 3<a href="tg://user?id=1">'));
  assert.ok(!(one as string).includes('@anya'), 'nobody is spelled out');
  assert.equal((one as string).split('tg://user?id=').length - 1, 3);
  assert.ok(formatCall('Діма', 'кличе всіх', ' на збори! ', people, 40)[0]?.startsWith('📣 <b>Діма</b> кличе всіх: на збори! 👥 3'));
  const parts = formatCall('Діма', 'кличе всіх', '', people, 2);
  assert.equal(parts.length, 2);
  assert.ok(parts[1]?.startsWith('📣 ще<a'));
  assert.deepEqual(formatCall('Діма', 'кличе всіх', '', [], 40), []);
});

test('daily picks and horoscopes are stable and empty-safe', () => {
  assert.equal(dailyPick(['a', 'b', 'c'], 'chat:2026-11-23'), dailyPick(['a', 'b', 'c'], 'chat:2026-11-23'));
  assert.equal(dailyPick([], 'x'), null);
  const seen = new Set(Array.from({ length: 40 }, (_, i) => dailyPick(['a', 'b', 'c'], `seed${i}`)));
  assert.ok(seen.size > 1, 'varies by seed');
  assert.equal(horoscope('Стрілець', '2026-11-23', 7), horoscope('Стрілець', '2026-11-23', 7));
  assert.ok(horoscope(null, '2026-11-23', 7).length > 20);
  for (const sign of ['Овен', 'Телець', 'Близнюки', 'Рак', 'Лев', 'Діва', 'Терези', 'Скорпіон', 'Стрілець', 'Козеріг', 'Водолій', 'Риби']) {
    assert.ok(horoscope(sign, '2026-11-23', 1).includes(sign), sign);
  }
});

test('zodiac from the portal field or the birthday', () => {
  assert.equal(zodiacSign('♐ Стрілець', null), 'Стрілець');
  assert.equal(zodiacSign(null, '1995-08-10'), 'Лев');
  assert.equal(zodiacSign(null, '12-25'), 'Козеріг');
  assert.equal(zodiacSign(null, '1990-01-19'), 'Козеріг');
  assert.equal(zodiacSign(null, '1990-01-20'), 'Водолій');
  assert.equal(zodiacSign(null, null), null);
  assert.equal(zodiacSign('щось', 'abc'), null);
});

test('best waiter line never doubles the full stop of an abbreviated name', () => {
  for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l']) {
    const text = formatBest('Ірина С.', seed);
    assert.match(text, /Ірина С\./);
    assert.doesNotMatch(text, /\.<\/b>\./, `seed ${seed}: ${text}`);
  }
});

test('friendly empty answers, escaping and no money', () => {
  assert.match(formatBest(null), /нікого|немає/i);
  assert.match(formatBest('Ді<ма'), /Ді&lt;ма/);
  assert.match(formatToday([]), /нікого|немає/i);
  assert.match(formatToday([{ name: 'Ді<ма', shift: 'Р', department: 'Офіціанти' }]), /Ді&lt;ма/);
  assert.match(formatBirthdays([], '2026-11-23'), /немає|нікого/i);
  assert.match(formatBirthdays([{ name: 'Оля', month: 11, day: 23 }], '2026-11-23'), /сьогодні/i);
  assert.match(formatRoles([m('waiter')]), /офіціант/i);
  assert.doesNotMatch(HELP_TEXT, /₴|грн/);
  assert.ok(COMMANDS.every((c) => /^[a-z]+$/.test(c.command) && c.description.length > 3));
  assert.equal(isWorkingShift('Х'), false);
  assert.equal(isWorkingShift('О'), false);
  assert.equal(isWorkingShift(''), false);
  assert.equal(isWorkingShift('СН/Б'), true);
});

test('formatLunch: today\'s dishes in order, weekend and empty days explained', () => {
  const text = formatLunch('четвер', [
    { name: 'Грибний суп', kind: 'Суп', emoji: '🍄' },
    { name: 'Філе хека <з> сочевицею', kind: 'Основне', emoji: null },
  ]);
  assert.match(text, /Комплексний обід · четвер/);
  assert.ok(text.indexOf('Грибний суп') < text.indexOf('Філе хека'));
  assert.match(text, /🍄 <i>Суп:<\/i> Грибний суп/);
  assert.match(text, /• <i>Основне:<\/i> Філе хека &lt;з&gt; сочевицею/);
  assert.match(formatLunch(null, []), /понеділка по пʼятницю/);
  assert.match(formatLunch('середа', []), /ще немає/);
  assert.doesNotMatch(text, /грн|₴/);
});

test('retired commands are gone: no stop list, no department calls; /all and /lunch stay', () => {
  const names = COMMANDS.map((command) => command.command);
  for (const name of ['stop', 'stopadd', 'stopdel', 'waiters', 'kitchen', 'bar', 'hostess', 'admins']) {
    assert.ok(!names.includes(name), name);
    assert.doesNotMatch(HELP_TEXT, new RegExp(`/${name}\\b`), name);
  }
  assert.ok(names.includes('all'));
  assert.ok(names.includes('lunch'));
  assert.equal(names[0], 'today', 'the most used command comes first in the «/» menu');
  assert.equal(parseTextCommand('Тифліс стоп хачапурі'), null);
  assert.equal(parseTextCommand('Тифліс кухня'), null);
  assert.ok(HELP_TEXT.split(String.fromCharCode(10)).length <= 22, 'help stays short');
});

test('isThanks: a plus or a thank-you reply counts, ordinary text does not', () => {
  for (const text of ['+', '+1', '👍', 'дякую', 'Дякую!', 'дякую дуже', 'Спасибі', 'спасибо)', 'дяка', 'thanks', 'мерсі']) {
    assert.equal(isThanks(text), true, text);
  }
  for (const text of ['', '++ нормально', 'дякуючи тобі ми запізнились', 'плюс мінус', 'не дякую', '+380671234567', 'дякую'.repeat(20)]) {
    assert.equal(isThanks(text), false, text);
  }
});

test('note names: one word, letters, digits or underscore, lower case, up to 32', () => {
  assert.equal(parseNoteName('WiFi'), 'wifi');
  assert.equal(parseNoteName('#Правила'), 'правила');
  assert.equal(parseNoteName('код_дверей'), 'код_дверей');
  assert.equal(parseNoteName('два слова'), null);
  assert.equal(parseNoteName(''), null);
  assert.equal(parseNoteName('a'.repeat(33)), null);
  assert.equal(parseNoteName('wi-fi'), null);
});

test('parseNoteArgs splits the name from the text, keeping line breaks', () => {
  const nl = String.fromCharCode(10);
  assert.deepEqual(parseNoteArgs('wifi Tiflis_Guest / пароль 1234'), { name: 'wifi', body: 'Tiflis_Guest / пароль 1234' });
  assert.deepEqual(parseNoteArgs('правила' + nl + '1. Не спізнюватись'), { name: 'правила', body: '1. Не спізнюватись' });
  assert.deepEqual(parseNoteArgs('wifi'), { name: 'wifi', body: '' });
  assert.equal(parseNoteArgs(''), null);
  assert.equal(parseNoteArgs('погана-назва текст'), null);
});

test('parseHashtagNote: a message that is just #name asks for that note', () => {
  assert.equal(parseHashtagNote('#wifi'), 'wifi');
  assert.equal(parseHashtagNote('  #Правила  '), 'правила');
  assert.equal(parseHashtagNote('#wifi будь ласка'), null);
  assert.equal(parseHashtagNote('дивись #wifi'), null);
  assert.equal(parseHashtagNote('#'), null);
});

test('formatWho names the pick and repeats the question without a trailing ?', () => {
  const text = formatWho('миє посуд?', 'Оксана', 'seed');
  assert.match(text, /Оксана/);
  assert.match(text, /миє посуд/);
  assert.doesNotMatch(text, /посуд\?/);
  assert.match(formatWho('', 'Оксана', 'seed'), /Оксана/);
  assert.match(formatWho('миє посуд', null, 'seed'), /нікого/i);
});

test('formatThanksTop ranks people and says when nobody was thanked', () => {
  const text = formatThanksTop([{ name: 'Оксана', count: 5 }, { name: 'Іра', count: 2 }], 'листопад');
  assert.match(text, /листопад/);
  assert.match(text, /1\. .*Оксана.*5/);
  assert.match(text, /2\. .*Іра.*2/);
  assert.match(formatThanksTop([], 'листопад'), /ще ніхто/i);
});

test('formatWelcome greets by name and asks for a role only when it is unknown', () => {
  assert.match(formatWelcome('Вікторія', null), /Вікторія/);
  assert.match(formatWelcome('Вікторія', null), /роль/);
  const known = formatWelcome('Оксана', 'офіціант');
  assert.match(known, /офіціант/);
  assert.doesNotMatch(known, /признач/);
});

test('formatNotes lists saved notes as hashtags', () => {
  assert.match(formatNotes(['wifi', 'правила']), /#wifi/);
  assert.match(formatNotes([]), /немає/i);
});

test('new commands are in the menu and help', () => {
  const names = COMMANDS.map((command) => command.command);
  for (const name of ['who', 'thanks', 'note', 'notes', 'delnote']) assert.ok(names.includes(name), name);
  assert.match(HELP_TEXT, /who/);
  assert.match(HELP_TEXT, /#wifi/);
});

test('parseTextCommand: «Тифліс …» in plain text, like Iris', () => {
  assert.deepEqual(parseTextCommand('Тифліс хто миє посуд?'), { command: 'who', args: 'миє посуд?' });
  assert.deepEqual(parseTextCommand('тифліс, хто герой дня'), { command: 'who', args: 'герой дня' });
  assert.deepEqual(parseTextCommand('Тифліс хто на зміні'), { command: 'today', args: '' });
  assert.deepEqual(parseTextCommand('Тифліс гороскоп'), { command: 'horoscope', args: '' });
  assert.deepEqual(parseTextCommand('Тифліс обід'), { command: 'lunch', args: '' });
  assert.deepEqual(parseTextCommand('Тифліс, що на обід?'), { command: 'lunch', args: '' });
  assert.deepEqual(parseTextCommand('Тифліс всі'), { command: 'all', args: '' });
  assert.deepEqual(parseTextCommand('Тифліс!'), { command: 'menu', args: '' });
  assert.deepEqual(parseTextCommand('Тифліс шанс, що буде банкет'), { command: 'chance', args: 'що буде банкет' });
  assert.equal(parseTextCommand('Тифліс як справи'), null);
  assert.equal(parseTextCommand('я сьогодні в Тифліс хто'), null);
  assert.equal(parseTextCommand('хто миє посуд'), null);
  assert.equal(parseTextCommand(''), null);
});

test('formatWho answers «{name} {question}» with varied lines and links a chat member', () => {
  const text = formatWho('миє посуд', { name: 'Оксана', tgId: 42 }, 'seed');
  assert.match(text, /tg:\/\/user\?id=42/);
  assert.match(text, /Оксана<\/a> миє посуд/);
  const lines = new Set(Array.from({ length: 40 }, (_, index) => formatWho('миє посуд', 'Оксана', `seed${index}`).split('Оксана')[0]));
  assert.ok(lines.size >= 4, 'several opening phrases');
  assert.match(formatWho('x', { name: 'Ді<ма', tgId: 1 }, 's'), /Ді&lt;ма/);
});

test('chance and choice are stable for the day and ask for input when it is missing', () => {
  assert.equal(formatChance('що буде банкет', 'a'), formatChance('що буде банкет', 'a'));
  assert.match(formatChance('що буде банкет?', 'a'), /буде банкет, — <b>\d{1,3}%<\/b>/);
  assert.match(formatChance('', 'a'), /Спитай/);
  assert.deepEqual(splitChoice('борщ або харчо чи солянка, хінкалі!'), ['борщ', 'харчо', 'солянка', 'хінкалі']);
  assert.match(formatChoice('борщ або харчо', 'a'), /<b>(борщ|харчо)<\/b>/);
  assert.match(formatChoice('борщ', 'a'), /два варіанти/);
});

test('menu: every button leads to a section or an allowed action, and back to the main menu', () => {
  const main = menuView('main');
  assert.match(main.text, /Тифліс хто/);
  for (const section of main.keyboard.flat()) {
    assert.ok(parseMenuData(section.callback_data), section.callback_data);
    const view = section.callback_data.startsWith('menu:') ? menuView(section.callback_data.slice(5)) : main;
    for (const button of view.keyboard.flat()) {
      assert.ok(parseMenuData(button.callback_data), button.callback_data);
      assert.ok(button.callback_data.length <= 64);
    }
  }
  assert.equal(parseMenuData('do:all'), null, 'nobody is called from a button');
  assert.equal(parseMenuData('morakx_approve:1'), null);
  assert.equal(menuView('nope').text, main.text);
  assert.ok(COMMANDS.some((command) => command.command === 'menu'));
  assert.match(HELP_TEXT, /Тифліс хто/);
});

test('keyboard: every button is read back as a command, and nothing else is', () => {
  const allowed = new Set([...MENU_ACTIONS, 'sections', 'hidekeyboard']);
  const buttons = replyKeyboard().keyboard.flat();
  assert.ok(buttons.length >= 8);
  for (const button of buttons) {
    const parsed = parseKeyboardButton(button.text);
    assert.ok(parsed && allowed.has(parsed.command), button.text);
  }
  assert.deepEqual(parseKeyboardButton('  🗓 Хто на зміні '), { command: 'today', args: '' });
  assert.equal(parseKeyboardButton('Хто на зміні'), null);
  assert.equal(parseKeyboardButton('привіт'), null);
  // An old keyboard still on someone's screen: the removed stop button brings the new keyboard.
  assert.deepEqual(parseKeyboardButton('⛔ Стоп-лист'), { command: 'menu', args: '' });
  assert.ok(!buttons.some((button) => button.text.includes('Стоп')));
});

test('retryDelayMs waits only for 429, within the cap', () => {
  assert.equal(retryDelayMs({ ok: true }, 5000), null);
  assert.equal(retryDelayMs({ ok: false, error_code: 400 }, 5000), null);
  assert.equal(retryDelayMs({ ok: false, error_code: 429, parameters: { retry_after: 3 } }, 5000), 3000);
  assert.equal(retryDelayMs({ ok: false, error_code: 429 }, 5000), 1000);
  assert.equal(retryDelayMs({ ok: false, error_code: 429, parameters: { retry_after: 30 } }, 5000), null);
});

test('redactToken hides the token in request URLs', () => {
  const token = '123456:ABC-def_ghi';
  assert.equal(redactToken('error sending request for url (https://api.telegram.org/bot123456:ABC-def_ghi/sendMessage)', token), 'error sending request for url (https://api.telegram.org/bot***/sendMessage)');
  assert.equal(redactToken('plain', ''), 'plain');
});

test('isFreshAbsence trusts a mark for a day', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  assert.equal(isFreshAbsence('2026-12-10T01:00:00Z', now), true);
  assert.equal(isFreshAbsence('2026-12-09T11:00:00Z', now), false);
  assert.equal(isFreshAbsence(null, now), false);
  assert.equal(isFreshAbsence('not a date', now), false);
});

test('parsePoll reads question, options and flags', () => {
  const plain = parsePoll('Хто вийде в суботу? | Я | Не можу | я');
  assert.deepEqual(plain, { ok: true, poll: { question: 'Хто вийде в суботу?', options: ['Я', 'Не можу'], anonymous: false, multiple: false } });
  const flagged = parsePoll('кілька анонімно Що на корпоратив?\nПіца\nХінкалі\nСуші');
  assert.ok(flagged.ok);
  if (flagged.ok) {
    assert.equal(flagged.poll.anonymous, true);
    assert.equal(flagged.poll.multiple, true);
    assert.deepEqual(flagged.poll.options, ['Піца', 'Хінкалі', 'Суші']);
  }
  assert.equal(parsePoll('').ok, false);
  assert.equal(parsePoll('Питання | один').ok, false);
  const many = parsePoll('Q | ' + Array.from({ length: POLL_LIMITS.maxOptions + 1 }, (_, index) => 'v' + index).join(' | '));
  assert.equal(many.ok, false);
  assert.equal(parsePoll('Q | ' + 'x'.repeat(POLL_LIMITS.option + 1) + ' | b').ok, false);
});

test('poll is a command, a phrase and a help line', () => {
  assert.ok(COMMANDS.some((command) => command.command === 'poll'));
  assert.ok(HELP_TEXT.includes('/poll'));
  assert.deepEqual(parseTextCommand('Тифліс опитування Так чи ні? | Так | Ні'), { command: 'poll', args: 'Так чи ні? | Так | Ні' });
});

test('parseAiQuestion: «Тифліс, …» that is not a command goes to the AI', () => {
  assert.equal(parseAiQuestion('Тифліс, яке вино до хінкалі?'), 'яке вино до хінкалі?');
  assert.equal(parseAiQuestion('Тифліс як справи'), 'як справи');
  assert.equal(parseAiQuestion('tiflis what is chacha'), 'what is chacha');
  assert.equal(parseAiQuestion('Тифліс'), null);
  assert.equal(parseAiQuestion('я був у Тифліс вчора'), null);
  assert.equal(parseAiQuestion('Тифліс стоп хачапурі'), null);
  assert.equal(parseAiQuestion('Тифліс кухня'), null);
  assert.equal(parseTextCommand('Тифліс як справи'), null); // commands are tried first; this one has none
});

test('ask is a command with a help line', () => {
  assert.ok(COMMANDS.some((command) => command.command === 'ask'));
  assert.ok(HELP_TEXT.includes('/ask'));
});

test('cleanAiAnswer: plain text, capped', () => {
  assert.equal(cleanAiAnswer('## Вино\n\n\n\n**Сапераві** — ідеально'), ' Вино\n\nСапераві — ідеально'.trim());
  const long = cleanAiAnswer('а'.repeat(AI_LIMITS.answer + 50));
  assert.equal(long.length, AI_LIMITS.answer);
  assert.ok(long.endsWith('…'));
  assert.equal(cleanAiAnswer(''), '');
});

test('aiQuotaMessage: per person, then per chat', () => {
  assert.equal(aiQuotaMessage(0, 0), null);
  assert.match(aiQuotaMessage(AI_LIMITS.perUserPerDay, 0) as string, /вичерпано/);
  assert.match(aiQuotaMessage(1, AI_LIMITS.perChatPerDay) as string, /завтра/);
});

const OPEN_METEO_SAMPLE = {
  current: { time: '2026-12-11T20:15', temperature_2m: -3.4, apparent_temperature: -8.1, weather_code: 71, wind_speed_10m: 14.6, precipitation: 0.2 },
  daily: { time: ['2026-12-11', '2026-12-12'], weather_code: [73, 3], temperature_2m_max: [-1.2, 0.4], temperature_2m_min: [-6.8, -4.5], precipitation_probability_max: [85, 10] },
};

test('parseOpenMeteo: the numbers the bot needs, or null', () => {
  const weather = parseOpenMeteo(OPEN_METEO_SAMPLE);
  assert.ok(weather);
  assert.equal(weather.now.temp, -3.4);
  assert.equal(weather.today.rain, 85);
  assert.equal(weather.tomorrow?.max, 0.4);
  assert.equal(parseOpenMeteo({}), null);
  assert.equal(parseOpenMeteo(null), null);
  assert.equal(parseOpenMeteo({ current: { temperature_2m: 1 } }), null);
});

test('formatWeather and weatherContext', () => {
  const weather = parseOpenMeteo(OPEN_METEO_SAMPLE);
  const text = formatWeather(weather);
  assert.match(text, /Вінниця зараз:<\/b> -3° \(відчувається як -8°\), сніг/);
  assert.match(text, /Сьогодні:<\/b> -7°…-1°, сніг, опади 85%/);
  assert.match(text, /Завтра:<\/b> -4°…0°, хмарно/); // Math.round(-4.5) is -4; -0 prints as 0
  assert.match(text, /Одягайтеся тепліше/);
  assert.match(formatWeather(null), /Не вийшло/);
  assert.match(weatherContext(weather as NonNullable<typeof weather>), /^Погода у Вінниці/);
  assert.equal(describeWeatherCode(999).text, 'без опадів');
});

test('formatWeather: snow gets a snow tip, rain an umbrella', () => {
  const mild = { ...OPEN_METEO_SAMPLE, current: { ...OPEN_METEO_SAMPLE.current, apparent_temperature: -3 } };
  const snowy = formatWeather(parseOpenMeteo(mild));
  assert.match(snowy, /Сніжно й слизько/);
  assert.doesNotMatch(snowy, /парасол/);
  const rainy = formatWeather(parseOpenMeteo({ ...mild, daily: { ...mild.daily, weather_code: [63, 3] } }));
  assert.match(rainy, /парасолю/);
});

test('weather: command, phrase, button, and questions for the AI', () => {
  assert.ok(COMMANDS.some((command) => command.command === 'weather'));
  assert.deepEqual(parseTextCommand('Тифліс погода'), { command: 'weather', args: '' });
  assert.deepEqual(parseTextCommand('Тифліс, яка погода?'), { command: 'weather', args: '' });
  assert.deepEqual(parseKeyboardButtonForWeather('🌤 Погода'), { command: 'weather', args: '' });
  assert.ok(mentionsWeather('чи буде завтра дощ?'));
  assert.ok(mentionsWeather('Що вдягнути на зміну, холодно?'));
  assert.ok(!mentionsWeather('яке вино до хінкалі'));
});

test('stored messages: people\'s posts with their kind and text, not joins or bots', () => {
  const from = { id: 7, first_name: 'А' };
  assert.equal(isStoredMessage({ from, text: 'привіт' }), true);
  assert.equal(isStoredMessage({ from, photo: [{}], caption: 'зал' }), true);
  assert.equal(isStoredMessage({ from: { ...from, is_bot: true }, text: 'x' }), false);
  assert.equal(isStoredMessage({ from, new_chat_members: [from] }), false);
  assert.equal(isStoredMessage({ from, left_chat_member: from }), false);
  assert.equal(messageKind({ voice: {} }), 'voice');
  assert.equal(messageKind({ text: 'a' }), 'text');
  assert.equal(messageText({ caption: '  фото столу ' }), 'фото столу');
  assert.equal(messageText({ sticker: {} }), null);
  assert.equal((messageText({ text: 'я'.repeat(5000) }) as string).length, 4000);
});

test('stats period: words pick the period, default is 30 days', () => {
  assert.equal(parseStatsPeriod('').key, 'month');
  assert.equal(parseStatsPeriod('сьогодні').key, 'day');
  assert.equal(parseStatsPeriod('за тиждень').key, 'week');
  assert.equal(parseStatsPeriod('все').key, 'all');
  const now = new Date('2026-12-11T20:00:00Z');
  const midnight = new Date('2026-12-10T22:00:00Z');
  assert.equal(periodSince(parseStatsPeriod('сьогодні'), now, midnight), midnight);
  assert.equal(periodSince(parseStatsPeriod('тиждень'), now, midnight)?.toISOString(), '2026-12-04T20:00:00.000Z');
  assert.equal(periodSince(parseStatsPeriod('все'), now, midnight), null);
});

test('stats: text commands and the keyboard reach it', () => {
  assert.deepEqual(parseTextCommand('Тифліс хто найбільше пише?'), { command: 'stats', args: '' });
  assert.deepEqual(parseTextCommand('Тифліс статистика тиждень'), { command: 'stats', args: 'тиждень' });
  assert.deepEqual(parseTextCommand('Тифліс хто миє посуд'), { command: 'who', args: 'миє посуд' });
  assert.deepEqual(parseTextCommand('Тифліс знайди банкет'), { command: 'find', args: 'банкет' });
  assert.deepEqual(parseKeyboardButton('📊 Статистика'), { command: 'stats', args: '' });
  assert.ok(COMMANDS.some((command) => command.command === 'stats'));
  assert.ok(COMMANDS.some((command) => command.command === 'find'));
  assert.match(HELP_TEXT, /90 днів/, 'the chat is told its messages are kept');
});

test('formatStats: top writers, busiest hour and day, escaped names', () => {
  const text = formatStats({
    total: 42, people: 3,
    top: [{ name: 'Оля <3', count: 20 }, { name: 'Ігор', count: 15 }, { name: 'Марта', count: 7 }],
    hours: { '9': 4, '14': 20, '21': 18 }, weekdays: { '2': 30, '5': 12 },
  }, parseStatsPeriod('тиждень'));
  assert.match(text, /Повідомлень: <b>42<\/b> · людей: <b>3<\/b>/);
  assert.match(text, /1\. 🥇 Оля &lt;3 — 20/);
  assert.match(text, /о 14:00–15:00/);
  assert.match(text, /вівторок/);
  assert.match(formatStats({ total: 0, people: 0, top: [], hours: {}, weekdays: {} }, parseStatsPeriod('сьогодні')), /тихо/);
});

test('find: words, a username, a literal pattern, a link to the message', () => {
  assert.deepEqual(parseFindArgs('банкет @Olena субота'), { query: 'банкет субота', username: 'olena' });
  assert.deepEqual(parseFindArgs(''), { query: '', username: null });
  const slash = String.fromCharCode(92);
  assert.equal(likePattern('50%_off'), `%50${slash}%${slash}_off%`);
  assert.equal(messageLink(-1001234567890, 55), 'https://t.me/c/1234567890/55');
  assert.equal(messageLink(-4567, 55), null);
  const text = formatFind('банкет', null, [
    { name: 'Оля', when: '11.12 20:15', text: 'Завтра банкет на 30 <людей>', kind: 'text', link: 'https://t.me/c/1/5' },
    { name: 'Ігор', when: '10.12 09:00', text: null, kind: 'voice', link: null },
  ]);
  assert.match(text, /«банкет»/);
  assert.match(text, /<b>11\.12 20:15<\/b> · Оля <a href="https:\/\/t\.me\/c\/1\/5">↗<\/a>/);
  assert.match(text, /&lt;людей&gt;/);
  assert.match(text, /🎤 голосове/);
  assert.match(formatFind('ніщо', 'Оля', []), /Нічого не знайшов «ніщо» від Оля/);
});
