import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

/* «Банкети»: an admin builds a banquet menu with the guests at the table
   (owner, December 2026). Dish names, prices and weights are copied from
   menu_items when the order is saved, so a later price change does not
   rewrite a menu the guests already agreed to. */

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ALLOWED_ORIGINS = new Set(
  (Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
);

function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get("origin") ?? "";
  if (!origin || (ALLOWED_ORIGINS.size > 0 && !ALLOWED_ORIGINS.has(origin))) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(req: Request, data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...corsHeaders(req),
    },
  });
}

function normalizeRole(value: string | null | undefined): string {
  if (value === "barman" || value === "bartender") return "bar";
  return value || "";
}

function roles(profile: { role: string | null; role2: string | null }): string[] {
  return [normalizeRole(profile.role), normalizeRole(profile.role2)].filter(
    (role, index, all) => Boolean(role) && all.indexOf(role) === index,
  );
}

function createServiceClient() {
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/* Session check without a round-trip to Auth (same as tiflis-training-api). */
function createTokenVerifier() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
let tokenVerifier: ReturnType<typeof createTokenVerifier> | null = null;

async function verifiedUserId(authorization: string): Promise<string> {
  tokenVerifier ??= createTokenVerifier();
  const { data, error } = await tokenVerifier.auth.getClaims(authorization.slice(7).trim());
  const claims = data?.claims;
  if (error || !claims || claims.role !== "authenticated" || typeof claims.sub !== "string") return "";
  return claims.sub;
}


type StaffProfile = { legacy_user_id: string | null; role: string | null; role2: string | null; active: boolean | null };
type Db = ReturnType<typeof createServiceClient>;

const ACTIONS = new Set(["banquet_list", "banquet_save", "banquet_delete"]);
const ADMIN_ROLES = new Set(["admin", "sysadmin"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_LINES = 200;
const COLUMNS = "id, client_name, phone, event_name, event_date, event_time, guests, note, lines, total, created_by, updated_by, created_at, updated_at";

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function cleanNote(value: unknown): string {
  return typeof value === "string" ? value.replace(/\r\n/g, "\n").trim().slice(0, 2000) : "";
}

function validDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function kyivToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv" }).format(new Date());
}

function shiftDate(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function view(row: Record<string, unknown>) {
  return { ...row, event_time: String(row.event_time ?? "").slice(0, 5), total: Number(row.total ?? 0) };
}

async function listBanquets(db: Db) {
  // Everything from a month ago onward: upcoming events first, then recent ones.
  const { data, error } = await db
    .from("banquet_menus")
    .select(COLUMNS)
    .gte("event_date", shiftDate(kyivToday(), -31))
    .order("event_date", { ascending: true })
    .order("event_time", { ascending: true })
    .limit(300);
  if (error) throw error;
  return (data ?? []).map(view);
}

type LineInput = { item_id: number; qty: number };

function parseLines(value: unknown): LineInput[] | null {
  if (!Array.isArray(value) || value.length > MAX_LINES) return null;
  const merged = new Map<number, number>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") return null;
    const id = Number((raw as Record<string, unknown>).item_id);
    const qty = Number((raw as Record<string, unknown>).qty);
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(qty) || qty < 1 || qty > 999) return null;
    merged.set(id, Math.min(999, (merged.get(id) ?? 0) + qty));
  }
  return [...merged].map(([item_id, qty]) => ({ item_id, qty }));
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { ok: false, error: "Метод не підтримується" }, 405);
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
    return json(req, { ok: false, error: "Сервер налаштовано неправильно" }, 503);
  }

  const authorization = req.headers.get("authorization") ?? "";
  if (!authorization.toLowerCase().startsWith("bearer ")) {
    return json(req, { ok: false, error: "Потрібно увійти" }, 401);
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const authUserId = await verifiedUserId(authorization);
  if (!authUserId) return json(req, { ok: false, error: "Сесія закінчилась, увійди ще раз" }, 401);

  const { data: rawProfile, error: profileError } = await userClient.rpc("tiflis_session_profile").single();
  const profile = rawProfile as StaffProfile | null;
  if (profileError || !profile || !profile.active || !profile.legacy_user_id) {
    return json(req, { ok: false, error: "Потрібен активний профіль працівника" }, 403);
  }
  if (!roles(profile).some((role) => ADMIN_ROLES.has(role))) {
    return json(req, { ok: false, error: "Банкети доступні адміністраторам" }, 403);
  }
  const me = profile.legacy_user_id;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(req, { ok: false, error: "Некоректний запит" }, 400);
  }
  const action = typeof body.action === "string" ? body.action : "";
  if (!ACTIONS.has(action)) return json(req, { ok: false, error: "Невідома дія" }, 400);

  const db = createServiceClient();

  try {
    if (action === "banquet_list") return json(req, { ok: true, banquets: await listBanquets(db) });

    if (action === "banquet_delete") {
      const id = cleanText(body.id, 40);
      if (!UUID.test(id)) return json(req, { ok: false, error: "Некоректне замовлення" }, 400);
      const { error } = await db.from("banquet_menus").delete().eq("id", id);
      if (error) throw error;
      return json(req, { ok: true, banquets: await listBanquets(db) });
    }

    // banquet_save
    const id = cleanText(body.id, 40);
    if (id && !UUID.test(id)) return json(req, { ok: false, error: "Некоректне замовлення" }, 400);
    const clientName = cleanText(body.client_name, 120);
    const eventDate = cleanText(body.event_date, 10);
    const eventTime = cleanText(body.event_time, 5);
    const guestsRaw = body.guests;
    const guests = guestsRaw === null || guestsRaw === undefined || guestsRaw === "" ? null : Number(guestsRaw);
    if (!clientName) return json(req, { ok: false, error: "Вкажи ім'я замовника" }, 400);
    if (!validDate(eventDate)) return json(req, { ok: false, error: "Вкажи дату" }, 400);
    if (!TIME.test(eventTime)) return json(req, { ok: false, error: "Вкажи час" }, 400);
    if (guests !== null && (!Number.isInteger(guests) || guests < 1 || guests > 1000)) {
      return json(req, { ok: false, error: "Кількість гостей — від 1 до 1000" }, 400);
    }
    const input = parseLines(body.lines);
    if (!input) return json(req, { ok: false, error: "Некоректний список страв" }, 400);
    if (input.length === 0) return json(req, { ok: false, error: "Додай хоча б одну страву" }, 400);

    // Keep the snapshot of dishes already saved on this order, so a dish that
    // was later removed from the menu does not drop out of an agreed banquet.
    const previous = new Map<number, Record<string, unknown>>();
    if (id) {
      const { data: existing, error } = await db.from("banquet_menus").select("lines").eq("id", id).maybeSingle();
      if (error) throw error;
      if (!existing) return json(req, { ok: false, error: "Замовлення не знайдено" }, 404);
      for (const line of (existing.lines as Record<string, unknown>[]) ?? []) previous.set(Number(line.item_id), line);
    }

    const { data: items, error: itemsError } = await db
      .from("menu_items")
      .select("id, name, section, category, price, weight")
      .in("id", input.map((line) => line.item_id));
    if (itemsError) throw itemsError;
    const byId = new Map((items ?? []).map((item) => [Number(item.id), item]));

    const lines = [];
    for (const { item_id, qty } of input) {
      const item = byId.get(item_id);
      const old = previous.get(item_id);
      if (item) {
        lines.push({
          item_id,
          name: String(item.name ?? ""),
          section: String(item.section ?? ""),
          category: String(item.category ?? ""),
          price: Number(item.price ?? 0),
          weight: String(item.weight ?? ""),
          qty,
        });
      } else if (old) {
        lines.push({ ...old, qty });
      } else {
        return json(req, { ok: false, error: "Однієї зі страв уже немає в меню" }, 409);
      }
    }
    const total = Math.round(lines.reduce((sum, line) => sum + Number(line.price) * line.qty, 0) * 100) / 100;

    const row = {
      client_name: clientName,
      phone: cleanText(body.phone, 40),
      event_name: cleanText(body.event_name, 120),
      event_date: eventDate,
      event_time: eventTime,
      guests,
      note: cleanNote(body.note),
      lines,
      total,
      updated_by: me,
      updated_at: new Date().toISOString(),
    };
    const saved = id
      ? await db.from("banquet_menus").update(row).eq("id", id).select(COLUMNS).single()
      : await db.from("banquet_menus").insert({ ...row, created_by: me }).select(COLUMNS).single();
    if (saved.error) throw saved.error;
    return json(req, { ok: true, banquet: view(saved.data), banquets: await listBanquets(db) });
  } catch (error) {
    console.error("tiflis-banquet-api", action, error);
    return json(req, { ok: false, error: "Не вдалося виконати дію" }, 500);
  }
});
