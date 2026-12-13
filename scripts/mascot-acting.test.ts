import test from 'node:test';
import assert from 'node:assert/strict';
import * as acting from '../src/components/mascot/acting.ts';
import { ACT_MS, nextActDelay, pickAct, reactionFor } from '../src/components/mascot/acting.ts';

test('acts vary, never repeat back to back, and include the new beats; he never walks on his own', () => {
  let previous = null as ReturnType<typeof pickAct> | null;
  const seen = new Set<string>();
  for (let i = 0; i < 600; i += 1) {
    const act = pickAct(previous, Math.random);
    assert.notEqual(act, previous);
    seen.add(act);
    previous = act;
  }
  for (const act of ['hop', 'sway', 'shuffle', 'clap', 'look', 'spin', 'startle', 'doze']) assert.ok(seen.has(act), act);
  assert.ok(!seen.has('stroll'), 'no strolls: only a drag moves him (owner, December 2026)');
  assert.ok(!('planStroll' in acting) && !('STROLL_EVERY_MS' in acting), 'stroll planning is gone');
});

test('idle pause between acts is 7–16 s', () => {
  assert.equal(nextActDelay(() => 0), 7000);
  assert.ok(nextActDelay(() => 0.9999) <= 16000);
});

test('beats have durations and moods trigger fitting beats', () => {
  for (const act of ['hop', 'hop2', 'sway', 'shuffle', 'clap', 'spin', 'startle', 'doze'] as const) assert.ok(ACT_MS[act] > 300);
  assert.equal(reactionFor('love', () => 0.5), 'spin');
  assert.equal(reactionFor('surprised', () => 0.5), 'startle');
  assert.equal(reactionFor('sleepy', () => 0.5), 'doze');
  assert.ok(['clap', 'hop2'].includes(reactionFor('happy', () => 0.2) as string));
  assert.ok(['clap', 'hop2'].includes(reactionFor('happy', () => 0.8) as string));
  assert.equal(reactionFor('smug', () => 0.5), 'sway');
  assert.equal(reactionFor('neutral', () => 0.5), null);
});
