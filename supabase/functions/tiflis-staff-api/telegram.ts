/**
 * Linking a colleague's Telegram (admins only; the caller has checked that).
 *
 * The link is a way into the account: tiflis-telegram-login signs in whoever
 * owns users.tg_id. A Telegram name and photo can be anyone's, so the admin
 * does not pick a person by name: they type the Telegram ID that the bot
 * showed the employee after /start, and only an ID that did write to the bot
 * (pending_tg) is accepted.
 */

// deno-lint-ignore no-explicit-any
type Db = any;

export type TelegramActor = { id: string; name: string };
export type TelegramResult = { status: number; body: Record<string, unknown> };

const refuse = (status: number, error: string): TelegramResult => ({ status, body: { ok: false, error } });
const nameOf = (user: { display_name: string | null; login: string }) => user.display_name || user.login;

/** Digits only; spaces are fine, because people copy the ID in groups. */
export function parseTelegramId(value: unknown): number | null {
  const digits = typeof value === "string" ? value.replace(/\s/g, "") : "";
  return /^[1-9]\d{4,14}$/.test(digits) ? Number(digits) : null;
}

async function findTarget(db: Db, actor: TelegramActor, targetId: string) {
  // Whoever holds the sysadmin's Telegram link holds the portal.
  if (targetId === "sysadmin" && actor.id !== "sysadmin") return refuse(403, "Цей акаунт захищений");
  const { data, error } = await db.from("users").select("id,login,display_name,tg_id,fired").eq("id", targetId).maybeSingle();
  if (error) throw error;
  return data ?? refuse(404, "Працівника не знайдено");
}

async function audit(db: Db, actor: TelegramActor, action: string, targetId: string, summary: string) {
  const { error } = await db.from("audit_log").insert({
    actor_id: actor.id,
    actor_name: actor.name,
    action,
    entity_type: "users",
    entity_id: targetId,
    summary,
  });
  // The change is already made; a lost log line must not report it as failed.
  if (error) console.error("telegram link audit failed", error);
}

export async function linkTelegram(db: Db, actor: TelegramActor, targetId: string, rawTelegramId: unknown): Promise<TelegramResult> {
  const telegramId = parseTelegramId(rawTelegramId);
  if (!telegramId) return refuse(400, "Telegram ID — це число, яке бот показує після Start");

  const target = await findTarget(db, actor, targetId);
  if ("status" in target) return target;
  if (target.fired === true) return refuse(409, "Спершу поверни працівника в команду");
  if (target.tg_id) return refuse(409, "Telegram уже привʼязано. Спершу відвʼяжи старий");

  const [holder, pending] = await Promise.all([
    db.from("users").select("login,display_name,fired").eq("tg_id", telegramId).limit(1).maybeSingle(),
    db.from("pending_tg").select("tg_username").eq("tg_id", telegramId).maybeSingle(),
  ]);
  if (holder.error) throw holder.error;
  if (pending.error) throw pending.error;
  if (holder.data) {
    return refuse(409, `Цей Telegram уже привʼязано: ${nameOf(holder.data)}${holder.data.fired === true ? " (в архіві)" : ""}. Спершу відвʼяжи його там`);
  }
  if (!pending.data) return refuse(404, "Бот не знає такого ID. Нехай працівник натисне Start у боті й надішле число звідти");

  const username = String(pending.data.tg_username || "").replace(/^@+/, "");
  const { data: updated, error } = await db
    .from("users")
    // A private chat has the same id as the person. Both columns are set,
    // because reminders write to chat_id first.
    .update({ tg_id: telegramId, chat_id: telegramId, ...(username ? { tg_username: username } : {}) })
    .eq("id", targetId)
    .is("tg_id", null)
    .select("tg_username")
    .maybeSingle();
  if (error?.code === "23505") return refuse(409, "Цей Telegram щойно привʼязали до іншого акаунта");
  if (error) throw error;
  if (!updated) return refuse(409, "Telegram уже привʼязано. Онови сторінку");

  await audit(db, actor, "telegram_link", targetId, `Привʼязано Telegram: ${nameOf(target)}`);
  const { error: cleanupError } = await db.from("pending_tg").delete().eq("tg_id", telegramId);
  if (cleanupError) console.error("pending_tg cleanup failed", cleanupError);
  return { status: 200, body: { ok: true, telegramId, telegramUsername: updated.tg_username || null, name: nameOf(target) } };
}

export async function unlinkTelegram(db: Db, actor: TelegramActor, targetId: string): Promise<TelegramResult> {
  const target = await findTarget(db, actor, targetId);
  if ("status" in target) return target;
  if (!target.tg_id) return { status: 200, body: { ok: true } };

  const { error } = await db.from("users").update({ tg_id: null, chat_id: null }).eq("id", targetId);
  if (error) throw error;
  await audit(db, actor, "telegram_unlink", targetId, `Відвʼязано Telegram: ${nameOf(target)}`);

  // Sessions opened through the old link outlive it, so they are closed too.
  // An admin who unlinks their own Telegram stays signed in.
  if (targetId !== actor.id) {
    const { error: sessionsError } = await db.rpc("tiflis_end_staff_sessions", { p_legacy_user_id: targetId });
    if (sessionsError) {
      console.error("ending sessions failed", sessionsError);
      return refuse(502, "Telegram відвʼязано, але відкриті входи не закрито. Перенеси працівника в архів, якщо доступ треба закрити зараз");
    }
  }
  return { status: 200, body: { ok: true } };
}
