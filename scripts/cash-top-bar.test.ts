import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cashTopBarPercent } from '../src/lib/cashTopBar.ts';

test('leader is always a full bar', () => {
  assert.equal(cashTopBarPercent(100), 100);
});

test('others follow their share of the leader', () => {
  assert.equal(cashTopBarPercent(65), 65);
  assert.equal(cashTopBarPercent(72.4), 72.4);
});

test('tiny shares stay visible, out-of-range values are clamped', () => {
  assert.equal(cashTopBarPercent(1), 4);
  assert.equal(cashTopBarPercent(140), 100);
});

test('missing or zero share draws no bar', () => {
  assert.equal(cashTopBarPercent(null), null);
  assert.equal(cashTopBarPercent(undefined), null);
  assert.equal(cashTopBarPercent(0), null);
  assert.equal(cashTopBarPercent(Number.NaN), null);
});
