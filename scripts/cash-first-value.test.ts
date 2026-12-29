import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextFirstCash } from '../supabase/functions/tiflis-secure-api/first-cash.ts';

test('the first save of a day fixes first_cash', () => {
  assert.equal(nextFirstCash(null, 70000, false), 70000);
  assert.equal(nextFirstCash(null, 70000, true), 70000);
});

test('a worker cannot change first_cash', () => {
  assert.equal(nextFirstCash({ cash: '700000', first_cash: '700000' }, 70000, false), 700000);
});

test('an admin changing the sum corrects first_cash', () => {
  assert.equal(nextFirstCash({ cash: '700000', first_cash: '700000' }, 70000, true), 70000);
});

test('an admin save with the same sum (tips or extra only) keeps first_cash', () => {
  assert.equal(nextFirstCash({ cash: '58000.00', first_cash: '25000' }, 58000, true), 25000);
});

test('a zero first_cash counts as unset', () => {
  assert.equal(nextFirstCash({ cash: 0, first_cash: 0 }, 12000, false), 12000);
});
