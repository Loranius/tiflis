import test from 'node:test';
import assert from 'node:assert/strict';
import { presenceState, sortPresence, whenLabel, type PresencePerson } from '../src/lib/presenceView.ts';

const now = new Date('2026-12-09T16:00:00Z'); // 18:00 in Kyiv

function person(overrides: Partial<PresencePerson>): PresencePerson {
  return { user_id: 'x', legacy_user_id: 'x', display_name: 'Хтось', role: 'waiter', role2: null, active: true, avatar: null, job_title: null, last_seen: null, last_sign_in: null, ...overrides };
}

test('a ping within two and a half minutes is online, a missed one is still online', () => {
  assert.equal(presenceState(person({ last_seen: '2026-12-09T15:59:00Z' }), now), 'online');
  assert.equal(presenceState(person({ last_seen: '2026-12-09T15:57:45Z' }), now), 'online');
  assert.equal(presenceState(person({ last_seen: '2026-12-09T15:57:00Z' }), now), 'today');
  assert.equal(presenceState(person({ last_seen: '2026-12-08T21:00:00Z' }), now), 'earlier');
  assert.equal(presenceState(person({}), now), 'never');
});

test('the day boundary is Kyiv midnight, not UTC', () => {
  // 22:30 UTC on the 8th is already 00:30 on the 9th in Kyiv
  assert.equal(presenceState(person({ last_seen: '2026-12-08T22:30:00Z' }), now), 'today');
  assert.equal(whenLabel('2026-12-08T22:30:00Z', now), 'сьогодні о 00:30');
});

test('labels read like a person would say them', () => {
  assert.equal(whenLabel('2026-12-09T15:59:40Z', now), 'щойно');
  assert.equal(whenLabel('2026-12-09T15:48:00Z', now), '12 хв тому');
  assert.equal(whenLabel('2026-12-09T07:14:00Z', now), 'сьогодні о 09:14');
  assert.equal(whenLabel('2026-12-08T19:40:00Z', now), 'вчора о 21:40');
  assert.match(whenLabel('2026-12-03T16:05:00Z', now), /^3 груд\.? о 18:05$/);
  assert.match(whenLabel('2025-12-02T10:00:00Z', now), /^2 груд\.? 2025/);
  assert.equal(whenLabel(null, now), '');
});

test('online people come first, then by last visit, never-seen last', () => {
  const list = sortPresence([
    person({ user_id: 'never', display_name: 'Ніколи', last_sign_in: '2026-12-01T10:00:00Z' }),
    person({ user_id: 'old', display_name: 'Давно', last_seen: '2026-12-01T10:00:00Z' }),
    person({ user_id: 'b', display_name: 'Богдан', last_seen: '2026-12-09T15:59:30Z' }),
    person({ user_id: 'fresh', display_name: 'Нещодавно', last_seen: '2026-12-09T12:00:00Z' }),
    person({ user_id: 'a', display_name: 'Андрій', last_seen: '2026-12-09T15:59:00Z' }),
  ], now);
  assert.deepEqual(list.map((p) => p.user_id), ['a', 'b', 'fresh', 'old', 'never']);
});
