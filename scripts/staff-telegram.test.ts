import test from 'node:test';
import assert from 'node:assert/strict';
import { linkTelegram, parseTelegramId, unlinkTelegram } from '../supabase/functions/tiflis-staff-api/telegram.ts';

type Row = Record<string, unknown>;

/** Just enough of the Supabase client for this module: filters, update, insert, delete, rpc. */
function fakeDb(tables: Record<string, Row[]>, options: { updateError?: { code: string }; rpcError?: object; beforeUpdate?: () => void } = {}) {
  const rpcs: unknown[] = [];
  const from = (table: string) => {
    const filters: [string, unknown][] = [];
    let run = (): { data: Row[] | null; error: unknown } => ({ data: match(), error: null });
    const match = () => tables[table]!.filter((row) => filters.every(([key, value]) => (row[key] ?? null) === value));
    const query = {
      select: () => query,
      limit: () => query,
      eq: (key: string, value: unknown) => { filters.push([key, value]); return query; },
      is: (key: string, value: unknown) => query.eq(key, value),
      update: (patch: Row) => {
        run = () => {
          options.beforeUpdate?.();
          if (options.updateError) return { data: null, error: options.updateError };
          return { data: match().map((row) => Object.assign(row, patch)), error: null };
        };
        return query;
      },
      insert: (row: Row) => { run = () => { tables[table]!.push(row); return { data: null, error: null }; }; return query; },
      delete: () => { run = () => { const gone = match(); tables[table] = tables[table]!.filter((row) => !gone.includes(row)); return { data: null, error: null }; }; return query; },
      maybeSingle: async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error }; },
      // oxlint-disable-next-line unicorn/no-thenable -- the Supabase query builder is awaited the same way
      then: (resolve: (value: unknown) => void) => resolve(run()),
    };
    return query;
  };
  return { from, rpcs, rpc: async (name: string, args: unknown) => { rpcs.push([name, args]); return { error: options.rpcError ?? null }; } };
}

const boss = { id: 'boss', name: 'Адмін' };
const world = () => ({
  users: [
    { id: 'new', login: 'nova', display_name: 'Нова', tg_id: null, chat_id: null, tg_username: 'typed', fired: false },
    { id: 'old', login: 'stara', display_name: 'Стара', tg_id: 20002, chat_id: 20002, fired: false },
    { id: 'gone', login: 'gone', display_name: 'Пішла', tg_id: 30003, chat_id: 30003, fired: true },
    { id: 'away', login: 'away', display_name: 'Архів', tg_id: null, chat_id: null, fired: true },
    { id: 'sysadmin', login: 'root', display_name: 'Діма', tg_id: null, chat_id: null, fired: false },
  ] as Row[],
  pending_tg: [{ tg_id: 10001, tg_username: 'nova_tg' }, { tg_id: 30003, tg_username: '' }] as Row[],
  audit_log: [] as Row[],
});

test('a Telegram ID is a plain number, spaces allowed', () => {
  assert.equal(parseTelegramId(' 123 456 789 '), 123456789);
  assert.equal(parseTelegramId('8012345678'), 8012345678);
  for (const bad of ['', '0123456', '-100200300', '12', '1e9', '@nova', '1'.repeat(16), 123456789, null]) assert.equal(parseTelegramId(bad), null);
});

test('linking fills both ids, takes the username, clears the request and is logged', async () => {
  const tables = world();
  const result = await linkTelegram(fakeDb(tables), boss, 'new', '10001');
  assert.deepEqual(result, { status: 200, body: { ok: true, telegramId: 10001, telegramUsername: 'nova_tg', name: 'Нова' } });
  assert.deepEqual([tables.users[0]!.tg_id, tables.users[0]!.chat_id], [10001, 10001]);
  assert.deepEqual(tables.pending_tg.map((row) => row.tg_id), [30003]);
  assert.equal(tables.audit_log[0]!.action, 'telegram_link');
});

test('refusals change nothing', async () => {
  const cases: [string, unknown, number][] = [
    ['new', 'abc', 400],
    ['new', '99999', 404], // never wrote to the bot
    ['new', '20002', 409], // a colleague's
    ['new', '30003', 409], // still on an archived account
    ['old', '10001', 409], // already linked
    ['away', '10001', 409], // archived
    ['nobody', '10001', 404],
    ['sysadmin', '10001', 403],
  ];
  for (const [target, id, status] of cases) {
    const tables = world();
    assert.equal((await linkTelegram(fakeDb(tables), boss, target, id)).status, status, `${target} ${String(id)}`);
    assert.deepEqual(tables, world());
  }
});

test('two admins at once: the second one is refused', async () => {
  const taken = await linkTelegram(fakeDb(world(), { updateError: { code: '23505' } }), boss, 'new', '10001');
  assert.equal(taken.status, 409);
  const tables = world();
  const raced = await linkTelegram(fakeDb(tables, { beforeUpdate: () => { tables.users[0]!.tg_id = 55555; } }), boss, 'new', '10001');
  assert.equal(raced.status, 409);
  assert.equal(tables.users[0]!.tg_id, 55555);
});

test('unlinking is one database call that ends every session of a colleague', async () => {
  const tables = world();
  const db = fakeDb(tables);
  assert.equal((await unlinkTelegram(db, boss, 'old', 'my-session')).status, 200);
  assert.deepEqual(db.rpcs, [['tiflis_unlink_telegram', { p_legacy_user_id: 'old', p_keep_session: null }]]);
  assert.equal(tables.audit_log[0]!.action, 'telegram_unlink');
});

test('unlinking yourself keeps only the current session', async () => {
  const db = fakeDb(world());
  assert.equal((await unlinkTelegram(db, { id: 'old', name: 'Стара' }, 'old', 'my-session')).status, 200);
  assert.deepEqual(db.rpcs, [['tiflis_unlink_telegram', { p_legacy_user_id: 'old', p_keep_session: 'my-session' }]]);
});

test('unlinking: sysadmin is protected, a database failure is neither hidden nor logged as done', async () => {
  const guarded = fakeDb(world());
  assert.equal((await unlinkTelegram(guarded, boss, 'sysadmin', null)).status, 403);
  assert.deepEqual(guarded.rpcs, []);
  const tables = world();
  await assert.rejects(async () => unlinkTelegram(fakeDb(tables, { rpcError: new Error('down') }), boss, 'old', null));
  assert.deepEqual(tables.audit_log, []);
});
