/*
 * Checks the launch data Telegram gives a Mini App (initData). Pure code: no
 * network, no database, so scripts/telegram-login.test.ts runs it in Node.
 * Rules: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */

/** Launch data is a sign-in proof, so it is accepted only shortly after the launch. */
export const MAX_AGE_SECONDS = 15 * 60;
const MAX_CLOCK_SKEW_SECONDS = 60;
const MAX_INIT_DATA_LENGTH = 8192;

export interface TelegramIdentity {
  id: number;
  username: string;
}

export type InitDataResult =
  | { ok: true; user: TelegramIdentity }
  | { ok: false; reason: "invalid" | "expired" };

const INVALID: InitDataResult = { ok: false, reason: "invalid" };

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index]! ^ right[index]!;
  return difference === 0;
}

function fromHex(value: string): Uint8Array | null {
  if (!/^[0-9a-f]{64}$/i.test(value)) return null;
  return Uint8Array.from(value.match(/../g)!, (pair) => Number.parseInt(pair, 16));
}

async function hmac(key: Uint8Array<ArrayBuffer>, message: string): Promise<Uint8Array<ArrayBuffer>> {
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message)));
}

function parseUser(raw: string | null): TelegramIdentity | null {
  try {
    const user = JSON.parse(raw ?? "") as { id?: unknown; username?: unknown; is_bot?: unknown } | null;
    if (!user || !Number.isSafeInteger(user.id) || (user.id as number) <= 0 || user.is_bot === true) return null;
    return { id: user.id as number, username: typeof user.username === "string" ? user.username.slice(0, 64) : "" };
  } catch {
    return null;
  }
}

/** Who opened the Mini App, or why the data cannot be trusted. */
export async function verifyInitData(
  initData: unknown,
  botToken: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<InitDataResult> {
  if (!botToken || typeof initData !== "string" || !initData || initData.length > MAX_INIT_DATA_LENGTH) return INVALID;

  const params = new URLSearchParams(initData);
  const keys = [...params.keys()];
  // A repeated field would make the signed text and the parsed value disagree.
  if (new Set(keys).size !== keys.length) return INVALID;

  const received = fromHex(params.get("hash") ?? "");
  if (!received) return INVALID;

  // Every field except `hash` is signed, the newer `signature` field included.
  const checkString = keys
    .filter((key) => key !== "hash")
    .sort()
    .map((key) => `${key}=${params.get(key)}`)
    .join("\n");
  const secret = await hmac(new TextEncoder().encode("WebAppData"), botToken);
  if (!equalBytes(await hmac(secret, checkString), received)) return INVALID;

  const authDate = Number(params.get("auth_date"));
  if (!Number.isSafeInteger(authDate) || authDate <= 0) return INVALID;
  const age = nowSeconds - authDate;
  if (age > MAX_AGE_SECONDS || age < -MAX_CLOCK_SKEW_SECONDS) return { ok: false, reason: "expired" };

  const user = parseUser(params.get("user"));
  return user ? { ok: true, user } : INVALID;
}
