import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { MAX_AGE_SECONDS, verifyInitData } from '../supabase/functions/tiflis-telegram-login/logic.ts';
import { parseTelegramLaunch } from '../src/lib/telegramLaunch.ts';

const TOKEN = '123456:TEST-token';
const NOW = 1_797_900_000;

// Signs with node:crypto, independently of the code under test.
function sign(fields: Record<string, string>, token = TOKEN): string {
  const check = Object.keys(fields).sort().map((key) => `${key}=${fields[key]}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(check).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

const user = JSON.stringify({ id: 777, first_name: 'Оля & Co +1', username: 'olya' });
const fields = { query_id: 'AAE', user, auth_date: String(NOW - 5), signature: 'abc-_x' };

test('launch data signed by the bot token is accepted', async () => {
  assert.deepEqual(await verifyInitData(sign(fields), TOKEN, NOW), { ok: true, user: { id: 777, username: 'olya' } });
});

test('data signed by another bot is refused', async () => {
  assert.deepEqual(await verifyInitData(sign(fields, '999:other'), TOKEN, NOW), { ok: false, reason: 'invalid' });
});

test('a changed user id breaks the signature', async () => {
  const forged = new URLSearchParams(sign(fields));
  forged.set('user', user.replace('777', '778'));
  assert.deepEqual(await verifyInitData(forged.toString(), TOKEN, NOW), { ok: false, reason: 'invalid' });
});

test('an added or a repeated field is refused', async () => {
  const good = sign(fields);
  assert.equal((await verifyInitData(`${good}&extra=1`, TOKEN, NOW)).ok, false);
  assert.equal((await verifyInitData(`${good}&user=${encodeURIComponent(user)}`, TOKEN, NOW)).ok, false);
});

test('old and future launches are expired', async () => {
  const at = (seconds: number) => verifyInitData(sign({ ...fields, auth_date: String(NOW - seconds) }), TOKEN, NOW);
  assert.equal((await at(MAX_AGE_SECONDS)).ok, true);
  assert.deepEqual(await at(MAX_AGE_SECONDS + 1), { ok: false, reason: 'expired' });
  assert.deepEqual(await at(-61), { ok: false, reason: 'expired' });
});

test('missing pieces are refused', async () => {
  const { user: _user, ...withoutUser } = fields;
  const { auth_date: _date, ...withoutDate } = fields;
  const bad = [
    '', 'hash=', 'a=b', null, 42, 'x'.repeat(9000),
    sign(withoutUser), sign(withoutDate),
    sign({ ...fields, user: 'null' }),
    sign({ ...fields, user: '{"id":"777"}' }),
    sign({ ...fields, user: '{"id":777,"is_bot":true}' }),
  ];
  for (const value of bad) assert.deepEqual(await verifyInitData(value, TOKEN, NOW), { ok: false, reason: 'invalid' });
  assert.equal((await verifyInitData(sign(fields, ''), '', NOW)).ok, false);
});

test('the launch is read from the address and removed from it', async () => {
  const initData = sign(fields);
  const hash = `#tgWebAppData=${encodeURIComponent(initData)}&tgWebAppVersion=9.1&tgWebAppPlatform=ios`;
  const launch = parseTelegramLaunch(hash);
  assert.deepEqual(launch, { initData, userId: '777', route: '' });
  // What the browser sends on must still pass the server check, byte for byte.
  assert.equal((await verifyInitData(launch!.initData, TOKEN, NOW)).ok, true);
});

test('a portal route in front of the launch data is kept', () => {
  const data = encodeURIComponent(sign(fields));
  assert.equal(parseTelegramLaunch(`#/schedule?tgWebAppData=${data}`)?.route, '#/schedule');
});

test('ordinary addresses are not a Telegram launch', () => {
  for (const hash of ['', '#', '#/today', '#/cash?tab=top', '#tgWebAppVersion=9.1', '#tgWebAppData=']) {
    assert.equal(parseTelegramLaunch(hash), null);
  }
});
