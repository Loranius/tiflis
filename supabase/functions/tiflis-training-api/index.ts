import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

/* «Навчання»: the establishment's rules (admins write them in the portal),
   each person's course progress, and the admin's view of the whole team.
   The general service and table-setting lessons ship with the app; this
   function only stores that a lesson was passed. */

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
  "training_bootstrap",
  "training_pass",
  "training_rule_save",
  "training_rule_delete",
  "training_rules_reorder",
  "training_team",
]);
/** Same people who open the Menu: the course is for everyone who serves guests or cooks. */
const LEARNER_ROLES = new Set(["sysadmin", "admin", "chef", "cook", "waiter", "bar", "hostess", "trainee"]);
const ADMIN_ROLES = new Set(["admin", "sysadmin"]);
/** Menu sections that have a learning plan (see LEARNABLE in the app). */
const LEARNABLE_SECTIONS = ["main", "season"];

const LESSON_ID = /^(?:[a-z0-9-]{1,40}|rule:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RULE_COLUMNS = "id,title,body,quiz,sort_order,updated_at";
const MAX_QUESTIONS = 10;

type StaffProfile = {
  legacy_user_id: string | null;
  role: string;
  role2: string | null;
  active: boolean;
};

type QuizQuestion = { q: string; options: string[]; answer: number };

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
  return value || "staff";
}

function roles(profile: Pick<StaffProfile, "role" | "role2">): string[] {
  return [normalizeRole(profile.role), normalizeRole(profile.role2)].filter(
    (role, index, all) => Boolean(role) && all.indexOf(role) === index,
  );
}

function hasAnyRole(profile: StaffProfile, allowed: Set<string>): boolean {
  return profile.active && roles(profile).some((role) => allowed.has(role));
}

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function parseCount(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 100 ? parsed : null;
}

/** A rule's check: up to 10 questions, 2–5 answers each, one of them right. Bad input → null. */
function parseQuiz(value: unknown): QuizQuestion[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_QUESTIONS) return null;
  const quiz: QuizQuestion[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") return null;
    const entry = raw as Record<string, unknown>;
    const q = cleanText(entry.q, 300);
    const options = Array.isArray(entry.options)
      ? entry.options.map((option) => cleanText(option, 200)).filter(Boolean)
      : [];
    const answer = Number(entry.answer);
    if (!q || options.length < 2 || options.length > 5) return null;
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return null;
    quiz.push({ q, options, answer });
  }
  return quiz;
}

function createServiceClient() {
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/* Session check without a round-trip to Auth (same as tiflis-menu-api): the
   token is verified locally, then the database confirms the session is still
   open while it reads the staff profile. */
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

  const { data: rawProfile, error: profileError } = await userClient
    .rpc("tiflis_session_profile")
    .single();
  const profile = rawProfile as StaffProfile | null;
  if (profileError || !profile || !profile.active || !profile.legacy_user_id) {
    return json(req, { ok: false, error: "Потрібен активний профіль працівника" }, 403);
  }
  if (!hasAnyRole(profile, LEARNER_ROLES)) {
    return json(req, { ok: false, error: "Недостатньо прав" }, 403);
  }
  const isAdmin = hasAnyRole(profile, ADMIN_ROLES);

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
    if (action === "training_bootstrap") {
      const [rulesResult, progressResult] = await Promise.all([
        db.from("training_rules").select(RULE_COLUMNS)
          .order("sort_order", { ascending: true })
          .order("updated_at", { ascending: true }),
        db.from("training_progress").select("lesson_id,score,total,passed_at")
          .eq("legacy_user_id", profile.legacy_user_id),
      ]);
      if (rulesResult.error) throw rulesResult.error;
      if (progressResult.error) throw progressResult.error;
      return json(req, {
        ok: true,
        permissions: { canEditRules: isAdmin, canSeeTeam: isAdmin },
        rules: rulesResult.data ?? [],
        progress: progressResult.data ?? [],
      });
    }

    if (action === "training_pass") {
      // A lesson counts once every answer of its check is right (a rule without
      // questions: once it has been read). Passing again just refreshes the date.
      const lessonId = cleanText(body.lesson_id, 80);
      const score = parseCount(body.score);
      const total = parseCount(body.total);
      if (!LESSON_ID.test(lessonId) || score === null || total === null || score !== total) {
        return json(req, { ok: false, error: "Некоректний результат" }, 400);
      }
      if (lessonId.startsWith("rule:")) {
        const { data: rule } = await db.from("training_rules").select("id").eq("id", lessonId.slice(5)).maybeSingle();
        if (!rule) return json(req, { ok: false, error: "Правило не знайдено" }, 404);
      }
      const row = { legacy_user_id: profile.legacy_user_id, lesson_id: lessonId, score, total, passed_at: new Date().toISOString() };
      const { error } = await db.from("training_progress").upsert(row);
      if (error) throw error;
      return json(req, { ok: true, progress: { lesson_id: lessonId, score, total, passed_at: row.passed_at } });
    }

    if (!isAdmin) return json(req, { ok: false, error: "Недостатньо прав" }, 403);

    if (action === "training_rule_save") {
      const id = cleanText(body.id, 40);
      const title = cleanText(body.title, 120);
      const text = typeof body.body === "string" ? body.body.replace(/\r\n/g, "\n").trim().slice(0, 8000) : "";
      const quiz = parseQuiz(body.quiz);
      if ((id && !UUID.test(id)) || !title) return json(req, { ok: false, error: "Вкажи назву правила" }, 400);
      if (!quiz) return json(req, { ok: false, error: "Перевір питання: 2–5 відповідей і одна правильна" }, 400);

      const payload = { title, body: text, quiz, updated_at: new Date().toISOString(), updated_by: profile.legacy_user_id };
      if (id) {
        const { data, error } = await db.from("training_rules").update(payload).eq("id", id).select(RULE_COLUMNS).maybeSingle();
        if (error) throw error;
        if (!data) return json(req, { ok: false, error: "Правило не знайдено" }, 404);
        return json(req, { ok: true, rule: data });
      }
      const { data: last } = await db.from("training_rules").select("sort_order")
        .order("sort_order", { ascending: false }).limit(1).maybeSingle();
      const { data, error } = await db.from("training_rules")
        .insert({ ...payload, sort_order: Number(last?.sort_order ?? 0) + 1 })
        .select(RULE_COLUMNS).single();
      if (error) throw error;
      return json(req, { ok: true, rule: data });
    }

    if (action === "training_rule_delete") {
      const id = cleanText(body.id, 40);
      if (!UUID.test(id)) return json(req, { ok: false, error: "Некоректне правило" }, 400);
      const { error } = await db.from("training_rules").delete().eq("id", id);
      if (error) throw error;
      // Pass marks of a removed rule mean nothing any more.
      const { error: progressError } = await db.from("training_progress").delete().eq("lesson_id", `rule:${id}`);
      if (progressError) throw progressError;
      return json(req, { ok: true });
    }

    if (action === "training_rules_reorder") {
      const ids = Array.isArray(body.ids) ? body.ids.map((value) => cleanText(value, 40)) : [];
      if (!ids.length || ids.length > 200 || ids.some((value) => !UUID.test(value)) || new Set(ids).size !== ids.length) {
        return json(req, { ok: false, error: "Некоректний порядок" }, 400);
      }
      const results = await Promise.all(
        ids.map((value, index) => db.from("training_rules").update({ sort_order: index + 1 }).eq("id", value)),
      );
      const failed = results.find((result) => result.error);
      if (failed?.error) throw failed.error;
      return json(req, { ok: true });
    }

    // training_team: where each active person is in the course and the menu.
    const [profilesResult, progressResult, knownResult, menuResult] = await Promise.all([
      db.from("staff_profiles").select("legacy_user_id,display_name,role,role2").eq("active", true),
      db.from("training_progress").select("legacy_user_id,lesson_id,passed_at"),
      db.from("menu_learning").select("legacy_user_id,item_id").eq("status", "known"),
      db.from("menu_items").select("id").in("section", LEARNABLE_SECTIONS),
    ]);
    for (const result of [profilesResult, progressResult, knownResult, menuResult]) {
      if (result.error) throw result.error;
    }
    const learnable = new Set((menuResult.data ?? []).map((row) => Number(row.id)));
    const passed = new Map<string, Record<string, string>>();
    for (const row of progressResult.data ?? []) {
      const lessons = passed.get(row.legacy_user_id) ?? {};
      lessons[row.lesson_id] = row.passed_at;
      passed.set(row.legacy_user_id, lessons);
    }
    const known = new Map<string, number>();
    for (const row of knownResult.data ?? []) {
      if (learnable.has(Number(row.item_id))) known.set(row.legacy_user_id, (known.get(row.legacy_user_id) ?? 0) + 1);
    }
    const people = (profilesResult.data ?? [])
      .filter((row) => row.legacy_user_id && roles(row).some((role) => LEARNER_ROLES.has(role)))
      .map((row) => ({
        id: row.legacy_user_id,
        name: row.display_name || row.legacy_user_id,
        roles: roles(row),
        lessons: passed.get(row.legacy_user_id) ?? {},
        menuKnown: known.get(row.legacy_user_id) ?? 0,
      }));
    return json(req, { ok: true, people, menuTotal: learnable.size });
  } catch (error) {
    console.error("tiflis-training-api failed", error);
    return json(req, { ok: false, error: "Не вдалося виконати дію, спробуй ще раз" }, 502);
  }
});
