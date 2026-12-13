/*
 * Хінкалик's idle acting: which beat to play next and how long each lasts.
 * He acts in place and never walks on his own (owner, December 2026); only a
 * drag moves him. No imports beyond types: tested from Node.
 *
 * Craft notes (2d-character-rig-animation skill): beats have anticipation and
 * a settle, and he holds still between them (stillness reads).
 */

import type { Mood } from './lines';

export type Beat = 'hop' | 'hop2' | 'sway' | 'shuffle' | 'clap' | 'spin' | 'startle' | 'doze';
export type Act = 'hop' | 'sway' | 'shuffle' | 'clap' | 'look' | 'spin' | 'startle' | 'doze';
type Rnd = () => number;

/** CSS beat durations, matching mascot.css (`.act-*`). */
export const ACT_MS: Record<Beat, number> = {
  hop: 720,
  hop2: 1440,
  sway: 1600,
  shuffle: 1400,
  clap: 1500,
  spin: 1100,
  startle: 900,
  doze: 4200,
};

/* Beats in place, weighted. */
const WEIGHTS: Array<[Act, number]> = [
  ['look', 16],
  ['sway', 14],
  ['shuffle', 14],
  ['hop', 14],
  ['clap', 10],
  ['spin', 12],
  ['startle', 8],
  ['doze', 12],
];

/** A weighted random act, never the same as the previous one. */
export function pickAct(previous: Act | null, rnd: Rnd): Act {
  const pool = WEIGHTS.filter(([act]) => act !== previous);
  const total = pool.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = rnd() * total;
  for (const [act, weight] of pool) {
    roll -= weight;
    if (roll < 0) return act;
  }
  return pool[pool.length - 1]?.[0] ?? 'look';
}

/** Hold still 7–16 s between acts. */
export function nextActDelay(rnd: Rnd): number {
  return Math.round(7000 + rnd() * 9000);
}

/** A beat that fits what he just said: claps or hops for joy, a sway when smug. */
export function reactionFor(mood: Mood, rnd: Rnd): Beat | null {
  if (mood === 'happy') return rnd() < 0.5 ? 'clap' : 'hop2';
  if (mood === 'love') return 'spin';
  if (mood === 'surprised') return 'startle';
  if (mood === 'sleepy') return 'doze';
  if (mood === 'smug') return 'sway';
  return null;
}

/** The face a beat wears when nothing is being said. */
export function moodForBeat(beat: Beat | null): Mood | null {
  if (beat === 'spin') return 'love';
  if (beat === 'startle') return 'surprised';
  if (beat === 'doze') return 'sleepy';
  return null;
}
