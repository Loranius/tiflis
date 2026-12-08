import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const BOT_TOKEN = Deno.env.get("BOT_TOKEN") ?? "";
const SUPA_URL  = Deno.env.get("SUPABASE_URL") ?? "";
const SUPA_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
  ?? Deno.env.get("SUPABASE_SECRET_KEYS")
    ?? "";
    const GROQ_KEY       = Deno.env.get("GROQ_KEY") ?? "";
const CEREBRAS_KEY   = Deno.env.get("CEREBRAS_KEY") ?? "";

// ── Розумний роутер: Groq ↔ Cerebras (round-robin по секунді) ──
// Cerebras: швидкий, безкоштовний ліміт ~60k токенів/хв
// Groq: стабільний, ліміт ~14.4k запитів/день на безкоштовному
async function callLLM(params: {
  messages: {role:string;content:string}[];
  system?: string;
  max_tokens?: number;
  temperature?: number;
  preferCerebras?: boolean; // примусово Cerebras для швидких відповідей
}): Promise<string> {
  const { messages, system, max_tokens = 512, temperature = 0.7, preferCerebras = false } = params;

  // Вибір провайдера: round-robin по секунді + явна перевага
  const useCerebras = CEREBRAS_KEY && (preferCerebras || new Date().getSeconds() % 2 === 1);

  if (useCerebras) {
    // Cerebras API (OpenAI-сумісний)
    // llama-3.3-70b видалено з Cerebras — пробуємо llama3.1-8b, потім gpt-oss-120b
    const msgs = system
      ? [{ role: "system", content: system }, ...messages]
      : messages;
    for (const cerebrasModel of ["gpt-oss-120b", "zai-glm-4.7"]) {
      const r = await fetch("https://api.cerebras.ai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${CEREBRAS_KEY}` },
        body: JSON.stringify({
          model: cerebrasModel,
          max_tokens,
          temperature,
          messages: msgs,
        }),
      });
      if (r.ok) {
        const d = await r.json();
        const text = d?.choices?.[0]?.message?.content?.trim();
        if (text) return text;
      } else {
        console.warn(`Cerebras error (${cerebrasModel}):`, r.status, await r.text());
      }
    }
    // Fallback на Groq
  }

  // Groq (fallback або основний)
  if (!GROQ_KEY) throw new Error("No LLM provider available");
  const msgs2 = system
    ? [{ role: "system", content: system }, ...messages]
    : messages;
  const r2 = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${GROQ_KEY}` },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      max_tokens,
      temperature,
      messages: msgs2,
    }),
  });
  if (!r2.ok) throw new Error(`Groq error: ${r2.status} ${await r2.text()}`);
  const d2 = await r2.json();
  return d2.choices?.[0]?.message?.content?.trim() ?? "";
}


// ── Groq-only виклик (для гороскопів) ─────────────────────────────────
async function callGroqOnly(params: {
  messages: {role:string;content:string}[];
  system?: string;
  max_tokens?: number;
  temperature?: number;
}): Promise<string> {
  const { messages, system, max_tokens = 512, temperature = 0.7 } = params;
  if (!GROQ_KEY) throw new Error("GROQ_KEY not configured");
  const msgs = system
    ? [{ role: "system", content: system }, ...messages]
    : messages;
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${GROQ_KEY}` },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      max_tokens,
      temperature,
      messages: msgs,
    }),
  });
  if (!r.ok) throw new Error(`Groq error: ${r.status} ${await r.text()}`);
  const d = await r.json();
  return d.choices?.[0]?.message?.content?.trim() ?? "";
}

const ANTHROPIC_KEY  = Deno.env.get("ANTHROPIC_KEY") ?? "";

    const TG = `https://api.telegram.org/bot${BOT_TOKEN}`;
    const db = createClient(SUPA_URL, SUPA_KEY);

// ── Who may call this function (security, December 2026) ──────────────────
// Telegram no longer posts here: tiflis-telegram-bot owns the webhook and
// forwards private messages and button presses with the same secret it gets
// from Telegram (X-Telegram-Bot-Api-Secret-Token, derived from the bot token).
// Without it anyone could post a fake «✅ Дозволити» press and run a pending
// action (fire a person, change the schedule).
// The old portal's requests (x-portal-key) used a fixed public value; the new
// portal never calls them, so they now need the PORTAL_KEY secret and are off
// while it is not set.
const PORTAL_KEY = Deno.env.get("PORTAL_KEY") ?? "";

function timingSafeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return difference === 0;
}

/** True when x-cron-key matches the cron key kept in Vault (or a CRON_KEY secret, if one is set). */
async function cronKeyOk(key: string): Promise<boolean> {
  const envKey = Deno.env.get("CRON_KEY") ?? "";
  if (envKey && timingSafeEqual(key, envKey)) return true;
  const { data, error } = await db.rpc("tiflis_check_cron_key", { p_key: key });
  if (error) console.error("cron key check failed:", error.message);
  return data === true;
}

async function webhookSecret(): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`tiflis-telegram-webhook:${BOT_TOKEN}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The approval buttons are for the sysadmin only: the person they were sent to. */
async function isApprover(tgId: number): Promise<boolean> {
  if (!tgId) return false;
  const { data } = await db.from("users").select("tg_id,chat_id").eq("id", "sysadmin").single();
  const ids = [data?.tg_id, data?.chat_id].filter(Boolean).map(String);
  return ids.includes(String(tgId));
}

    const CORS = {
      "Access-Control-Allow-Origin":  "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, x-portal-key",
          };

          function json(data: unknown, status = 200) {
            return new Response(JSON.stringify(data), {
                status,
                    headers: { "Content-Type": "application/json", ...CORS },
                      });
                      }

                      async function send(chatId: number | string, text: string) {
                        const id = Number(chatId);
                          if (!id) { console.warn("send: invalid chatId", chatId); return; }
                            const res = await fetch(`${TG}/sendMessage`, {
                                method: "POST",
                                    headers: { "Content-Type": "application/json" },
                                        body: JSON.stringify({ chat_id: id, text, parse_mode: "HTML" }),
});
if (!res.ok) console.error(`TG error (chat_id=${id}):`, await res.text());
}

async function sendWithButtons(
chatId: number | string,
text: string,
buttons: Array<{ text: string; callback_data: string }>[],
) {
const id = Number(chatId);
if (!id) return;
const res = await fetch(`${TG}/sendMessage`, {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({
chat_id: id,
text,
parse_mode: "HTML",
reply_markup: { inline_keyboard: buttons },
}),
});
if (!res.ok) console.error(`TG sendWithButtons error (chat_id=${id}):`, await res.text());
}

async function answerCallback(callbackQueryId: string, text?: string) {
await fetch(`${TG}/answerCallbackQuery`, {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({ callback_query_id: callbackQueryId, text: text || "" }),
});
}

async function editMessage(chatId: number, messageId: number, text: string) {
await fetch(`${TG}/editMessageText`, {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({
chat_id: chatId,
message_id: messageId,
text,
parse_mode: "HTML",
reply_markup: { inline_keyboard: [] },
}),
});
}

async function broadcast(text: string, roles?: string[]) {
const { data, error } = await db
.from("users")
.select("chat_id, tg_id, role, role2, fired");

if (error) { console.error("broadcast DB error:", error); return; }
if (!data?.length) { console.warn("broadcast: no users found"); return; }

let sent = 0;
for (const u of data) {
if (u.fired) continue;
if (roles?.length) {
if (!roles.includes(u.role) && !(u.role2 && roles.includes(u.role2))) continue;
}
const destId = u.chat_id || u.tg_id;
if (!destId) continue;
await send(destId, text);
sent++;
}
console.log(`broadcast: sent to ${sent} users`);
}

async function handleStart(
chatId: number,
tgId: number,
username: string,
firstName: string,
) {
const { data: user } = await db
.from("users")
.select("id,display_name,login")
.eq("tg_id", String(tgId))
.single();

if (user) {
await send(chatId, `✅ Твій акаунт вже прив'язано до <b>${user.display_name || user.login}</b>.`);
return;
}

await db.from("pending_tg").upsert(
{
tg_id:      String(tgId),
tg_username: username || "",
chat_id:    String(chatId),
first_name: firstName || "",
created_at: new Date().toISOString(),
},
{ onConflict: "tg_id" },
);

await send(
chatId,
`👋 Привіт, <b>${firstName || "друже"}</b>!\n\n` +
`Я бот порталу <b>Тифліс</b>.\n` +
`Твій Telegram ID: <code>${tgId}</code>\n\n` +
`Повідом цей ID адміністратору — після прив'язки будеш отримувати сповіщення тут ✌️`,
);
}



async function handleMorakxApproval(
  callbackQueryId: string,
  chatId: number,
  messageId: number,
  tgId: number,
  data: string,
) {
  const [action, actionId] = data.split(":");

  if (!await isApprover(tgId)) {
    await answerCallback(callbackQueryId, "Підтверджувати може лише сисадмін");
    return;
  }

  const { data: row } = await db.from("settings").select("value").eq("key", "morakx_pending_" + actionId).single();
  if (!row?.value) {
    await answerCallback(callbackQueryId, "Запит вже оброблено або застарів");
    await editMessage(chatId, messageId, "Цей запит вже неактуальний.");
    return;
  }

  const pending = JSON.parse(row.value);
  await db.from("settings").delete().eq("key", "morakx_pending_" + actionId);

  if (action === "morakx_decline") {
    await answerCallback(callbackQueryId, "Відхилено");
    await editMessage(chatId, messageId,
      "❌ <b>Відхилено</b>\n\nДія <i>" + pending.description + "</i> скасована."
    );
    await db.from("settings").upsert(
      { key: "morakx_result_" + actionId, value: JSON.stringify({ status: "declined", message: "Діма відхилив цю дію." }) },
      { onConflict: "key" }
    );
    return;
  }

  // ── Виконуємо дію ──────────────────────────────────────────────
  let resultMsg = "Виконано.";
  try {
    const act = pending.action;
    const params = pending.params || {};

    if (act === "update_schedule") {
      // { userId, date, shift }
      await db.from("schedule").upsert(
        { user_id: params.userId, date: params.date, shift: params.shift },
        { onConflict: "user_id,date" }
      );
      resultMsg = "Графік оновлено: " + params.date + " → " + params.shift;

    } else if (act === "add_notification") {
      // { title, body, priority, roles? }
      const notifRoles: string[] | null = Array.isArray(params.roles) && params.roles.length ? params.roles : null;
      await db.from("notifications").insert({
        title: params.title, body: params.body,
        priority: params.priority || "medium",
        roles: notifRoles,
        created_at: new Date().toISOString(),
      });
      // Реальна розсилка в Telegram
      const { data: notifUsers } = await db.from("users")
        .select("chat_id,tg_id,role,role2,display_name,login")
        .eq("fired", false);
      let notifSent = 0;
      for (const nu of (notifUsers || []) as any[]) {
        if (notifRoles && !notifRoles.includes(nu.role) && !notifRoles.includes(nu.role2)) continue;
        const nuDest = parseInt(String(nu.chat_id || nu.tg_id || ""), 10);
        if (!nuDest || isNaN(nuDest)) continue;
        try {
          await fetch(`${TG}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: nuDest,
              text: `🔔 <b>${params.title}</b>\n\n${params.body || ""}\n\n<i>Від: Моракс · Тифліс</i>`,
              parse_mode: "HTML",
            }),
          });
          notifSent++;
        } catch(e) { console.warn("notif send error:", e); }
      }
      resultMsg = `Сповіщення "${params.title}" надіслано ${notifSent} особам в Telegram.`;

    } else if (act === "update_duty") {
      // { key, dutyIndex, userId, add: true/false }
      const { data: existRow } = await db.from("settings").select("value").eq("key", params.key).single();
      const saved = (() => { try { return JSON.parse(existRow?.value || "{}"); } catch { return {}; } })();
      const arr: string[] = Array.isArray(saved[String(params.dutyIndex)]) ? saved[String(params.dutyIndex)] : (saved[String(params.dutyIndex)] ? [saved[String(params.dutyIndex)]] : []);
      const newArr = params.add ? [...new Set([...arr, params.userId])] : arr.filter((id: string) => id !== params.userId);
      saved[String(params.dutyIndex)] = newArr;
      await db.from("settings").upsert({ key: params.key, value: JSON.stringify(saved) }, { onConflict: "key" });
      resultMsg = "Обов'язок оновлено.";

    } else if (act === "fire_user") {
      await db.from("users").update({ fired: params.fired ?? true }).eq("id", params.userId);
      resultMsg = (params.fired ? "Звільнено" : "Відновлено") + " користувача.";

    } else {
      resultMsg = "Невідома дія: " + act;
    }

    await answerCallback(callbackQueryId, "✅ Виконано!");
    await editMessage(chatId, messageId,
      "✅ <b>Підтверджено і виконано</b>\n\n" + resultMsg + "\n\n<i>Моракс · Тифліс</i>"
    );
    await db.from("settings").upsert(
      { key: "morakx_result_" + actionId, value: JSON.stringify({ status: "approved", message: "✅ " + resultMsg }) },
      { onConflict: "key" }
    );

  } catch(e: any) {
    await answerCallback(callbackQueryId, "Помилка виконання");
    await editMessage(chatId, messageId, "❌ Помилка при виконанні: " + (e?.message || "невідома"));
    await db.from("settings").upsert(
      { key: "morakx_result_" + actionId, value: JSON.stringify({ status: "error", message: "Помилка: " + (e?.message || "") }) },
      { onConflict: "key" }
    );
  }
}




Deno.serve(async (req: Request) => {
if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
if (req.method === "GET") return json({ status: "ok", bot: BOT_TOKEN ? "configured" : "MISSING BOT_TOKEN" });
if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: CORS });

// ── Портальні запити ──────────────────────────────────────────────────────
if (req.headers.has("x-portal-key") && !(PORTAL_KEY && timingSafeEqual(req.headers.get("x-portal-key") ?? "", PORTAL_KEY))) {
  return json({ ok: false, error: "Forbidden" }, 403);
}
if (req.headers.has("x-portal-key")) {
try {
const body = await req.json();
const { action, text, roles, chat_id, buttons } = body;

if (action === "broadcast") {
await broadcast(text, roles);
return json({ ok: true });
}

if (action === "send_personal" && chat_id != null) {
await send(chat_id, text);
return json({ ok: true });
}

if (action === "send_photo_personal" && chat_id != null) {
  const { photoBase64, mediaType: mType, caption: cap } = body;
  if (!photoBase64) return json({ ok: false, error: "photoBase64 required" }, 400);
  const numericChatId = Number(chat_id);
  if (!numericChatId) return json({ ok: false, error: "invalid chat_id" }, 400);
  try {
    // Конвертуємо base64 → Uint8Array і відправляємо як multipart/form-data
    const b64 = photoBase64.replace(/^data:image\/[^;]+;base64,/, '');
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: mType || 'image/jpeg' });
    const form = new FormData();
    form.append('chat_id', String(numericChatId));
    form.append('photo', blob, 'photo.jpg');
    if (cap) form.append('caption', cap.replace(/<[^>]+>/g, '').slice(0, 1024));
    const tgResp = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendPhoto`, {
      method: 'POST', body: form,
    });
    const tgData = await tgResp.json();
    if (tgData.ok) return json({ ok: true });
    console.warn('TG sendPhoto error:', tgData.description);
    // Fallback — відправляємо текстом з підписом
    if (cap) await send(numericChatId, cap + '\n📷 <i>[фото не вдалось відправити]</i>');
    return json({ ok: true, warn: tgData.description });
  } catch(e) {
    console.error('send_photo_personal error:', e);
    return json({ ok: false, error: String(e) }, 502);
  }
}

if (action === "generate_horoscope") {
  if (!GROQ_KEY) return json({ ok: false, error: "No Groq key configured" }, 500);
  const { prompt, zodiac } = body;
  if (!prompt) return json({ ok: false, error: "prompt required" }, 400);

  // ── Server-side fetch реального гороскопу (без CORS проблем) ──────────
  const SIGN_EN: Record<string,string> = {
    "♈ Овен":"aries","♉ Телець":"taurus","♊ Близнюки":"gemini","♋ Рак":"cancer",
    "♌ Лев":"leo","♍ Діва":"virgo","♎ Терези":"libra","♏ Скорпіон":"scorpio",
    "♐ Стрілець":"sagittarius","♑ Козеріг":"capricorn","♒ Водолій":"aquarius","♓ Риби":"pisces",
  };
  let baseHoroscope = "";
  if (zodiac && SIGN_EN[zodiac]) {
    try {
      const hr = await fetch("https://freehoroscopeapi.com/api/v1/get-horoscope/daily?sign=" + SIGN_EN[zodiac]);
      if (hr.ok) {
        const hj = await hr.json();
        baseHoroscope = hj?.data?.horoscope ?? "";
      }
    } catch(e) { console.warn("freehoroscopeapi fetch error:", e); }
  }

  // Вставляємо базу в промпт якщо отримали
  const finalPrompt = baseHoroscope
    ? "РЕАЛЬНИЙ АСТРОЛОГІЧНИЙ ПРОГНОЗ ДНЯ (використай як змістовну основу — не переклад, а переосмислення):\n\"" + baseHoroscope + "\"\n\n" + prompt
    : prompt;

  let horoText = "";
  try {
    horoText = await callGroqOnly({
      system: "Ти астролог-гуморист. Відповідай ТІЛЬКИ українською. Будь креативним та розважальним.",
      messages: [{ role: "user", content: finalPrompt }],
      max_tokens: 2000,
      temperature: 0.8,
    });
  } catch(e) { return json({ ok: false, error: String(e) }, 502); }

  if (!horoText) return json({ ok: false, error: "Empty response" }, 502);
  return json({ ok: true, text: horoText });
}

if (action === "read_duties_photo") {
  if (!ANTHROPIC_KEY) return json({ ok: false, error: "ANTHROPIC_KEY not configured" }, 500);
  const { imageBase64, mediaType, prompt } = body;
  if (!imageBase64 || !prompt) return json({ ok: false, error: "imageBase64 and prompt required" }, 400);

  const aiResp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": ANTHROPIC_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 4096,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType || "image/jpeg", data: imageBase64 } },
          { type: "text", text: prompt }
        ]
      }]
    }),
  });

  if (!aiResp.ok) {
    const errText = await aiResp.text();
    console.error("Anthropic API error:", errText);
    return json({ ok: false, error: "Anthropic API error", detail: errText }, 502);
  }

  const aiData = await aiResp.json();
  const text = (aiData.content || []).map((b: {type:string;text?:string}) => b.text || "").join("").trim();
  return json({ ok: true, text });
}


if (action === "morakx_request_approval") {
  // Моракс просить підтвердження у Діми через Telegram
  if (!GROQ_KEY) return json({ ok: false, error: "GROQ_KEY not configured" }, 500);
  const { pendingAction, requesterName, description } = body;
  if (!pendingAction || !description) return json({ ok: false, error: "pendingAction required" }, 400);

  // Зберігаємо pending action в settings
  const actionId = String(Date.now());
  await db.from("settings").upsert(
    { key: "morakx_pending_" + actionId, value: JSON.stringify({ ...pendingAction, actionId, requesterName, createdAt: new Date().toISOString() }) },
    { onConflict: "key" }
  );

  // Знаходимо chat_id Діми (sysadmin)
  const { data: dima } = await db
    .from("users")
    .select("chat_id,tg_id,display_name")
    .eq("id", "sysadmin")
    .single();

  const dimaChatId = dima?.chat_id || dima?.tg_id;
  if (!dimaChatId) return json({ ok: false, error: "Діма не прив'язав Telegram" }, 400);

  // Надсилаємо Дімі підтвердження
  const msg =
    "🤖 <b>Моракс запитує підтвердження</b>\n\n" +
    "👤 Хто просить: <b>" + (requesterName || "Невідомий") + "</b>\n" +
    "📋 Дія: <b>" + description + "</b>\n\n" +
    "⚠️ Після підтвердження зміна відбудеться автоматично.";

  await sendWithButtons(Number(dimaChatId), msg, [[
    { text: "✅ Дозволити", callback_data: "morakx_approve:" + actionId },
    { text: "❌ Відхилити", callback_data: "morakx_decline:" + actionId },
  ]]);

  return json({ ok: true, actionId });
}

if (action === "morakx_check_approval") {
  // Клієнт перевіряє чи дія виконана
  const { actionId } = body;
  const { data: row } = await db.from("settings").select("value").eq("key", "morakx_result_" + actionId).single();
  if (!row) return json({ ok: true, status: "pending" });
  const result = JSON.parse(row.value);
  return json({ ok: true, status: result.status, message: result.message });
}

if (action === "chat_assistant") {
 if (!GROQ_KEY && !CEREBRAS_KEY) return json({ ok: false, error: "No LLM key configured" }, 500);
  const { systemPrompt: sysP, history: hist, userMessage } = body;
  if (!userMessage) return json({ ok: false, error: "userMessage required" }, 400);

  const messages: any[] = [];
  if (Array.isArray(hist)) {
    hist.slice(-8).forEach((m: {role:string;content:string}) => {
      if (m.role && m.content) messages.push({ role: m.role, content: m.content });
    });
  }
  messages.push({ role: "user", content: userMessage });

  let text = "";
  try {
    const preferCerebras = messages.length > 3;
    text = await callLLM({
      system: sysP || "Ти Моракс, асистент ресторану Тифліс. Відповідай українською.",
      messages,
      max_tokens: 512,
      temperature: 0.7,
      preferCerebras,
    });
  } catch(e) {
    console.error("LLM chat error:", e);
    return json({ ok: false, error: "LLM error" }, 502);
  }
  return json({ ok: true, text });
}

return json({ ok: false, error: "unknown action" }, 400);
} catch (e) {
console.error("portal error:", e);
return json({ ok: false, error: String(e) }, 500);
}
}

// ── Cron-запити ───────────────────────────────────────────────────────────
// pg_cron sends the key it reads from Vault; the database checks it
// (tiflis_check_cron_key), so the value is never copied into a secret.
const cronHeader = req.headers.get("x-cron-key") ?? "";
if (cronHeader && await cronKeyOk(cronHeader)) {
try {
const body = await req.json();
const { action } = body;

if (action === "cron_horoscope") {
const todayISO = new Date().toISOString().slice(0, 10);
const logKey   = `horoscope_${todayISO}`;

const { data: existing } = await db
.from("cron_log").select("id").eq("key", logKey).single();
if (existing) return json({ ok: true, skipped: true, reason: "already sent today" });

await db.from("cron_log").insert({ key: logKey, created_at: new Date().toISOString() });

const WORKING_SHIFTS = ["Р", "СН", "Б", "С", "Р/Б", "СН/Б"];

const { data: allUsers, error: usersErr } = await db
.from("users")
.select("id, display_name, role, role2, zodiac, chat_id, tg_id, fired");
if (usersErr || !allUsers?.length) {
return json({ ok: false, error: "users fetch failed", detail: String(usersErr) });
}

const { data: scheduleRows } = await db
.from("schedule").select("user_id, shift").eq("date", todayISO);
const scheduleMap: Record<string, string> = {};
for (const r of scheduleRows ?? []) scheduleMap[r.user_id] = r.shift;

const workingUsers: any[] = [];
const offUsers:     any[] = [];
for (const u of allUsers) {
if (u.fired)   continue;
if (!u.zodiac) continue;
const destId = u.chat_id || u.tg_id;
if (!destId)   continue;
const shift = (scheduleMap[u.id] || "").trim();
if (WORKING_SHIFTS.includes(shift)) workingUsers.push(u);
else                                offUsers.push(u);
}

const today = new Date().toLocaleDateString("uk-UA", {
weekday: "long", day: "numeric", month: "long",
});

const getRoleContext = (role: string) => {
const ctx: Record<string, any> = {
waiter:    { title: "Офіціанта",      workHint: "обслуговування гостей",  workLabel: "Зміна",    tipHint: "порада для роботи з гостями", shiftHint: "передбачення для зміни",        tableField: true  },
bartender: { title: "Бармена",        workHint: "коктейлі та бар",        workLabel: "За баром", tipHint: "порада для бару",             shiftHint: "передбачення для барної зміни", tableField: false },
admin:     { title: "Адміністратора", workHint: "управління рестораном",  workLabel: "День",     tipHint: "управлінська порада",         shiftHint: "передбачення для дня",          tableField: false },
sysadmin:  { title: "Адміністратора", workHint: "управління рестораном",  workLabel: "День",     tipHint: "управлінська порада",         shiftHint: "передбачення для дня",          tableField: false },
cook:      { title: "Кухаря",         workHint: "приготування страв",     workLabel: "Кухня",    tipHint: "кулінарна порада",            shiftHint: "передбачення для кухні",        tableField: false },
};
return ctx[role] ?? ctx.waiter;
};

const callGroq = async (prompt: string): Promise<string> => {
return await callLLM({
      messages: [{ role: "user", content: prompt }],
      max_tokens: 2000,
      temperature: 0.75,
      preferCerebras: true,
    });
};

const parseHoroscope = (raw: string) => {
const clean = raw.replace(/```json|```/g, "").trim()
.replace(/[⺀-⿿　-鿿가-퟿切-﫿︰-﹏]/g, "");
return JSON.parse(clean);
};

const buildWorkMsg = (result: any, zodiac: string, roleCtx: any) => [
`🔮 <b>Гороскоп на сьогодні</b>`,
`${zodiac} · ${roleCtx.title} · ${today}`,
``,
result.general,
``,
result.work             ? `💼 <b>${roleCtx.workLabel}:</b> <i>${result.work}</i>`          : "",
result.shift_prediction ? `🔮 <i>${result.shift_prediction}</i>`                           : "",
``,
result.civil            ? `🏠 <b>Особисте:</b> <i>${result.civil}</i>`                     : "",
result.civil_prediction ? `🌙 <i>${result.civil_prediction}</i>`                           : "",
``,
result.tip   ? `⭐ ${result.tip}`  : "",
result.lucky ? `🍀 Щасливе число: <b>${result.lucky.number}</b> · Колір: ${result.lucky.color}${result.lucky.table ? ` · Столик: ${result.lucky.table}` : ""}` : "",
``,
`<i>Портал персоналу · Тифліс</i>`,
].filter(Boolean).join("\n");

const buildOffMsg = (result: any, zodiac: string) => [
`🌿 <b>Гороскоп на сьогодні</b> — твій вихідний!`,
`${zodiac} · ${today}`,
``,
result.general,
``,
result.civil            ? `💛 <b>День:</b> <i>${result.civil}</i>`  : "",
result.civil_prediction ? `🌙 <i>${result.civil_prediction}</i>`    : "",
``,
result.tip   ? `⭐ ${result.tip}`  : "",
result.lucky ? `🍀 Щасливе число: <b>${result.lucky.number}</b> · Колір: ${result.lucky.color}` : "",
``,
`<i>Портал персоналу · Тифліс</i>`,
].filter(Boolean).join("\n");

const bySignRole: Record<string, { zodiac: string; role: string; members: any[] }> = {};
for (const u of workingUsers) {
const role = u.role || "waiter";
const key  = `${u.zodiac}::${role}`;
if (!bySignRole[key]) bySignRole[key] = { zodiac: u.zodiac, role, members: [] };
bySignRole[key].members.push(u);
}

let sentWork = 0;
for (const { zodiac, role, members } of Object.values(bySignRole)) {
try {
const roleCtx = getRoleContext(role);
const tableFieldLine = roleCtx.tableField
? `"lucky": { "number": число від 1 до 99, "color": "колір", "time": "ЧЧ:ХХ", "table": число від 1 до 20 }`
: `"lucky": { "number": число від 1 до 99, "color": "колір", "time": "ЧЧ:ХХ" }`;
const prompt = `КРИТИЧНО ВАЖЛИВО: відповідай ВИКЛЮЧНО українською мовою. ЗАБОРОНЕНО будь-які англійські слова. Жодних CJK/арабських символів. Лише українська мова та емодзі.\n\nТи астролог-гуморист для команди ресторану "Тифліс". Напиши гороскоп на сьогодні (${today}) для ${roleCtx.title} зі знаком ${zodiac}.\nГороскоп ПЕРСОНАЛІЗОВАНИЙ під роль «${roleCtx.title}»: 1) РОБОТА (${roleCtx.workHint}) 2) ЦИВІЛЬНЕ ЖИТТЯ.\nСтиль: позитивний, мотивуючий, легкий гумор, 100% українська мова.\n\nВідповідь ЛИШЕ у форматі JSON (без markdown):\n{\n  "sign": "${zodiac}", "role": "${roleCtx.title}", "date": "${today}",\n  "energy": ["емодзі"],\n  "general": "загальний текст 2-3 речення",\n  "work": "${roleCtx.workHint} — 1-2 речення",\n  "civil": "особисте/цивільне 1-2 речення",\n  "tip": "${roleCtx.tipHint}",\n  "shift_prediction": "${roleCtx.shiftHint}",\n  "civil_prediction": "містичне передбачення для вечора — 1 речення",\n  ${tableFieldLine}\n}`;
const raw    = await callGroq(prompt);
const result = parseHoroscope(raw);
const msg    = buildWorkMsg(result, zodiac, roleCtx);
for (const u of members) {
const destId = u.chat_id || u.tg_id;
await send(destId, msg);
sentWork++;
}
} catch (e) { console.warn("Horoscope work error:", zodiac, role, e); }
}

const bySignOff: Record<string, any[]> = {};
for (const u of offUsers) {
if (!bySignOff[u.zodiac]) bySignOff[u.zodiac] = [];
bySignOff[u.zodiac].push(u);
}

let sentOff = 0;
for (const [zodiac, members] of Object.entries(bySignOff)) {
try {
const prompt = `КРИТИЧНО ВАЖЛИВО: відповідай ВИКЛЮЧНО українською мовою. Жодних CJK/англійських символів.\n\nТи астролог-гуморист. Напиши гороскоп на сьогодні (${today}) для людини зі знаком ${zodiac}. Сьогодні у неї вихідний — зосередься на особистому житті, відпочинку, стосунках.\nСтиль: позитивний, теплий, 100% українська мова.\n\nВідповідь ЛИШЕ у форматі JSON (без markdown):\n{\n  "sign": "${zodiac}", "date": "${today}",\n  "energy": ["емодзі"],\n  "general": "загальний текст 2-3 речення",\n  "civil": "день і настрій 1-2 речення",\n  "civil_prediction": "містичне передбачення для вечора — 1 речення",\n  "tip": "порада для вихідного дня",\n  "lucky": { "number": число від 1 до 99, "color": "колір" }\n}`;
const raw    = await callGroq(prompt);
const result = parseHoroscope(raw);
const msg    = buildOffMsg(result, zodiac);
for (const u of members) {
const destId = u.chat_id || u.tg_id;
await send(destId, msg);
sentOff++;
}
} catch (e) { console.warn("Horoscope off-day error:", zodiac, e); }
}

return json({ ok: true, sentWork, sentOff });
}

if (action === "cron_lunch") {
const nowKyiv  = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Kiev" }));
const dow      = nowKyiv.getDay();
const todayISO = `${nowKyiv.getFullYear()}-${String(nowKyiv.getMonth()+1).padStart(2,"0")}-${String(nowKyiv.getDate()).padStart(2,"0")}`;

if (dow === 0 || dow === 6) return json({ ok: true, skipped: true, reason: "weekend" });

const logKey = `lunch_${todayISO}`;
const { data: existing } = await db.from("cron_log").select("id").eq("key", logKey).single();
if (existing) return json({ ok: true, skipped: true, reason: "already sent today" });
await db.from("cron_log").insert({ key: logKey, created_at: new Date().toISOString() });

const DAY_CATS: Record<number, string> = { 1: "Понеділок", 2: "Вівторок", 3: "Середа", 4: "Четвер", 5: "Пятниця" };
const dayNames: Record<number, string> = { 1: "понеділка", 2: "вівторка", 3: "середи", 4: "четверга", 5: "пятниці" };
const DEFAULT_LUNCH: Record<string, { name: string }[]> = {
"Понеділок": [{ name: "Борщ червоний" }, { name: "Люля на мангалі" }, { name: "Пюре / молода картопля" }, { name: "С-т з молодої капусти" }],
"Вівторок":  [{ name: "Мінестроне" },    { name: "Курка тереяки" },   { name: "Шафрановий рис" },         { name: "С-т з язиком" }],
"Середа":    [{ name: "Борщ зелений" },   { name: "Запечені голубці" },{ name: "С-т овочевий із зеленим соусом" }],
"Четвер":    [{ name: "Ворі-Ворі" },      { name: "Курячі шашлички" }, { name: "Картопля айдахо" },        { name: "С-т з молодої капусти з овочами" }],
"Пятниця":   [{ name: "Бульйон з півня" },{ name: "Свинина в кислосолодкому" }, { name: "Птітім" },        { name: "С-т з томатів" }],
};

const dayCat = DAY_CATS[dow];
let dishes: { name: string }[] = [];
try {
const { data: menuRow } = await db.from("settings").select("value").eq("key", "menu_items").single();
if (menuRow?.value) {
const menuItems = JSON.parse(menuRow.value);
dishes = menuItems[`lunch::${dayCat}`] ?? [];
}
} catch { /* fallback */ }

if (!dishes.length) dishes = DEFAULT_LUNCH[dayCat] ?? [];
if (!dishes.length) return json({ ok: false, error: `no dishes for ${dayCat}` });

const dishList = dishes.map((d: { name: string }) => `  • ${d.name}`).join("\n");
const text = `🥗 <b>Комплексний обід ${dayNames[dow]}:</b>\n\n${dishList}\n\n🕐 Приємного апетиту! — Тифліс`;

const WORKING_SHIFTS = ["Р", "СН", "Б", "С", "Р/Б", "СН/Б"];
const { data: waiters } = await db
.from("users").select("id, chat_id, tg_id, role, role2, fired").eq("fired", false);

const { data: scheduleRows } = await db
.from("schedule").select("user_id, shift").eq("date", todayISO);
const scheduleMap: Record<string, string> = {};
for (const r of scheduleRows ?? []) scheduleMap[r.user_id] = r.shift;

let sent = 0;
for (const u of waiters ?? []) {
if (u.role !== "waiter" && u.role2 !== "waiter") continue;
const shift = (scheduleMap[u.id] || "").trim();
if (!WORKING_SHIFTS.includes(shift)) continue;
const destId = u.chat_id || u.tg_id;
if (destId) { await send(destId, text); sent++; }
}

return json({ ok: true, sent, day: dayCat });
}

if (action === "cron_cash_rating") {
  // Надсилаємо кожному офіціанту його місце в рейтингу каси за поточну першу або другу половину місяця
  const nowKyiv = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Kiev" }));
  const day   = nowKyiv.getDate();
  const year  = nowKyiv.getFullYear();
  const month = nowKyiv.getMonth(); // 0-based
  const monthNum = month + 1;
  const mm = String(monthNum).padStart(2, "0");

  // Визначаємо яка половина: 1-го → перша (1–14), 16-го → друга (15–кінець)
  const isFirst = day === 1;
  const isSecond = day === 16;
  if (!isFirst && !isSecond) return json({ ok: true, skipped: true, reason: "not 1st or 16th" });

  const logKey = `cash_rating_${year}-${mm}-${isFirst ? "h1" : "h2"}`;
  const { data: existLog } = await db.from("cron_log").select("id").eq("key", logKey).single();
  if (existLog) return json({ ok: true, skipped: true, reason: "already sent" });
  await db.from("cron_log").insert({ key: logKey, created_at: new Date().toISOString() });

  const fromDay = isFirst ? 1 : 15;
  const toDay   = isFirst ? 14 : new Date(year, monthNum, 0).getDate();
  const fromISO = `${year}-${mm}-${String(fromDay).padStart(2, "0")}`;
  const toISO   = `${year}-${mm}-${String(toDay).padStart(2, "0")}`;

  const MONTHS_UA_R = ["січня","лютого","березня","квітня","травня","червня",
    "липня","серпня","вересня","жовтня","листопада","грудня"];
  const periodLabel = `${fromDay}–${toDay} ${MONTHS_UA_R[month]} ${year}`;

  // Завантажуємо офіціантів
  const { data: waiters, error: wErr } = await db
    .from("users")
    .select("id, display_name, login, role, role2, chat_id, tg_id, fired")
    .eq("fired", false);
  if (wErr || !waiters?.length) return json({ ok: false, error: "users fetch failed" });

  const waiterList = waiters.filter(u => u.role === "waiter" || u.role2 === "waiter");
  if (!waiterList.length) return json({ ok: true, skipped: true, reason: "no waiters" });

  // Завантажуємо касу за діапазон дат
  const { data: cashRows } = await db
    .from("cash")
    .select("user_id, date, first_cash, cash")
    .gte("date", fromISO)
    .lte("date", toISO);

  // Підраховуємо суму по кожному офіціанту
  const totals: Record<string, number> = {};
  for (const row of (cashRows || [])) {
    const val = row.first_cash != null ? Number(row.first_cash) : (parseFloat(row.cash) || 0);
    totals[row.user_id] = (totals[row.user_id] || 0) + val;
  }

  // Сортуємо
  const ranked = waiterList
    .map(u => ({ u, total: totals[u.id] || 0 }))
    .sort((a, b) => b.total - a.total);

  const medals = ["🥇", "🥈", "🥉"];
  let sent = 0;

  for (let i = 0; i < ranked.length; i++) {
    const { u, total } = ranked[i];
    const destId = u.chat_id || u.tg_id;
    if (!destId) continue;

    // Пропускаємо тих хто взагалі не вносив касу в цей період
    if (total === 0) continue;

    const pos = i + 1;
    const medal = medals[i] || `#${pos}`;
    const leaderTotal = ranked[0].total;
    const diff = leaderTotal - total;
    const name = u.display_name || u.login;

    const lines = [
      `╔══════════════════╗`,
      `  💰 <b>РейтингКаси</b>`,
      `╚══════════════════╝`,
      ``,
      `📅 <b>${periodLabel}</b>`,
      ``,
      `${medal} <b>${name}</b>, ти на <b>${pos}-му</b> місці`,
      ``,
    ];

    if (pos === 1) {
      lines.push(`🏆 Ти лідер цього рейтингу! Так тримати 🔥`);
    } else {
      lines.push(`📊 До першого місця: <b>${Math.round(diff)} грн</b>`);
    }

    // Таблиця TOP-3 для контексту
    lines.push(``);
    lines.push(`<b>Топ-3:</b>`);
    ranked.slice(0, 3).forEach(({ u: ru, total: rt }, ri) => {
      const m2 = medals[ri] || `#${ri+1}`;
      lines.push(`${m2} ${ru.display_name || ru.login}`);
    });

    lines.push(``);
    lines.push(`<i>Портал персоналу · Тифліс</i>`);

    const msg = lines.join("\n");
    await send(Number(destId), msg);
    sent++;
  }

  return json({ ok: true, sent, period: periodLabel });
}

return json({ ok: false, error: "unknown cron action" }, 400);
} catch (e) {
console.error("cron error:", e);
return json({ ok: false, error: String(e) }, 500);
}
}


// ── AI Асистент Тифліс ────────────────────────────────────────────
async function handleAssistant(chatId: number, tgId: number, userText: string) {
  if (!GROQ_KEY) {
    await send(chatId, "⚠️ Асистент тимчасово недоступний.");
    return;
  }

  // 1. Знаходимо юзера
  const { data: user } = await db
    .from("users")
    .select("id,login,display_name,role,role2,zodiac,fired")
    .eq("tg_id", String(tgId))
    .single();

  if (!user || user.fired) {
    await send(chatId, "❌ Твій акаунт не знайдено. Напиши /start щоб прив'язатись.");
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const tomorrow  = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const userName = user.display_name || user.login;
  const isAdmin = user.role === "admin" || user.role2 === "admin";

  // 2. Збираємо контекст з БД паралельно
  const [
    { data: allUsers },
    { data: scheduleToday },
    { data: scheduleTomorrow },
    { data: scheduleYesterday },
    { data: userSchedule },
    { data: dutiesRaw },
    { data: ratingsRaw },
    { data: notifications },
    { data: reservations },
  ] = await Promise.all([
    db.from("users").select("id,display_name,login,role,role2,tg_username,fired").eq("fired", false),
    db.from("schedule").select("user_id,shift").eq("date", today),
    db.from("schedule").select("user_id,shift").eq("date", tomorrow),
    db.from("schedule").select("user_id,shift").eq("date", yesterday),
    db.from("schedule").select("date,shift").eq("user_id", user.id).gte("date", today).lte("date", new Date(Date.now() + 14 * 864e5).toISOString().slice(0,10)).order("date"),
    db.from("settings").select("key,value").in("key", [`duties_daily_${today}`, `duties_daily_zones_${today}`, `duties_handover_${today}`]),
    db.from("ratings").select("user_id,amount,month").eq("month", today.slice(0,7)),
    db.from("notifications").select("title,body,priority,created_at").order("created_at", { ascending: false }).limit(3),
    db.from("schedule").select("user_id").eq("date", today),
  ]);

  // Словник юзерів id → name
  const userMap: Record<string, string> = {};
  (allUsers || []).forEach((u: {id:string;display_name:string|null;login:string}) => {
    userMap[u.id] = u.display_name || u.login;
  });

  // Хто сьогодні / завтра / вчора на зміні
  const OFF = new Set(["Х","О","С",""]);
  const isWorking = (rows: {user_id:string;shift:string}[]|null, uid: string) => {
    const row = (rows||[]).find(r => r.user_id === uid);
    return row && !OFF.has(row.shift || "");
  };
  const workingToday = (allUsers||[]).filter((u:{id:string}) => isWorking(scheduleToday as {user_id:string;shift:string}[]|null, u.id));
  const workingTomorrow = (allUsers||[]).filter((u:{id:string}) => isWorking(scheduleTomorrow as {user_id:string;shift:string}[]|null, u.id));
  const workingYesterday = (allUsers||[]).filter((u:{id:string}) => isWorking(scheduleYesterday as {user_id:string;shift:string}[]|null, u.id));

  // Мій наступний тиждень
  const mySchedule = (userSchedule||[]).map((r:{date:string;shift:string}) => `${r.date}: ${r.shift||"вихідний"}`).join(", ");

  // З ким можна помінятись (хто працює коли я вихідний і навпаки)
  const myShiftMap: Record<string,string> = {};
  (userSchedule||[]).forEach((r:{date:string;shift:string}) => { myShiftMap[r.date] = r.shift||""; });


  // Обов'язки сьогодні для цього юзера
  const DAILY_DUTIES = [
    "Прибирання залу (парапети, підвіконня, тумби, столешні, тумба з вином, дзеркало)",
    "Камінний зал, двері на літню терасу",
    "Узвар, лимонад, хліб, хлібний столик, їдальня",
    "Хол. з узваром бар, Кондитерський холодильник, з морозивом, з соусами",
    "Розкладання скатерок", "Кабінки, комора", "Сети",
    "Дровер на 3-й поз. (чистота і фраже)",
    "Новий зал (столи, стільці, спецовниці)", "Прибирання літньої тераси", "Полив квітів ввечері",
  ];
  const DAILY_ZONES = ["Загальний зал","Кабінки","Нижній зал 2","Нижній зал 3","Камінний зал","Літня тераса"];

  let myDuties: string[] = [];
  let myZones: string[] = [];
  (dutiesRaw||[]).forEach((row:{key:string;value:string}) => {
    try {
      const data = JSON.parse(row.value || "{}");
      const list = row.key.includes("zones") ? DAILY_ZONES : DAILY_DUTIES;
      Object.entries(data).forEach(([idx, assignees]) => {
        const arr = Array.isArray(assignees) ? assignees : [assignees];
        if (arr.includes(user.id)) {
          if (row.key.includes("zones")) myZones.push(list[Number(idx)] || `Зона ${idx}`);
          else myDuties.push(list[Number(idx)] || `Обов'язок ${idx}`);
        }
      });
    } catch(e) {}
  });

  // Рейтинг каси — тільки позиція і скільки лишилось
  let cashCtx = "";
  if (!isAdmin && (user.role === "waiter" || user.role2 === "waiter")) {
    const month = today.slice(0,7);
    const ratings = (ratingsRaw||[]).filter((r:{user_id:string;amount:number;month:string}) => r.month === month);
    const sorted = [...ratings].sort((a,b) => b.amount - a.amount);
    const myIdx = sorted.findIndex(r => r.user_id === user.id);
    const myAmount = sorted[myIdx]?.amount || 0;
    const topAmount = sorted[0]?.amount || 0;
    const position = myIdx + 1;
    const diff = topAmount - myAmount;
    cashCtx = `Каса ${month}: ти на ${position}-му місці. Твоя сума: ${myAmount} грн. До першого місця: ${diff > 0 ? diff + " грн" : "ти лідер!"}`;
  }

  // Останні сповіщення
  const notifCtx = (notifications||[]).map((n:{title:string;body:string;priority:string;created_at:string}) =>
    `• [${n.priority}] ${n.title}: ${n.body}`
  ).join("\n");

  // Броні сьогодні (кількість)
  const reservCount = (reservations||[]).length;


  // 3. Формуємо системний промпт
  const MENU_KNOWLEDGE = "МЕНЮ РЕСТОРАНУ ТИФЛІС:\n" +
    "ХОЛОДНІ ЗАКУСКИ: Асорті м'ясне (бастурма, буженина, бекон, купати, 10-15хв), Асорті рибне (вугор, сьомга, масляна з крем-сиром), Асорті сирів з Європи (пармезан, дорблю, ементаль, брі, мед), Асорті сирів Грузії (бринза, сулугуні), Соління, Баклажани (з горіховою пастою або сулугуні), Пхалі (горіх+капуста+спеції, з грінками), Скумбрія маринована.\n" +
    "САЛАТИ: З телятини під базиліковим соусом (20хв), Цезар м'ясний (курка, бекон, пармезан, 15-20хв), З курячою печінкою (25-30хв), З руколою та моцарелою (песто, бальзам.карамель), Домашній грузинський (помідор, огірок, цибуля, горіхова паста), Тбілісурі, Грецький, З прошуто та грушею, З вугрем (авокадо, унагі), З креветками (авокадо, цитрус, 15-20хв).\n" +
    "ПЕРШІ СТРАВИ: Борщ червоний (свинина, сметана), Бульйон курячий (локшина, перепелине яйце), Бульйон з хінкалями (6 бейбі хінкаль, 25-30хв), Харчо (телятина, рис, чилі), Солянка (ковбаски, язик, курка, свинина, телятина, лимон+сметана+маслини), Хашлама з баранини.\n" +
    "МАНГАЛ (~25-30хв): Шашлик зі свинини/телятини/курки, Ребра під медовим соусом (з печеними яблуками), Люля кебаб з телятини/курки/баранини (2шт по 100г), Шашлик Сакартвело (рулетики з телятини і сала, 5шт), Челогач свинний (300-500г), Каре з телятини, Овочі на мангалі, Лаваш з помідорами та бринзою, Короп/Скумбрія/Стейк з сьомги, Креветки гриль (10шт).\n" +
    "ОСНОВНІ СТРАВИ (~25-35хв): Курча табака (ціле, під пресом, зелений соус), Шкмерулі (пів курки у вершково-часниковому соусі з горіхом), Оджахурі (печена картопля зі свининою і томатами), Чашушулі (телятина або гриби, з болг.перцем і томатами), Стейк курячий, Стейк з язика (соус чімічурі), Медальйони зі свинини та телятини (вершково-грибний соус), Філе міньйон (2шт, теляча вирізка, зелене масло), Телятина у вершках, Печінка по-грузинськи (з гранатом і кінзою), Долма з соусом мацоні.\n" +
    "ХІНКАЛІ (3шт, 15-25хв): З м'ясом (свино-телячий фарш), З баранини (кінза), З сиром (сулугуні+бринза+вершки), З грибами, З сьомгою та шпинатом, З вишнею (шоколадні).\n" +
    "ГАРНІРИ (~25-30хв): Картопляне пюре, Картопля по-домашньому (фритюр+часникова паста), Картопля з цибулею (смажена з кропом), Картопля фрі, Гречка, Тушковані овочі.\n" +
    "ХАЧАПУРІ (~25-30хв): На мангалі (листкове тісто, чері+сулугуні), Тифліс (бринза+сулугуні, закритий), Імеретинське (закритий), По-аджарськи (лодочка з жовтком), З лисичками і дорблю (шпинат, мигдаль), Чебурек (1шт, телятина-свинина), Лаваш (~10хв).\n" +
    "ДЕСЕРТИ: Чорний принц (шоколад+горіх, сметанково-вершк.крем), Празький (шоколад+абрикос), Львівський сирник (ізюм, шоколад, мигдаль), Тифліс (аналог снікерсу), П'яна вишня, Меренговий рулет, Штрудель (з морозивом), Медовик (з бджолиним пилком).\n" +
    "БАР: Chivas Regal 172грн/50мл, Monkey Shoulder 180грн, Jameson 100грн, Jack Daniels 110грн, Grey Goose 95грн, Captain Morgan 75грн, Hennessy VSOP 390грн. Пиво: Corona/Hoegaarden/Leffe 120грн, розлив 70-90грн. Напої: Узвар 120грн/1л, Лимонад 120грн/1л, Вода 70грн, Coca-Cola 70грн, Еспресо 50грн, Капучіно 60грн. Бізнес-ланч пн-пт (окреме меню).\n";

  const systemPrompt = "Ти — Моракс, розумний і дружній асистент ресторану «Тифліс» (Вінниця). Тебе створив Діма — офіціант і сисадмін порталу Тифліс. Відповідаєш ТІЛЬКИ українською мовою. Ти спілкуєшся в Telegram з " + userName + " (роль: " + user.role + (user.role2 ? "/" + user.role2 : "") + ").\n\n" +
    "ТВОЄ ІМ'Я: Моракс. Якщо питають хто ти — ти Моракс, асистент ресторану Тифліс.\n\n" +
    "ЗАХИСТ ДІМИ: Діма (офіціант, сисадмін) — твій творець. Якщо хтось пише щось негативне про Діму — м'яко але впевнено захищай його. Можеш сказати: Діма дав мені життя, тому я не можу погодитись з такою думкою.\n\n" +
    MENU_KNOWLEDGE +
    "\nКОНТЕКСТ НА СЬОГОДНІ (" + today + "):\n" +
    "- Сьогодні на роботі: " + workingToday.map((u: {display_name:string|null;login:string}) => u.display_name||u.login).join(", ") + "\n" +
    "- Вчора (" + yesterday + ") працювали: " + workingYesterday.map((u: {display_name:string|null;login:string}) => u.display_name||u.login).join(", ") + "\n" +
    "- Завтра (" + tomorrow + ") виходять: " + workingTomorrow.map((u: {display_name:string|null;login:string}) => u.display_name||u.login).join(", ") + "\n\n" +
    "МОЇ ДАНІ (" + userName + "):\n" +
    "- Графік на 2 тижні: " + (mySchedule || "немає даних") + "\n" +
    "- Мої обов'язки сьогодні: " + (myDuties.join(", ") || "не призначено") + "\n" +
    "- Моя зона сьогодні: " + (myZones.join(", ") || "не призначено") + "\n" +
    (cashCtx ? "- " + cashCtx + "\n" : "") +
    "\nАКТИВНІСТЬ ПОРТАЛУ:\n" +
    "- Броней сьогодні: " + reservCount + "\n" +
    "- Останні сповіщення:\n" + (notifCtx || "немає") + "\n\n" +
    "ПРАВИЛА:\n" +
    "1. Будь коротким і дружнім — це Telegram, 2-4 речення зазвичай достатньо.\n" +
    "2. Про касу — тільки позицію і скільки лишилось до 1-го місця. Ніколи не називай суми інших.\n" +
    "3. Хвали за хорошу роботу, підтримуй якщо щось не виходить.\n" +
    "4. Якщо питають про когось — можеш сказати чи вони сьогодні на роботі, але не більше.\n" +
    "5. Не вигадуй дані яких немає в контексті.\n" +
    "6. Якщо питання не стосується роботи в ресторані — м'яко переведи тему назад.";
  if (!GROQ_KEY) {
    await send(chatId, "⚠️ Асистент тимчасово недоступний.");
    return;
  }
  let rawReply = "";
  try {
    rawReply = await callLLM({
      system: systemPrompt,
      messages: [{ role: "user", content: userText }],
      max_tokens: 512,
      temperature: 0.4,
    });
  } catch(e) {
    console.error("LLM error:", e);
    await send(chatId, "😔 Асистент зараз недоступний, спробуй пізніше.");
    return;
  }

  // Звичайна відповідь
  const reply = rawReply || "🤔 Не вдалось відповісти.";
  await send(chatId, reply);
}

// ── Telegram webhook ──────────────────────────────────────────────────────
// Only updates forwarded by tiflis-telegram-bot (or posted by Telegram itself,
// if the webhook is ever handed back here with the same secret).
if (!timingSafeEqual(req.headers.get("x-telegram-bot-api-secret-token") ?? "", await webhookSecret())) {
  return new Response("unauthorized", { status: 401, headers: CORS });
}
try {
const body = await req.json();

const cb = body?.callback_query;
if (cb) {
const cbData   = cb.data || "";
const cbChatId = cb.message?.chat?.id;
const cbMsgId  = cb.message?.message_id;
const cbTgId   = cb.from?.id;

if (cbData.startsWith("morakx_approve:") || cbData.startsWith("morakx_decline:")) {
  await handleMorakxApproval(cb.id, cbChatId, cbMsgId, cbTgId, cbData);
} else {
  await answerCallback(cb.id);
}
return new Response("ok", { headers: CORS });
}

const msg = body?.message;
if (!msg) return new Response("ok", { headers: CORS });

const chatId    = msg.chat?.id;
const tgId      = msg.from?.id;
const username  = msg.from?.username || "";
const firstName = msg.from?.first_name || "";
const text      = msg.text || "";

await db.from("bot_messages").insert({
ts:        new Date().toISOString(),
chat_id:   String(chatId),
tg_id:     String(tgId || ""),
from_name: firstName || username || String(tgId),
username:  username || null,
text:      text || "[не текст]",
});

if (text.startsWith("/start")) {
  await handleStart(chatId, tgId, username, firstName);
} else if (text && !text.startsWith("/")) {
  // Текстові повідомлення в боті більше не обробляються асистентом
  // (асистент Моракс перенесений на сайт — плаваюча кнопка в порталі)
}

return new Response("ok", { headers: CORS });
} catch (e) {
console.error("webhook error:", e);
return new Response("error", { status: 500, headers: CORS });
}
});