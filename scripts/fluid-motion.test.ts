import test from 'node:test';
import assert from 'node:assert/strict';
import { dropClip, tilt } from '../src/lib/fluid.ts';

const box = { width: 340, height: 64, top: 6, tall: 52, rest: 66 };

test('at rest the drop is exactly the tab, a full pill', () => {
  assert.equal(dropClip({ ...box, left: 6, right: 72 }), 'inset(6.0px 268.0px 6.0px 6.0px round 999px)');
});

test('a stretched drop gets thinner, but never by more than a third', () => {
  const top = (left: number, right: number) => Number(/inset\(([\d.]+)px/.exec(dropClip({ ...box, left, right }))![1]);
  assert.ok(top(6, 140) > 6);
  assert.ok(top(6, 334) <= 6 + 52 / 6 + 0.1);
});

test('edges that cross or overshoot the bar never give a broken shape', () => {
  assert.doesNotMatch(dropClip({ ...box, left: 100, right: 90 }), /-|NaN/);
  assert.doesNotMatch(dropClip({ ...box, left: -4, right: 346 }), /-|NaN/);
});

test('a plaque leans toward the finger and lies flat under its centre', () => {
  assert.deepEqual(tilt(0.5, 0.5, 6), { x: 0, y: 0 });
  assert.deepEqual(tilt(1, 0, 6), { x: 6, y: 6 });
  assert.deepEqual(tilt(0, 1, 6), { x: -6, y: -6 });
});

test('the lean is capped when the finger leaves the plaque', () => {
  assert.deepEqual(tilt(3, -2, 6), { x: 6, y: 6 });
});
