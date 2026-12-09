import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

/* «Розваги»: games for the team. The first one is Таємний Санта
   (owner, December 2026): people sign up, an admin closes sign-up, and each
   player spins a wheel that reveals whom they give a present to. The pairs are
   fixed in the database when sign-up closes (see fun_santa_close), so this
   function never shows anyone a pair but their own. */

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ALLOWED_ORIGINS = new Set(
  (Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
);

const ACTIONS = new Set([
  "fun_bootstrap",
  "fun_santa_answer",
  "fun_santa_spin",
  "fun_santa_start",
  "fun_santa_close",
  "fun_santa_cancel",
  "fun_santa_archive",
]);
const ADMIN_ROLES = new Set(["admin", "sysadmin"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ROUND_COLUMNS = "id,title,note,status,created_at,closed_at,finished_at";

const ROLE_LABELS: Record<string, string> = {
  sysadmin: "Системний адміністратор",
  admin: "Адміністратор",
  chef: "Шеф-кухар",
  cook: "Кухар",
  waiter: "Офіціант",
  bar: "Бармен",
  hostess: "Хостес",
  runner: "Ранер",
  trainee: "Стажер",
};

type StaffProfile = { legacy_user_id: string | null; role: string; role2: string | null; active: boolean };
type Round = { id: string; title: string; note: string; status: string; created_at: string; closed_at: string | null; finished_at: string | null };
type Player = { user_id: string; joined: boolean; wish: string; receiver_id: string | null; revealed_at: string | null };
type UserRow = { id: string; display_name: string | null; login: string | null; role: string | null; role2: string | null; avatar: string | null };
type Person = { id: string; name: string; position: string; avatar: string | null };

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

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.replace(/\r\n/g, "\n").trim().slice(0, maxLength) : "";
}

function person(user: UserRow): Person {
  const position = roles(user).map((role) => ROLE_LABELS[role]).filter(Boolean).join(" · ");
  return {
    id: user.id,
    name: user.display_name || user.login || user.id,
    position: position || "Команда Тифлісу",
    avatar: user.avatar || null,
  };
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

type Db = ReturnType<typeof createServiceClient>;

async function liveRound(db: Db): Promise<Round | null> {
  const { data, error } = await db.from("fun_santa_rounds").select(ROUND_COLUMNS).neq("status", "archived").maybeSingle();
  if (error) throw error;
  return (data as Round | null) ?? null;
}

/**
 * Everything one person may see of the current round: who plays, who has not
 * answered yet, the wheel (people nobody has drawn yet), and their own pair
 * once they have spun. Other people's pairs never leave the database.
 */
async function santaView(db: Db, me: string, isAdmin: boolean) {
  const round = await liveRound(db);
  if (!round) return { round: null, canManage: isAdmin };

  const [playersResult, usersResult] = await Promise.all([
    db.from("fun_santa_players").select("user_id,joined,wish,receiver_id,revealed_at").eq("round_id", round.id),
    db.from("users").select("id,display_name,login,role,role2,avatar,fired"),
  ]);
  if (playersResult.error) throw playersResult.error;
  if (usersResult.error) throw usersResult.error;

  const players = (playersResult.data ?? []) as Player[];
  const allUsers = (usersResult.data ?? []) as Array<UserRow & { fired: boolean | null }>;
  const byId = new Map(allUsers.map((user) => [user.id, user]));
  const known = (id: string) => byId.has(id);
  const toPerson = (id: string) => person(byId.get(id) as UserRow);

  const joined = players.filter((player) => player.joined && known(player.user_id));
  const declined = players.filter((player) => !player.joined && known(player.user_id));
  const answered = new Set(players.map((player) => player.user_id));
  const waiting = allUsers
    .filter((user) => !user.fired && user.id !== "sysadmin" && !answered.has(user.id))
    .map(person);

  const mine = players.find((player) => player.user_id === me) ?? null;
  // Whoever has been drawn already (their giver has spun) is out of the wheel.
  const drawn = new Set(joined.filter((player) => player.revealed_at && player.receiver_id).map((player) => player.receiver_id as string));
  const wheel = round.status === "open"
    ? []
    : joined.filter((player) => !drawn.has(player.user_id) && player.user_id !== me).map((player) => toPerson(player.user_id));

  const receiver = mine?.joined && mine.revealed_at && mine.receiver_id && known(mine.receiver_id)
    ? { ...toPerson(mine.receiver_id), wish: players.find((player) => player.user_id === mine.receiver_id)?.wish ?? "" }
    : null;

  const sortByName = (left: Person, right: Person) => left.name.localeCompare(right.name, "uk");
  return {
    round,
    me: mine ? { joined: mine.joined, wish: mine.wish, spun: Boolean(mine.revealed_at) } : null,
    // No per-player «has spun» mark: next to the shrinking wheel it would show
    // who drew whom. Only the total is shared.
    players: joined.map((player) => toPerson(player.user_id)).sort(sortByName),
    declined: declined.map((player) => toPerson(player.user_id)).sort(sortByName),
    waiting: round.status === "open" ? waiting.sort(sortByName) : [],
    wheel: wheel.sort(sortByName),
    spunCount: joined.filter((player) => player.revealed_at).length,
    receiver,
    canManage: isAdmin,
  };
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
  const me = profile.legacy_user_id;
  const isAdmin = roles(profile).some((role) => ADMIN_ROLES.has(role));

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(req, { ok: false, error: "Некоректний запит" }, 400);
  }
  const action = typeof body.action === "string" ? body.action : "";
  if (!ACTIONS.has(action)) return json(req, { ok: false, error: "Невідома дія" }, 400);

  const db = createServiceClient();
  const roundId = cleanText(body.round_id, 40);
  const reply = async () => json(req, { ok: true, santa: await santaView(db, me, isAdmin) });

  try {
    if (action === "fun_bootstrap") return await reply();

    if (action === "fun_santa_answer") {
      if (!UUID.test(roundId) || typeof body.joined !== "boolean") return json(req, { ok: false, error: "Некоректна відповідь" }, 400);
      const { data, error } = await db.rpc("fun_santa_answer", {
        p_round: roundId,
        p_user: me,
        p_joined: body.joined,
        p_wish: cleanText(body.wish, 300),
      });
      if (error) throw error;
      if (data === "closed") return json(req, { ok: false, error: "Набір уже завершено" }, 409);
      if (data !== "ok") return json(req, { ok: false, error: "Гру не знайдено" }, 404);
      return await reply();
    }

    if (action === "fun_santa_spin") {
      if (!UUID.test(roundId)) return json(req, { ok: false, error: "Некоректна гра" }, 400);
      const { data, error } = await db.rpc("fun_santa_reveal", { p_round: roundId, p_user: me });
      if (error) throw error;
      if (!data) return json(req, { ok: false, error: "Ти не береш участі в цій грі або її ще не почали" }, 409);
      return await reply();
    }

    if (!isAdmin) return json(req, { ok: false, error: "Керує грою лише адміністратор" }, 403);

    if (action === "fun_santa_start") {
      const title = cleanText(body.title, 80) || "Таємний Санта";
      const note = cleanText(body.note, 500);
      const current = await liveRound(db);
      if (current && current.status !== "finished") return json(req, { ok: false, error: "Гра вже йде" }, 409);
      if (current) {
        const { error } = await db.from("fun_santa_rounds").update({ status: "archived" }).eq("id", current.id);
        if (error) throw error;
      }
      const { error } = await db.from("fun_santa_rounds").insert({ title, note, created_by: me });
      if (error) {
        if (error.code === "23505") return json(req, { ok: false, error: "Гра вже йде" }, 409);
        throw error;
      }
      return await reply();
    }

    if (!UUID.test(roundId)) return json(req, { ok: false, error: "Некоректна гра" }, 400);

    if (action === "fun_santa_close") {
      const { data, error } = await db.rpc("fun_santa_close", { p_round: roundId });
      if (error) throw error;
      if (data === "too_few") return json(req, { ok: false, error: "Потрібно щонайменше троє учасників" }, 409);
      if (data === "closed") return json(req, { ok: false, error: "Набір уже завершено" }, 409);
      if (data !== "ok") return json(req, { ok: false, error: "Гру не знайдено" }, 404);
      return await reply();
    }

    // fun_santa_cancel (drop the round, pairs and all) or fun_santa_archive (put a finished round away).
    const { error } = action === "fun_santa_cancel"
      ? await db.from("fun_santa_rounds").delete().eq("id", roundId).neq("status", "archived")
      : await db.from("fun_santa_rounds").update({ status: "archived" }).eq("id", roundId).eq("status", "finished");
    if (error) throw error;
    return await reply();
  } catch (error) {
    console.error("tiflis-fun-api failed", error);
    return json(req, { ok: false, error: "Не вдалося виконати дію, спробуй ще раз" }, 502);
  }
});
