import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  AI_LIMITS,
  AI_SYSTEM_PROMPT,
  AI_USAGE,
  aiQuotaMessage,
  cleanAiAnswer,
  COMMANDS,
  dailyPick,
  type Department,
  displayName,
  formatCall,
  formatChance,
  formatChoice,
  menuView,
  parseMenuData,
  parseTextCommand,
  parseKeyboardButton,
  replyKeyboard,
  KEYBOARD_TEXT,
  escapeHtml,
  formatBest,
  formatBirthdays,
  formatRoles,
  formatLunch,
  type LunchDish,
  formatNotes,
  formatThanksTop,
  formatWelcome,
  formatWho,
  isFreshAbsence,
  isThanks,
  MONTHS_NOMINATIVE,
  parseHashtagNote,
  parseNoteArgs,
  parseNoteName,
  parseAiQuestion,
  parsePoll,
  formatToday,
  formatWeather,
  FIND_LIMIT,
  FIND_USAGE,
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
  HELP_TEXT,
  mentionsWeather,
  parseOpenMeteo,
  type Weather,
  WEATHER_URL,
  weatherContext,
  NL,
  horoscope,
  inDepartment,
  isWorkingShift,
  type Member,
  normalizeRole,
  parseCommand,
  parseRoleArg,
  redactToken,
  retryDelayMs,
  ROLE_LABELS,
  type RoleKey,
  zodiacSign,
} from "./logic.ts";

/*
 * The Tiflis bot in the staff group chat (spec 2026-11-23-telegram-group-bot).
 *
 * Telegram posts every update here (webhook). The request must carry
 * `X-Telegram-Bot-Api-Secret-Token`, a value derived from the bot token that
 * never leaves the server. Setup (`setWebhook`, `setMyCommands`) and `info`
 * are called once from the database with the cron secret. verify_jwt is off.
 */

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const BOT_TOKEN = Deno.env.get("BOT_TOKEN") ?? "";
const CRON_SECRET = Deno.env.get("BIRTHDAY_CRON_SECRET") ?? "";
/** Groq's free plan (console.groq.com); without the key /ask says the AI is not connected. */
const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY") ?? "";
const GROQ_MODEL = Deno.env.get("GROQ_MODEL") ?? "openai/gpt-oss-120b";
const AI_TIMEOUT_MS = 25_000;
const MENTIONS_PER_MESSAGE = 40;
const MEMBER_STATUSES = new Set(["creator", "administrator", "member", "restricted"]);

// deno-lint-ignore no-explicit-any
type Db = any;
// deno-lint-ignore no-explicit-any
type Update = any;

type PortalUser = {
  id: string;
  login: string;
  display_name: string | null;
  role: string | null;
  role2: string | null;
  tg_id: number | string | null;
  chat_id: number | string | null;
  tg_username: string | null;
  zodiac: string | null;
  birthday: string | null;
  fired: boolean | null;
};
type MemberRow = {
  chat_id: number;
  tg_id: number;
  username: string | null;
  first_name: string;
  last_name: string | null;
  manual_role: RoleKey | null;
  left_at: string | null;
};

// Calling a department by command was retired (owner, December 2026); /all stays.
const DEPARTMENT_COMMANDS: Record<string, Department> = {
  all: "all",
};
const CALL_TITLES: Record<Department, string> = {
  all: "кличе всіх",
  waiters: "кличе офіціантів",
  kitchen: "кличе кухню",
  bar: "кличе бар",
  hostess: "кличе хостес",
  admins: "кличе адмінів",
};
const DEPARTMENT_LABEL: Record<RoleKey, string> = {
  waiter: "Офіціанти",
  bar: "Бар",
  cook: "Кухня",
  chef: "Кухня",
  runner: "Ранери",
  hostess: "Хостес",
  admin: "Адміністрація",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });
}

function timingSafeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  let diff = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) diff |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return diff === 0;
}

async function webhookSecret(): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`tiflis-telegram-webhook:${BOT_TOKEN}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function kyivDateKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

type TgResult<T> = { ok: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } };

/** Longest wait for Telegram's «Too Many Requests» before one retry: the webhook must still answer in time. */
const RETRY_CAP_MS = 4000;
/** Methods whose failure means a message or menu did not reach people: logged. */
const LOGGED_METHODS = new Set(["sendMessage", "sendPhoto", "sendPoll", "editMessageText", "deleteMessage", "setMyCommands", "setWebhook", "answerCallbackQuery"]);

async function tgOnce<T>(method: string, payload: Record<string, unknown>): Promise<TgResult<T>> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return await response.json().catch(() => ({ ok: false, description: `HTTP ${response.status}` }));
  } catch (error) {
    // A network error names the request URL, and with it the token.
    return { ok: false, description: redactToken(String(error), BOT_TOKEN) };
  }
}

async function tg<T = unknown>(method: string, payload: Record<string, unknown> = {}): Promise<TgResult<T>> {
  let result = await tgOnce<T>(method, payload);
  const wait = retryDelayMs(result, RETRY_CAP_MS);
  if (wait !== null) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    result = await tgOnce<T>(method, payload);
  }
  // Only Telegram's code and reason: never the message text or the token.
  if (!result.ok && LOGGED_METHODS.has(method)) console.error(`telegram ${method} failed`, result.error_code ?? "", redactToken(result.description ?? "", BOT_TOKEN));
  return result;
}

function send(chatId: number, text: string, replyTo?: number) {
  return tg("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
  });
}

let botUsername = "";
let botId = 0;
async function me() {
  if (botUsername) return;
  const result = await tg<{ id: number; username: string }>("getMe");
  botUsername = result.result?.username ?? "";
  botId = result.result?.id ?? 0;
}

/* ─── Data ─── */

async function portalUsers(db: Db): Promise<PortalUser[]> {
  const { data, error } = await db.from("users")
    .select("id,login,display_name,role,role2,tg_id,chat_id,tg_username,zodiac,birthday,fired")
    .or("fired.is.null,fired.eq.false");
  if (error) throw error;
  return (data ?? []) as PortalUser[];
}

function portalTgId(user: PortalUser): number | null {
  const value = Number(user.tg_id || user.chat_id);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function toMember(row: MemberRow, portal: PortalUser | undefined): Member {
  return {
    tgId: Number(row.tg_id),
    username: row.username,
    firstName: row.first_name,
    lastName: row.last_name,
    manualRole: row.manual_role,
    portal: portal ? { name: portal.display_name || portal.login, role: portal.role, role2: portal.role2 } : null,
  };
}

async function upsertMember(db: Db, chatId: number, user: { id: number; username?: string; first_name?: string; last_name?: string; is_bot?: boolean }) {
  if (!user || user.is_bot) return;
  await db.from("telegram_chat_members").upsert({
    chat_id: chatId,
    tg_id: user.id,
    username: user.username ?? null,
    first_name: user.first_name ?? "",
    last_name: user.last_name ?? null,
    last_seen: new Date().toISOString(),
    left_at: null,
  }, { onConflict: "chat_id,tg_id" });
}

/**
 * Everyone in the chat: people the bot has seen post (still present), plus
 * portal users with a linked Telegram whose membership Telegram confirms.
 */
async function chatMembers(db: Db, chatId: number): Promise<Member[]> {
  const users = await portalUsers(db);
  const byTg = new Map(users.flatMap((user) => {
    const id = portalTgId(user);
    return id ? [[id, user] as const] : [];
  }));
  const { data } = await db.from("telegram_chat_members").select("chat_id,tg_id,username,first_name,last_name,manual_role,left_at").eq("chat_id", chatId);
  const rows = new Map(((data ?? []) as MemberRow[]).map((row) => [Number(row.tg_id), row]));

  // People Telegram said are not here are trusted for a day (telegram_member_checks), so
  // each command does not ask about the same absent colleagues again.
  const now = new Date();
  const { data: marks } = await db.from("telegram_member_checks").select("tg_id,absent_at").eq("chat_id", chatId);
  const absent = new Set(((marks ?? []) as Array<{ tg_id: number; absent_at: string }>)
    .filter((mark) => isFreshAbsence(mark.absent_at, now))
    .map((mark) => Number(mark.tg_id)));
  const unknown = [...byTg.keys()].filter((id) => !rows.has(id) && !absent.has(id));
  const checks = await Promise.all(unknown.map(async (id) => ({ id, result: await tg<{ status: string; user: { id: number; username?: string; first_name?: string; last_name?: string } }>("getChatMember", { chat_id: chatId, user_id: id }) })));
  const absentNow: number[] = [];
  for (const { id, result } of checks) {
    if (!result.ok || !result.result || !MEMBER_STATUSES.has(result.result.status)) {
      // A network failure is not an answer: ask again next time.
      if (result.ok || result.error_code === 400) absentNow.push(id);
      continue;
    }
    const user = result.result.user;
    const row: MemberRow = { chat_id: chatId, tg_id: id, username: user.username ?? null, first_name: user.first_name ?? "", last_name: user.last_name ?? null, manual_role: null, left_at: null };
    rows.set(id, row);
    await db.from("telegram_chat_members").upsert({ chat_id: chatId, tg_id: id, username: row.username, first_name: row.first_name, last_name: row.last_name }, { onConflict: "chat_id,tg_id" });
  }

  if (absentNow.length) {
    await db.from("telegram_member_checks").upsert(absentNow.map((id) => ({ chat_id: chatId, tg_id: id, absent_at: now.toISOString() })), { onConflict: "chat_id,tg_id" });
  }

  return [...rows.values()]
    .filter((row) => !row.left_at && Number(row.tg_id) !== botId)
    .map((row) => toMember(row, byTg.get(Number(row.tg_id))));
}

/** As on the portal (AuthProvider): the `sysadmin` account is an admin whatever its role field says. */
function isAdminUser(user: PortalUser | undefined): boolean {
  if (!user) return false;
  return user.id === "sysadmin" || [user.role, user.role2].some((role) => normalizeRole(role) === "admin");
}

async function isChatAdmin(db: Db, chatId: number, userId: number): Promise<boolean> {
  const users = await portalUsers(db);
  const portal = users.find((user) => portalTgId(user) === userId);
  if (isAdminUser(portal)) return true;
  const result = await tg<{ status: string }>("getChatMember", { chat_id: chatId, user_id: userId });
  return Boolean(result.ok && result.result && ["creator", "administrator"].includes(result.result.status));
}

async function isPortalAdmin(db: Db, userId: number): Promise<boolean> {
  const users = await portalUsers(db);
  const portal = users.find((user) => portalTgId(user) === userId);
  return isAdminUser(portal);
}

/* ─── Commands ─── */

async function callDepartment(db: Db, chatId: number, department: Department, caller: string, reason: string, replyTo: number, callerId: number) {
  // The caller is not pinged by their own call.
  const members = (await chatMembers(db, chatId)).filter((member) => inDepartment(member, department) && member.tgId !== callerId);
  if (!members.length) {
    await send(chatId, department === "all" ? "Я ще нікого тут не знаю. Напишіть щось у чат — і я запам'ятаю." : "Тут поки нікого з цього відділу. Адмін може призначити ролі командою /role.", replyTo);
    return;
  }
  const parts = formatCall(caller, CALL_TITLES[department], reason, members, MENTIONS_PER_MESSAGE);
  for (const [index, text] of parts.entries()) await send(chatId, text, index === 0 ? replyTo : undefined);
}

async function today(db: Db): Promise<Array<{ name: string; shift: string; department: string; roles: RoleKey[] }>> {
  const date = kyivDateKey();
  const [users, schedule] = await Promise.all([
    portalUsers(db),
    db.from("schedule").select("user_id,shift").eq("date", date),
  ]);
  if (schedule.error) throw schedule.error;
  const byId = new Map(users.map((user) => [user.id, user]));
  return ((schedule.data ?? []) as Array<{ user_id: string; shift: string | null }>)
    .filter((row) => isWorkingShift(row.shift) && byId.has(row.user_id))
    .map((row) => {
      const user = byId.get(row.user_id) as PortalUser;
      const roles = [normalizeRole(user.role), normalizeRole(user.role2)].filter((role): role is RoleKey => Boolean(role));
      const first = roles[0];
      return { name: user.display_name || user.login, shift: String(row.shift).trim(), department: first ? DEPARTMENT_LABEL[first] : "Інші", roles };
    })
    .sort((left, right) => left.department.localeCompare(right.department, "uk") || left.name.localeCompare(right.name, "uk"));
}

async function best(db: Db, chatId: number): Promise<string> {
  const date = kyivDateKey();
  const seed = `${chatId}:${date}`;
  const stored = await db.from("telegram_daily_picks").select("value").eq("chat_id", chatId).eq("pick_date", date).eq("kind", "best").maybeSingle();
  if (stored.data?.value) return formatBest(stored.data.value, seed);
  const waiters = (await today(db)).filter((row) => row.roles.includes("waiter")).map((row) => row.name);
  const name = dailyPick(waiters, seed);
  if (name) await db.from("telegram_daily_picks").upsert({ chat_id: chatId, pick_date: date, kind: "best", value: name }, { onConflict: "chat_id,pick_date,kind" });
  return formatBest(name, seed);
}

async function birthdays(db: Db): Promise<string> {
  const date = kyivDateKey();
  const { data, error } = await db.from("staff_birthdays").select("full_name,birthday_month,birthday_day").not("birthday_month", "is", null).not("birthday_day", "is", null);
  if (error) throw error;
  const [, monthText = "1", dayText = "1"] = date.split("-");
  const todayValue = Number(monthText) * 100 + Number(dayText);
  const rows = ((data ?? []) as Array<{ full_name: string; birthday_month: number; birthday_day: number }>)
    .map((row) => {
      const value = row.birthday_month * 100 + row.birthday_day;
      return { name: row.full_name, month: row.birthday_month, day: row.birthday_day, order: value >= todayValue ? value - todayValue : value + 1300 - todayValue };
    })
    .sort((left, right) => left.order - right.order)
    .slice(0, 3);
  return formatBirthdays(rows, date);
}

const LUNCH_DAYS: Record<number, { category: string; label: string }> = {
  1: { category: "Понеділок", label: "понеділок" },
  2: { category: "Вівторок", label: "вівторок" },
  3: { category: "Середа", label: "середа" },
  4: { category: "Четвер", label: "четвер" },
  5: { category: "Пятниця", label: "пʼятниця" },
};

/** Vinnytsia's weather from Open-Meteo, kept for ten minutes per function instance. */
let weatherCache: { at: number; value: Weather } | null = null;
async function getWeather(): Promise<Weather | null> {
  if (weatherCache && Date.now() - weatherCache.at < 10 * 60_000) return weatherCache.value;
  try {
    const response = await fetch(WEATHER_URL, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) {
      console.error("weather failed", response.status);
      return weatherCache?.value ?? null;
    }
    const value = parseOpenMeteo(await response.json());
    if (value) weatherCache = { at: Date.now(), value };
    return value ?? weatherCache?.value ?? null;
  } catch {
    console.error("weather unreachable");
    return weatherCache?.value ?? null;
  }
}

/** Today's set lunch, from the menu's «Обіди» section (the same rows the site shows). */
async function lunch(db: Db): Promise<string> {
  const weekday = new Date(`${kyivDateKey()}T12:00:00Z`).getUTCDay();
  const day = LUNCH_DAYS[weekday];
  if (!day) return formatLunch(null, []);
  const { data, error } = await db.from("menu_items")
    .select("name,description,emoji,sort_order")
    .eq("section", "lunch").eq("category", day.category).eq("stopped", false)
    .order("sort_order", { ascending: true });
  if (error) throw error;
  const dishes: LunchDish[] = ((data ?? []) as Array<{ name: string; description: string | null; emoji: string | null }>)
    .map((row) => ({ name: row.name, kind: row.description, emoji: row.emoji }));
  return formatLunch(day.label, dishes);
}

/* ─── Who today, thanks, notes, welcome (round 2) ─── */

function normalizeQuestion(text: string): string {
  return (text || "").trim().toLowerCase().split(" ").filter(Boolean).join(" ");
}

/**
 * «Тифліс хто миє посуд» — one person from everyone in the chat (as Iris does;
 * owner, December 2026), the same answer all day for the same question.
 */
async function who(db: Db, chatId: number, question: string): Promise<string> {
  const date = kyivDateKey();
  const members = (await chatMembers(db, chatId)).sort((left, right) => left.tgId - right.tgId);
  const seed = `${chatId}:${date}:${normalizeQuestion(question)}`;
  const member = dailyPick(members, seed);
  return formatWho(question, member ? { name: displayName(member), tgId: member.tgId } : null, seed + ":line");
}

function sendMenu(chatId: number, section: string, replyTo?: number) {
  const view = menuView(section);
  return tg("sendMessage", {
    chat_id: chatId,
    text: view.text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: view.keyboard },
    ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
  });
}

/** The keyboard under the message field, with a short note. */
function sendKeyboard(chatId: number, replyTo?: number) {
  return tg("sendMessage", {
    chat_id: chatId,
    text: KEYBOARD_TEXT,
    parse_mode: "HTML",
    reply_markup: replyKeyboard(),
    ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
  });
}

function hideKeyboard(chatId: number, replyTo: number) {
  return tg("sendMessage", {
    chat_id: chatId,
    text: "Клавіатуру сховано. Повернути — /menu або просто «Тифліс».",
    reply_markup: { remove_keyboard: true },
    reply_parameters: { message_id: replyTo, allow_sending_without_reply: true },
  });
}

/** Answers that need no arguments: shared by commands and menu buttons. */
async function simpleAnswer(db: Db, chatId: number, command: string, from: { id: number; first_name?: string; username?: string }): Promise<string | null> {
  switch (command) {
    case "help": return HELP_TEXT;
    case "today": return formatToday(await today(db));
    case "best": return await best(db, chatId);
    case "horoscope": return await horoscopeFor(db, from);
    case "birthdays": return await birthdays(db);
    case "lunch": return await lunch(db);
    case "weather": return formatWeather(await getWeather());
    case "stats": return await chatStats(db, chatId, "");
    case "thanks": return await thanksTop(db, chatId);
    case "notes": return await listNotes(db, chatId);
    case "roles": return formatRoles(await chatMembers(db, chatId));
    default: return null;
  }
}

/** A press on the menu: a section is shown in place, an action is answered in the chat. */
async function onCallback(db: Db, callback: Update) {
  const chat = callback.message?.chat;
  const action = parseMenuData(callback.data ?? "");
  if (!chat || !action) return void await tg("answerCallbackQuery", { callback_query_id: callback.id });
  const state = await ensureChat(db, chat);
  if (!state.enabled) return void await tg("answerCallbackQuery", { callback_query_id: callback.id, text: "Я працюю лише в робочому чаті Тифлісу." });
  await upsertMember(db, chat.id, callback.from);
  if (action.kind === "menu") {
    const view = menuView(action.value);
    await tg("answerCallbackQuery", { callback_query_id: callback.id });
    await tg("editMessageText", { chat_id: chat.id, message_id: callback.message.message_id, text: view.text, parse_mode: "HTML", disable_web_page_preview: true, reply_markup: { inline_keyboard: view.keyboard } });
    return;
  }
  await tg("answerCallbackQuery", { callback_query_id: callback.id });
  const text = await simpleAnswer(db, chat.id, action.value, callback.from);
  if (text) await send(chat.id, text, callback.message.message_id);
}

/**
 * Whom a reply answers: an ordinary reply, or a reply to a message from
 * another chat (Telegram sends that as `external_reply` with the author in
 * `origin.sender_user`; seen in the staff chats, November 2026).
 */
function repliedAuthor(message: Update): { user: { id: number; username?: string; first_name?: string; last_name?: string; is_bot?: boolean }; external: boolean } | null {
  if (message.reply_to_message?.from) return { user: message.reply_to_message.from, external: false };
  const origin = message.external_reply?.origin;
  return origin?.type === "user" && origin.sender_user ? { user: origin.sender_user, external: true } : null;
}

/** A «+» or «дякую» reply: counted once per message, never to oneself or a bot. */
async function recordThanks(db: Db, chatId: number, message: Update) {
  const replied = repliedAuthor(message);
  const target = replied?.user;
  if (!replied || !target || target.is_bot || target.id === message.from.id) return;
  // A quote from another chat may be anyone's: only a confirmed member of this
  // chat can be thanked here, so the roster (and /all) never gains strangers.
  if (replied.external) {
    const member = await tg<{ status: string }>("getChatMember", { chat_id: chatId, user_id: target.id });
    if (!member.ok || !member.result || !MEMBER_STATUSES.has(member.result.status)) return;
  }
  await upsertMember(db, chatId, target);
  const { error } = await db.from("telegram_thanks").insert({ chat_id: chatId, from_tg_id: message.from.id, to_tg_id: target.id, message_id: message.message_id });
  if (error) {
    if (error.code !== "23505") console.error("thanks insert failed", error);
    return; // 23505: the same message twice
  }
  // A quiet heart on the thank-you instead of a reply, so the chat is not spammed;
  // a short line only where reactions are switched off.
  const reacted = await tg("setMessageReaction", { chat_id: chatId, message_id: message.message_id, reaction: [{ type: "emoji", emoji: "❤" }] });
  if (!reacted.ok) {
    const name = escapeHtml([target.first_name, target.last_name].filter(Boolean).join(" ") || "колега");
    await send(chatId, `🙏 Подяку для ${name} зараховано. /thanks — топ місяця.`, message.message_id);
  }
}

async function thanksTop(db: Db, chatId: number): Promise<string> {
  const month = kyivDateKey().slice(0, 7);
  const since = new Date(Date.now() - 33 * 86_400_000).toISOString();
  const { data, error } = await db.from("telegram_thanks").select("to_tg_id,created_at").eq("chat_id", chatId).gte("created_at", since);
  if (error) throw error;
  const counts = new Map<number, number>();
  for (const row of (data ?? []) as Array<{ to_tg_id: number; created_at: string }>) {
    if (kyivDateKey(new Date(row.created_at)).slice(0, 7) !== month) continue;
    counts.set(Number(row.to_tg_id), (counts.get(Number(row.to_tg_id)) ?? 0) + 1);
  }
  const members = new Map((await chatMembers(db, chatId)).map((member) => [member.tgId, member]));
  const rows = [...counts.entries()]
    .map(([tgId, count]) => {
      const member = members.get(tgId);
      return { name: member ? (member.portal?.name || [member.firstName, member.lastName].filter(Boolean).join(" ") || "Учасник") : "Учасник", count };
    })
    .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name, "uk"))
    .slice(0, 10);
  return formatThanksTop(rows, MONTHS_NOMINATIVE[Number(month.slice(5, 7)) - 1] ?? "");
}

async function saveNote(db: Db, chatId: number, message: Update, args: string) {
  const replyTo = message.message_id;
  if (!(await isChatAdmin(db, chatId, message.from.id))) {
    await send(chatId, "Нотатки зберігають лише адміни чату або порталу. Подивитися: /notes", replyTo);
    return;
  }
  const parsed = parseNoteArgs(args);
  if (!parsed) {
    await send(chatId, "Так: <code>/note wifi Tiflis_Guest / 12345678</code> або відповіддю на повідомлення: <code>/note правила</code>. Назва — одне слово.", replyTo);
    return;
  }
  const quoted = message.reply_to_message ? String(message.reply_to_message.text || message.reply_to_message.caption || "").trim() : "";
  const body = (parsed.body || quoted).slice(0, 3500);
  if (!body) {
    await send(chatId, "Нотатка порожня: допиши текст після назви або відповідай командою на повідомлення з текстом.", replyTo);
    return;
  }
  const { error } = await db.from("telegram_notes").upsert({ chat_id: chatId, name: parsed.name, body, created_by: message.from.id, updated_at: new Date().toISOString() }, { onConflict: "chat_id,name" });
  if (error) throw error;
  await send(chatId, `🗒 Збережено: #${escapeHtml(parsed.name)}. Напиши #${escapeHtml(parsed.name)} — і я покажу.`, replyTo);
}

async function deleteNote(db: Db, chatId: number, message: Update, args: string) {
  const replyTo = message.message_id;
  if (!(await isChatAdmin(db, chatId, message.from.id))) {
    await send(chatId, "Видаляти нотатки можуть лише адміни.", replyTo);
    return;
  }
  const name = parseNoteName(args);
  if (!name) return void await send(chatId, "Так: <code>/delnote wifi</code>", replyTo);
  const { data, error } = await db.from("telegram_notes").delete().eq("chat_id", chatId).eq("name", name).select("name");
  if (error) throw error;
  await send(chatId, (data ?? []).length ? `🗑 Нотатку #${escapeHtml(name)} видалено.` : `Нотатки #${escapeHtml(name)} немає. /notes — усі.`, replyTo);
}

async function listNotes(db: Db, chatId: number): Promise<string> {
  const { data, error } = await db.from("telegram_notes").select("name").eq("chat_id", chatId).order("name", { ascending: true });
  if (error) throw error;
  return formatNotes(((data ?? []) as Array<{ name: string }>).map((row) => row.name));
}

async function showNote(db: Db, chatId: number, name: string, replyTo: number) {
  const { data } = await db.from("telegram_notes").select("body").eq("chat_id", chatId).eq("name", name).maybeSingle();
  if (!data?.body) return; // an ordinary hashtag, not a note: stay quiet
  // Plain text: notes are typed by people and may contain anything.
  await tg("sendMessage", { chat_id: chatId, text: data.body, disable_web_page_preview: true, reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } });
}

async function welcome(db: Db, chatId: number, user: { id: number; first_name?: string; last_name?: string; is_bot?: boolean }) {
  if (!user || user.is_bot) return;
  const users = await portalUsers(db);
  const portal = users.find((candidate) => portalTgId(candidate) === user.id);
  const roles = portal ? [normalizeRole(portal.role), normalizeRole(portal.role2)].filter((role, index, all): role is RoleKey => Boolean(role) && all.indexOf(role) === index) : [];
  const name = portal ? portal.display_name || portal.login : [user.first_name, user.last_name].filter(Boolean).join(" ") || "новенький";
  await send(chatId, formatWelcome(name, roles.length ? roles.map((role) => ROLE_LABELS[role]).join(" + ") : null));
}

async function horoscopeFor(db: Db, from: { id: number; first_name?: string; username?: string }): Promise<string> {
  const users = await portalUsers(db);
  const portal = users.find((user) => portalTgId(user) === from.id);
  const sign = zodiacSign(portal?.zodiac ?? null, portal?.birthday ?? null);
  const who = portal ? portal.display_name || portal.login : from.first_name || "Ти";
  return `<b>${escapeHtml(who)}</b>${NL}${horoscope(sign, kyivDateKey(), from.id)}`;
}

async function setRole(db: Db, chatId: number, message: Update, args: string) {
  const replyTo = message.message_id;
  if (!(await isChatAdmin(db, chatId, message.from.id))) {
    await send(chatId, "Ролі призначають лише адміни чату або порталу.", replyTo);
    return;
  }
  const target = message.reply_to_message?.from;
  if (!target || target.is_bot) {
    await send(chatId, "Відповідай цією командою на повідомлення людини: <code>/role кухар</code>. Ролі: " + Object.values(ROLE_LABELS).join(", ") + ". <code>/role -</code> — прибрати.", replyTo);
    return;
  }
  const role = parseRoleArg(args);
  if (!role) {
    await send(chatId, "Не знаю такої ролі. Є: " + Object.values(ROLE_LABELS).join(", ") + ". <code>/role -</code> — прибрати ручну роль.", replyTo);
    return;
  }
  await upsertMember(db, chatId, target);
  await db.from("telegram_chat_members").update({ manual_role: role === "clear" ? null : role }).eq("chat_id", chatId).eq("tg_id", target.id);
  const name = escapeHtml([target.first_name, target.last_name].filter(Boolean).join(" ") || "Учасник");
  await send(chatId, role === "clear" ? `✍️ Ручну роль для ${name} прибрано — беру роль з порталу.` : `✍️ ${name} тепер — <b>${ROLE_LABELS[role]}</b>.`, replyTo);
}

/** «/poll Питання | Так | Ні»: Telegram's own poll, so votes need nothing stored here. */
async function sendPoll(chatId: number, args: string, replyTo: number) {
  const parsed = parsePoll(args);
  if (!parsed.ok) return void await send(chatId, parsed.error, replyTo);
  const { question, options, anonymous, multiple } = parsed.poll;
  const result = await tg("sendPoll", {
    chat_id: chatId,
    question,
    options: options.map((text) => ({ text })),
    is_anonymous: anonymous,
    allows_multiple_answers: multiple,
    reply_parameters: { message_id: replyTo, allow_sending_without_reply: true },
  });
  if (!result.ok) await send(chatId, "📊 Не вийшло створити опитування. Перевір, чи в мене є право надсилати опитування в цьому чаті.", replyTo);
}

/* ─── Questions to the AI (Groq) ─── */

/** Asks today: by this person, and in the whole chat (Kyiv day). */
async function aiUsageToday(db: Db, chatId: number, tgId: number): Promise<{ user: number; chat: number }> {
  const day = kyivDateKey();
  const [user, chat] = await Promise.all([
    db.from("telegram_ai_requests").select("id", { count: "exact", head: true }).eq("chat_id", chatId).eq("day", day).eq("tg_id", tgId),
    db.from("telegram_ai_requests").select("id", { count: "exact", head: true }).eq("chat_id", chatId).eq("day", day),
  ]);
  return { user: user.count ?? 0, chat: chat.count ?? 0 };
}

async function groqAnswer(question: string, context: string[]): Promise<{ ok: true; text: string } | { ok: false; status: number }> {
  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${GROQ_API_KEY}` },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          { role: "system", content: AI_SYSTEM_PROMPT },
          ...context.map((content) => ({ role: "system", content })),
          { role: "user", content: question },
        ],
        temperature: 0.6,
        max_completion_tokens: 900,
        reasoning_effort: "low",
        include_reasoning: false,
      }),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
    if (!response.ok) return { ok: false, status: response.status };
    const data = await response.json();
    const text = cleanAiAnswer(data?.choices?.[0]?.message?.content ?? "");
    return text ? { ok: true, text } : { ok: false, status: 204 };
  } catch {
    return { ok: false, status: 0 }; // timeout or network
  }
}

/** «/ask …» or «Тифліс, …»: only the question text leaves for Groq, never who asked. */
async function askAi(db: Db, chatId: number, tgId: number, question: string, replyTo: number, explicit: boolean) {
  const text = question.trim();
  if (!text) return void await send(chatId, AI_USAGE, replyTo);
  // Until the key is set, «Тифліс, …» stays as quiet as before; only /ask explains.
  if (!GROQ_API_KEY) return explicit ? void await send(chatId, "🤖 ШІ ще не підключено: адмін має додати ключ Groq у налаштуваннях.", replyTo) : undefined;
  if (text.length > AI_LIMITS.question) return void await send(chatId, `🤖 Задовге питання: до ${AI_LIMITS.question} символів.`, replyTo);
  const usage = await aiUsageToday(db, chatId, tgId);
  const quota = aiQuotaMessage(usage.user, usage.chat);
  if (quota) return void await send(chatId, quota, replyTo);
  // Counted before the call, so a burst cannot get past the limit.
  await db.from("telegram_ai_requests").insert({ chat_id: chatId, tg_id: tgId, day: kyivDateKey() });
  await tg("sendChatAction", { chat_id: chatId, action: "typing" });
  // Facts the model cannot know: only when the question needs them (tokens are scarce on the free plan).
  const context: string[] = [];
  if (mentionsWeather(text)) {
    const weather = await getWeather();
    if (weather) context.push(weatherContext(weather));
  }
  const answer = await groqAnswer(text, context);
  if (!answer.ok) {
    console.error("groq failed", answer.status);
    const why = answer.status === 429 ? "Забагато питань за хвилину — спробуй трохи згодом." : "Не вийшло достукатися до ШІ. Спробуй ще раз за хвилину.";
    return void await send(chatId, `🤖 ${why}`, replyTo);
  }
  // Plain text: the model's words are not HTML.
  await tg("sendMessage", { chat_id: chatId, text: answer.text, disable_web_page_preview: true, reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } });
}

/* ─── Chat statistics and message search ─── */

/** Kyiv midnight today, as an instant (the start of «/stats сьогодні»). */
function kyivMidnight(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return new Date(now.getTime() - ((get("hour") * 60 + get("minute")) * 60 + get("second")) * 1000 - now.getMilliseconds());
}

function kyivShort(at: string): string {
  return new Intl.DateTimeFormat("uk-UA", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at)).replace(",", "");
}

/** Every person's message in an enabled chat: who, when, what kind, and the text or caption. */
async function recordMessage(db: Db, chatId: number, message: Update) {
  const { error } = await db.from("telegram_messages").upsert({
    chat_id: chatId,
    message_id: message.message_id,
    tg_id: message.from.id,
    sent_at: new Date(Number(message.date) * 1000).toISOString(),
    kind: messageKind(message),
    text: messageText(message),
  }, { onConflict: "chat_id,message_id", ignoreDuplicates: true });
  if (error) console.error("message record failed", error.code ?? "", error.message ?? "");
}

/** An edited message keeps its place; only the text changes. */
async function onEdited(db: Db, message: Update) {
  if (!message.from || message.from.is_bot) return;
  await db.from("telegram_messages")
    .update({ text: messageText(message), edited_at: new Date(Number(message.edit_date ?? message.date) * 1000).toISOString() })
    .eq("chat_id", message.chat.id).eq("message_id", message.message_id);
}

/** Display names for Telegram ids: the portal name, else the Telegram name. Left members too. */
async function namesFor(db: Db, chatId: number, ids: number[]): Promise<Map<number, string>> {
  if (!ids.length) return new Map();
  const [users, rows] = await Promise.all([
    portalUsers(db),
    db.from("telegram_chat_members").select("tg_id,first_name,last_name").eq("chat_id", chatId).in("tg_id", ids),
  ]);
  const portal = new Map(users.flatMap((user) => {
    const id = portalTgId(user);
    return id ? [[id, user.display_name || user.login] as const] : [];
  }));
  const names = new Map<number, string>();
  for (const row of (rows.data ?? []) as Array<{ tg_id: number; first_name: string; last_name: string | null }>) {
    names.set(Number(row.tg_id), [row.first_name, row.last_name].filter(Boolean).join(" "));
  }
  return new Map(ids.map((id) => [id, portal.get(id) || names.get(id) || "Учасник"]));
}

async function chatStats(db: Db, chatId: number, args: string): Promise<string> {
  const period = parseStatsPeriod(args);
  const now = new Date();
  const since = periodSince(period, now, kyivMidnight(now));
  const { data, error } = await db.rpc("telegram_chat_stats", { p_chat: chatId, p_since: since ? since.toISOString() : null });
  if (error) throw error;
  const top = ((data?.top ?? []) as Array<{ tg_id: number; count: number }>);
  const names = await namesFor(db, chatId, top.map((row) => Number(row.tg_id)));
  return formatStats({
    total: Number(data?.total ?? 0),
    people: Number(data?.people ?? 0),
    top: top.map((row) => ({ name: names.get(Number(row.tg_id)) ?? "Учасник", count: Number(row.count) })),
    hours: data?.hours ?? {},
    weekdays: data?.weekdays ?? {},
  }, period);
}

/** «/find слово», «/find слово @username», or «/find» as a reply: admins only. */
async function findMessages(db: Db, chatId: number, message: Update, args: string) {
  const replyTo = message.message_id;
  if (!(await isChatAdmin(db, chatId, message.from.id))) {
    return void await send(chatId, "🔎 Шукати повідомлення можуть лише адміни чату або порталу. Статистика для всіх — /stats", replyTo);
  }
  const { query, username } = parseFindArgs(args);
  const replied = message.reply_to_message?.from;
  let personId: number | null = replied && !replied.is_bot ? Number(replied.id) : null;
  if (!personId && username) {
    const { data } = await db.from("telegram_chat_members").select("tg_id").eq("chat_id", chatId).ilike("username", username).maybeSingle();
    if (!data) return void await send(chatId, `🔎 Не знаю в цьому чаті @${escapeHtml(username)}.`, replyTo);
    personId = Number(data.tg_id);
  }
  if (!query && !personId) return void await send(chatId, FIND_USAGE, replyTo);
  let request = db.from("telegram_messages")
    .select("message_id,tg_id,sent_at,kind,text")
    .eq("chat_id", chatId)
    .neq("message_id", message.message_id)
    .order("sent_at", { ascending: false })
    .limit(FIND_LIMIT);
  if (personId) request = request.eq("tg_id", personId);
  if (query) request = request.ilike("text", likePattern(query)).not("text", "ilike", "/%");
  const { data, error } = await request;
  if (error) throw error;
  const rows = (data ?? []) as Array<{ message_id: number; tg_id: number; sent_at: string; kind: string; text: string | null }>;
  const names = await namesFor(db, chatId, [...new Set([...rows.map((row) => Number(row.tg_id)), ...(personId ? [personId] : [])])]);
  const text = formatFind(query, personId ? names.get(personId) ?? null : null, rows.map((row) => ({
    name: names.get(Number(row.tg_id)) ?? "Учасник",
    when: kyivShort(row.sent_at),
    text: row.text,
    kind: row.kind,
    link: messageLink(chatId, Number(row.message_id)),
  })));
  await send(chatId, text, replyTo);
}

/* ─── Updates ─── */

async function ensureChat(db: Db, chat: { id: number; title?: string }) {
  const existing = await db.from("telegram_chats").select("chat_id,enabled").eq("chat_id", chat.id).maybeSingle();
  if (existing.data) return existing.data as { chat_id: number; enabled: boolean };
  await db.from("telegram_chats").insert({ chat_id: chat.id, title: chat.title ?? null, enabled: false });
  return { chat_id: chat.id, enabled: false };
}

async function onBotMembership(db: Db, update: Update) {
  const change = update.my_chat_member;
  const chat = change.chat;
  if (chat.type !== "group" && chat.type !== "supergroup") return;
  const status = change.new_chat_member?.status;
  if (!["member", "administrator"].includes(status)) return;
  const old = change.old_chat_member?.status;
  if (["member", "administrator"].includes(old)) return; // a promotion, not a join
  const enabled = await isPortalAdmin(db, change.from.id);
  await db.from("telegram_chats").upsert({ chat_id: chat.id, title: chat.title ?? null, enabled, added_by: change.from.id }, { onConflict: "chat_id" });
  await upsertMember(db, chat.id, change.from);
  if (enabled) await registerChatCommands(chat.id);
  await send(chat.id, enabled
    ? "🥟 Привіт, Тифліс! Я тут. Дайте мені права адміністратора, щоб я бачив усіх, і напишіть /help."
    : "🥟 Привіт! Я працюю лише в робочому чаті Тифлісу. Адмін порталу може ввімкнути мене тут командою /enable.");
}

async function onMessage(db: Db, message: Update) {
  const chat = message.chat;
  const text: string = message.text ?? "";
  if (chat.type !== "group" && chat.type !== "supergroup") return;

  const state = await ensureChat(db, chat);
  if (message.from) await upsertMember(db, chat.id, message.from);
  if (state.enabled && isStoredMessage(message)) await recordMessage(db, chat.id, message);
  for (const user of message.new_chat_members ?? []) await upsertMember(db, chat.id, user);
  if (message.left_chat_member) {
    await db.from("telegram_chat_members").update({ left_at: new Date().toISOString() }).eq("chat_id", chat.id).eq("tg_id", message.left_chat_member.id);
  }

  await me();
  // «/command», or — in an enabled chat — a keyboard button or «Тифліс …» in plain text (like Iris).
  const human = state.enabled && message.from && !message.from.is_bot;
  const aiQuestion = (value: string) => {
    const question = parseAiQuestion(value);
    return question ? { command: "ask", args: question, fromText: true } : null;
  };
  const parsed = parseCommand(text, botUsername) ?? (human ? parseKeyboardButton(text) ?? parseTextCommand(text) ?? aiQuestion(text) : null);
  if (state.enabled) {
    for (const user of message.new_chat_members ?? []) await welcome(db, chat.id, user);
  }
  if (!parsed && state.enabled && message.from && !message.from.is_bot) {
    const note = parseHashtagNote(text);
    if (note) return await showNote(db, chat.id, note, message.message_id);
    if ((message.reply_to_message || message.external_reply) && isThanks(text)) return await recordThanks(db, chat.id, message);
    return;
  }
  if (!parsed || !message.from) return;
  const replyTo = message.message_id;

  if (!state.enabled) {
    if (parsed.command === "enable" && await isPortalAdmin(db, message.from.id)) {
      await db.from("telegram_chats").update({ enabled: true }).eq("chat_id", chat.id);
      await registerChatCommands(chat.id);
      await send(chat.id, "✅ Увімкнено. Тепер я працюю в цьому чаті. /help — що я вмію.", replyTo);
    } else if (COMMANDS.some((command) => command.command === parsed.command) || parsed.command === "enable") {
      await send(chat.id, "Я працюю лише в робочому чаті Тифлісу. Адмін порталу може ввімкнути мене тут командою /enable.", replyTo);
    }
    return;
  }

  const caller = message.from.first_name || "Хтось";
  const department = DEPARTMENT_COMMANDS[parsed.command];
  if (department) return await callDepartment(db, chat.id, department, caller, parsed.args, replyTo, message.from.id);
  switch (parsed.command) {
    case "start":
    case "menu":
      return void await sendKeyboard(chat.id, replyTo);
    case "sections":
      return void await sendMenu(chat.id, "main", replyTo);
    case "hidekeyboard":
      return void await hideKeyboard(chat.id, replyTo);
    case "help":
    case "today":
    case "best":
    case "horoscope":
    case "birthdays":
    case "lunch":
    case "weather":
    case "thanks":
    case "notes":
    case "roles":
      return void await send(chat.id, await simpleAnswer(db, chat.id, parsed.command, message.from) as string, replyTo);
    case "chance":
      return void await send(chat.id, formatChance(parsed.args, `${chat.id}:${kyivDateKey()}:chance:${normalizeQuestion(parsed.args)}`), replyTo);
    case "choose":
      return void await send(chat.id, formatChoice(parsed.args, `${chat.id}:${kyivDateKey()}:choose:${normalizeQuestion(parsed.args)}`), replyTo);
    case "who":
      return void await send(chat.id, await who(db, chat.id, parsed.args), replyTo);
    case "poll":
      return await sendPoll(chat.id, parsed.args, replyTo);
    case "stats":
      return void await send(chat.id, await chatStats(db, chat.id, parsed.args), replyTo);
    case "find":
      return await findMessages(db, chat.id, message, parsed.args);
    case "ask":
      return await askAi(db, chat.id, message.from.id, parsed.args, replyTo, !("fromText" in parsed));
    case "note":
      return await saveNote(db, chat.id, message, parsed.args);
    case "delnote":
      return await deleteNote(db, chat.id, message, parsed.args);
    case "role":
      return await setRole(db, chat.id, message, parsed.args);
    case "enable":
      return void await send(chat.id, "Я вже працюю тут. /help — що я вмію.", replyTo);
    default:
      return;
  }
}

/* ─── Hand-off to the older bot function ─── */

/*
 * Before this function, `quick-responder` was the bot's webhook: it links
 * accounts on /start in private chat and handles the approval buttons
 * (callback_query). Telegram allows one webhook per bot, so this function
 * receives everything and passes every update it does not own, unchanged.
 * Group messages stay here: the older function would only log them.
 */
const LEGACY_WEBHOOK_URL = SUPABASE_URL + "/functions/v1/quick-responder";

function ownsUpdate(update: Update): boolean {
  if (update.my_chat_member) return true;
  // Menu buttons («menu:…», «do:…») are ours; the approval buttons go on to quick-responder.
  if (update.callback_query) return parseMenuData(update.callback_query.data ?? "") !== null;
  const type = (update.message ?? update.edited_message)?.chat?.type;
  return type === "group" || type === "supergroup";
}

async function forwardToLegacy(raw: string) {
  try {
    // quick-responder accepts updates only with the webhook secret (it can no
    // longer tell a real Telegram update from a forged one otherwise).
    const response = await fetch(LEGACY_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": await webhookSecret() },
      body: raw,
    });
    if (!response.ok) console.error("legacy webhook answered", response.status);
  } catch (error) {
    console.error("legacy webhook unreachable", redactToken(String(error), BOT_TOKEN));
  }
}

/**
 * Telegram resends an update it thinks was lost (a slow answer, a dropped
 * connection). The first delivery is recorded; a repeat is skipped, so nobody
 * gets the same answer twice. On a database error the update is handled anyway.
 */
async function firstDelivery(db: Db, updateId: number): Promise<boolean> {
  const { error } = await db.from("telegram_processed_updates").insert({ update_id: updateId });
  if (error?.code === "23505") return false;
  if (error) console.error("update dedup failed", error.code ?? "", error.message ?? "");
  // Now and then, forget updates older than two days.
  if (updateId % 50 === 0) {
    await db.from("telegram_processed_updates").delete().lt("created_at", new Date(Date.now() - 2 * 86_400_000).toISOString());
  }
  return true;
}

/** Hands the webhook back to the older function (rollback). */
async function restoreLegacy() {
  const hook = await tg("setWebhook", { url: LEGACY_WEBHOOK_URL, secret_token: await webhookSecret(), drop_pending_updates: false });
  const after = await tg("getWebhookInfo");
  return { ok: Boolean(hook.ok), hook, webhook: after.result };
}

/**
 * The command menu (the «/» button in the message field) for one chat. The
 * all-group-chats list covers every group; the chat's own list is set too, so
 * the menu shows even where a client prefers the more specific scope.
 */
async function registerChatCommands(chatId: number) {
  return await tg("setMyCommands", { commands: COMMANDS, scope: { type: "chat", chat_id: chatId } });
}

/* ─── The owner's channel (posts approved by the owner in the session) ─── */

/** Only these channels; the bot must be their admin with «post messages». */
const CHANNELS = new Set(["@loranius_page"]);

async function channelCheck(chat: string) {
  await me();
  const info = await tg<{ id: number; title?: string; type: string }>("getChat", { chat_id: chat });
  const member = await tg<{ status: string; can_post_messages?: boolean }>("getChatMember", { chat_id: chat, user_id: botId });
  return { ok: Boolean(info.ok && member.ok), bot: botUsername, title: info.result?.title ?? null, status: member.result?.status ?? null, can_post: member.result?.can_post_messages ?? false, error: info.description ?? member.description ?? null };
}

/** Text (HTML) or a photo by public URL with the text as its caption (Telegram allows 1024 characters there). */
async function channelPost(chat: string, text: string, photoUrl: string) {
  if (photoUrl) {
    if (text.length > 1024) return { ok: false, error: "Caption over 1024 characters" };
    return await tg<{ message_id: number }>("sendPhoto", { chat_id: chat, photo: photoUrl, caption: text, parse_mode: "HTML" });
  }
  return await tg<{ message_id: number }>("sendMessage", { chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true });
}

/* ─── Setup (called once from the database with the cron secret) ─── */

const PORTAL_BUTTON = { type: "web_app", text: "Портал", web_app: { url: "https://loranius.github.io/tiflis/" } };

/** The «Портал» button in one person's private chat, to try it before setup() gives it to everyone. */
async function portalButton(db: Db, userId: string) {
  const { data: user, error } = await db.from("users").select("tg_id,fired").eq("id", userId).maybeSingle();
  if (error) return { ok: false, error: "Database error" };
  if (!user?.tg_id || user.fired === true) return { ok: false, error: "No linked Telegram" };
  // A private chat has the same id as the person.
  const result = await tg("setChatMenuButton", { chat_id: Number(user.tg_id), menu_button: PORTAL_BUTTON });
  return { ok: result.ok, error: result.description };
}

async function setup(url: string) {
  await me();
  const info = await tg<{ url: string; pending_update_count: number; last_error_message?: string }>("getWebhookInfo");
  const current = info.result?.url ?? "";
  // The portal's older function may hand the webhook over: everything that is
  // not a group update is forwarded back to it (see `forwardToLegacy`).
  if (current && current !== url && current !== LEGACY_WEBHOOK_URL) return { ok: false, conflict: current, bot: botUsername };
  const secret = await webhookSecret();
  const hook = await tg("setWebhook", { url, secret_token: secret, allowed_updates: ["message", "edited_message", "my_chat_member", "callback_query"], drop_pending_updates: false });
  const commands = await tg("setMyCommands", { commands: COMMANDS, scope: { type: "all_group_chats" }, language_code: "" });
  // Private chats only: the button next to the message field opens the portal already signed in.
  const menuButton = await tg("setChatMenuButton", { menu_button: PORTAL_BUTTON });
  const db: Db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: chats } = await db.from("telegram_chats").select("chat_id").eq("enabled", true);
  const perChat = await Promise.all(((chats ?? []) as Array<{ chat_id: number }>).map((chat) => registerChatCommands(Number(chat.chat_id))));
  const after = await tg("getWebhookInfo");
  return { ok: Boolean(hook.ok && commands.ok && menuButton.ok), bot: botUsername, hook, commands, menuButton, perChat, webhook: after.result };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false }, 405);
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !BOT_TOKEN) return json({ ok: false, error: "Server configuration error" }, 503);

  const cronHeader = req.headers.get("x-cron-secret");
  if (cronHeader !== null) {
    if (!CRON_SECRET || !timingSafeEqual(cronHeader, CRON_SECRET)) return json({ ok: false, error: "Forbidden" }, 403);
    const body = await req.json().catch(() => ({}));
    if (body.action === "info") {
      await me();
      const info = await tg("getWebhookInfo");
      return json({ ok: true, bot: botUsername, webhook: info.result });
    }
    if (body.action === "setup" && typeof body.url === "string" && body.url.startsWith("https://")) return json(await setup(body.url));
    if (body.action === "restore") return json(await restoreLegacy());
    if (body.action === "portal_button" && typeof body.user_id === "string") {
      const db: Db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
      return json(await portalButton(db, body.user_id));
    }
    // A check of the weather source from the database (no chat is touched).
    if (body.action === "weather") {
      const weather = await getWeather();
      return json({ ok: Boolean(weather), text: formatWeather(weather), context: weather ? weatherContext(weather) : null });
    }
    // Shows the keyboard in one enabled staff chat (the owner asked in the session).
    if (body.action === "keyboard" && Number.isSafeInteger(body.chat_id)) {
      const db: Db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: chat } = await db.from("telegram_chats").select("enabled").eq("chat_id", body.chat_id).maybeSingle();
      if (!chat?.enabled) return json({ ok: false, error: "Chat not enabled" }, 403);
      return json(await sendKeyboard(body.chat_id));
    }
    if (typeof body.chat === "string" && body.action?.startsWith?.("channel_")) {
      if (!CHANNELS.has(body.chat)) return json({ ok: false, error: "Channel not allowed" }, 403);
      if (body.action === "channel_check") return json(await channelCheck(body.chat));
      if (body.action === "channel_post" && typeof body.text === "string" && body.text.trim()) {
        const photo = typeof body.photo_url === "string" && body.photo_url.startsWith("https://") ? body.photo_url : "";
        return json(await channelPost(body.chat, body.text, photo));
      }
      if (body.action === "channel_delete" && Number.isSafeInteger(body.message_id)) return json(await tg("deleteMessage", { chat_id: body.chat, message_id: body.message_id }));
    }
    return json({ ok: false, error: "Unknown action" }, 400);
  }

  const telegramHeader = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!timingSafeEqual(telegramHeader, await webhookSecret())) return json({ ok: false }, 401);

  const db: Db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const raw = await req.text();
    const update: Update = JSON.parse(raw);
    if (Number.isSafeInteger(update.update_id) && !(await firstDelivery(db, update.update_id))) return json({ ok: true });
    if (!ownsUpdate(update)) await forwardToLegacy(raw);
    else if (update.my_chat_member) await onBotMembership(db, update);
    else if (update.callback_query) await onCallback(db, update.callback_query);
    else if (update.message) await onMessage(db, update.message);
    else if (update.edited_message) await onEdited(db, update.edited_message);
  } catch (error) {
    const detail = error instanceof Error ? error.stack ?? `${error.name}: ${error.message}` : String(error);
    console.error("tiflis-telegram-bot failed", redactToken(detail, BOT_TOKEN));
  }
  // Always 200: Telegram would otherwise retry the same update.
  return json({ ok: true });
});
