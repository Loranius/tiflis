import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWorkingShift, remainingShifts } from '../src/lib/remainingShifts.ts';

const cells = [
  { user_id: 'a', date: '2026-12-20', shift: 'Р' },
  { user_id: 'a', date: '2026-12-21', shift: 'Р' },
  { user_id: 'a', date: '2026-12-22', shift: 'Х' },
  { user_id: 'a', date: '2026-12-23', shift: 'Р/Б' },
  { user_id: 'a', date: '2026-12-24', shift: 'О' },
  { user_id: 'a', date: '2026-12-25', shift: '' },
  { user_id: 'a', date: '2026-12-26', shift: 'СН' },
  { user_id: 'b', date: '2026-12-27', shift: 'Р' },
  { user_id: 'a', date: '2027-01-02', shift: 'Р' },
];

test('working codes: anything assigned except Х and О', () => {
  assert.equal(isWorkingShift('Р'), true);
  assert.equal(isWorkingShift('С/Б'), true);
  assert.equal(isWorkingShift('Х'), false);
  assert.equal(isWorkingShift('О'), false);
  assert.equal(isWorkingShift(''), false);
  assert.equal(isWorkingShift(null), false);
});

test('today counts until its cash is entered', () => {
  assert.equal(remainingShifts(cells, 'a', '2026-12-21', '2026-12-31', false), 3);
  assert.equal(remainingShifts(cells, 'a', '2026-12-21', '2026-12-31', true), 2);
});

test('only this person, only up to the end of the half', () => {
  assert.equal(remainingShifts(cells, 'b', '2026-12-21', '2026-12-31', false), 1);
  assert.equal(remainingShifts(cells, 'a', '2026-12-21', '2026-12-23', false), 2);
});
