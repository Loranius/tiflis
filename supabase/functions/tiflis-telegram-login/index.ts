import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { type TelegramIdentity, verifyInitData } from "./logic.ts";

/*
 * Sign-in for people who open the portal from the Telegram bot: Telegram's
 * signed launch data → a normal Supabase session of the portal account this
 * Telegram is linked to (users.tg_id).
 *
 * Public (verify_jwt = false): the caller has no session yet. The proof is the
 * signature made with the bot token (logic.ts).
 *
 * It never links accounts. «Sign in with a password and this Telegram gets
 * linked» would let a stranger send a new colleague a portal address with the
 * stranger's own launch data and receive that colleague's account.
 */

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const BOT_TOKEN = Deno.env.get("BOT_TOKEN") ?? "";
const RATE_LIMIT = 20;
const RATE_WINDOW_SECONDS = 15 * 60;
const ACTIVE = "fired.is.null,fired.eq.false";
const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false } };

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, NO_SESSION);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Cache-Control": "no-store",
};

interface PortalUser {
  id: string;
  login: string;
  display_name: string | null;
  role: string | null;
  role2: string | null;
  avatar: string | null;
  fired: boolean | null;
  can_notify: boolean | null;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function refuse(code: string, error: string, status: number): Response {
  return json({ ok: false, code, error }, status);
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Per Telegram account, not per IP: the whole team shares the restaurant's Wi-Fi. */
async function withinRate(telegramId: number): Promise<boolean> {
  const { data, error } = await admin.rpc("tiflis_consume_rate", {
    p_key: await sha256(`telegram-login|${telegramId}`),
    p_limit: RATE_LIMIT,
    p_window_seconds: RATE_WINDOW_SECONDS,
  });
  if (error) throw error;
  return data === true;
}

async function linkedUsers(telegramId: number): Promise<PortalUser[]> {
  const { data, error } = await admin
    .from("users")
    .select("id,login,display_name,role,role2,avatar,fired,can_notify")
    .eq("tg_id", telegramId)
    .or(ACTIVE)
    .limit(2);
  if (error) throw error;
  return (data ?? []) as PortalUser[];
}

/**
 * The auth account behind a portal user. Someone who has not used this portal
 * yet has none; it is created without a password, and credential_source stays
 * 'legacy', so their old password still works in tiflis-auth-migrate.
 */
async function authAccount(user: PortalUser): Promise<{ id: string; email: string } | null> {
  const { data: profile, error } = await admin
    .from("staff_profiles")
    .select("user_id,active")
    .eq("legacy_user_id", user.id)
    .maybeSingle();
  if (error) throw error;
  if (profile) {
    if (profile.active !== true) return null;
    const { data, error: userError } = await admin.auth.admin.getUserById(String(profile.user_id));
    if (userError) throw userError;
    if (!data.user?.email) throw new Error("Auth user has no email");
    return { id: data.user.id, email: data.user.email };
  }

  // Same address as in tiflis-auth-migrate: one portal user, one auth account.
  const email = `legacy-${(await sha256(`tiflis:${user.id}`)).slice(0, 24)}@auth.tiflis.internal`;
  const { data, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { legacy_user_id: user.id, source: "tiflis-telegram-login" },
  });
  if (createError || !data.user) throw createError ?? new Error("Auth user creation failed");
  const { error: profileError } = await admin.from("staff_profiles").insert({
    user_id: data.user.id,
    legacy_user_id: user.id,
    display_name: user.display_name || user.login || "Працівник",
    role: user.id === "sysadmin" ? "sysadmin" : user.role || "staff",
    role2: user.role2 || null,
    active: true,
    can_notify: user.can_notify === true,
  });
  if (profileError) {
    await admin.auth.admin.deleteUser(data.user.id);
    throw profileError;
  }
  return { id: data.user.id, email };
}

/** A one-time token made and spent here; no e-mail is sent and nothing leaves the server. */
async function createSession(account: { id: string; email: string }) {
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: account.email });
  if (error || !link.properties?.hashed_token) throw error ?? new Error("No sign-in token");
  if (link.user?.id !== account.id) throw new Error("Sign-in token belongs to another account");
  // A fresh client: verifyOtp keeps the session in the client it is called on.
  const { data, error: verifyError } = await createClient(SUPABASE_URL, ANON_KEY, NO_SESSION)
    .auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "email" });
  if (verifyError || !data.session) throw verifyError ?? new Error("Session creation failed");
  return data.session;
}

async function login(identity: TelegramIdentity): Promise<Response> {
  const users = await linkedUsers(identity.id);
  if (users.length === 0) return refuse("not_linked", "Цей Telegram ще не привʼязаний до порталу. Увійди паролем.", 403);
  // Two accounts on one Telegram: never guess whose cash and schedule to open.
  if (users.length > 1) return refuse("ambiguous", "Цей Telegram привʼязаний до двох акаунтів. Увійди паролем і скажи адміністратору.", 409);

  const user = users[0]!;
  for (let attempt = 0; ; attempt += 1) {
    try {
      const account = await authAccount(user);
      if (!account) return refuse("blocked", "Доступ до порталу закрито. Звернися до адміністратора.", 403);
      const session = await createSession(account);
      return json({
        ok: true,
        session: {
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          expires_at: session.expires_at,
          expires_in: session.expires_in,
          token_type: session.token_type,
        },
        user: user.id === "sysadmin" ? { ...user, role: "sysadmin" } : user,
      });
    } catch (error) {
      // Two launches at once replace each other's one-time token; the second try is clean.
      if (attempt >= 1) throw error;
    }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return refuse("method", "Method not allowed", 405);
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !ANON_KEY || !BOT_TOKEN) {
    return refuse("config", "Server configuration error", 503);
  }

  const body = await req.json().catch(() => null) as { init_data?: unknown } | null;
  const verified = await verifyInitData(body?.init_data, BOT_TOKEN);
  if (!verified.ok) {
    return verified.reason === "expired"
      ? refuse("expired", "Вхід із Telegram застарів. Закрий портал і відкрий його з бота ще раз.", 401)
      : refuse("invalid", "Telegram не підтвердив вхід. Відкрий портал із бота ще раз.", 401);
  }

  try {
    if (!await withinRate(verified.user.id)) {
      return refuse("rate_limited", "Забагато спроб. Зачекай 15 хвилин або увійди паролем.", 429);
    }
    return await login(verified.user);
  } catch (error) {
    console.error("tiflis-telegram-login failed", error);
    return refuse("server", "Не вдалося увійти через Telegram. Спробуй ще раз.", 500);
  }
});
