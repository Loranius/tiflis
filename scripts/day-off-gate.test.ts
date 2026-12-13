import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DAY_OFF_CLOSED_PAGES,
  DAY_OFF_PASS_KEY,
  barrierCopy,
  closedUntilLabel,
  grantDayOffPass,
  hasDayOffPass,
  isClosedOnDayOff,
  myCodeOn,
  type PassStorage,
} from '../src/lib/dayOff.ts';

/* Task 0005: on a day off (Х) or leave (О) the work tabs sit behind a joking
   barrier; one «Так, покажи» opens that tab for the rest of the day. */

function memoryStorage(): PassStorage & { raw: Map<string, string> } {
  const raw = new Map<string, string>();
  return {
    raw,
    getItem: (key) => (raw.has(key) ? raw.get(key)! : null),
    setItem: (key, value) => { raw.set(key, value); },
  };
}

test('closed on a day off: Каса, Резерви, Рекорди, Обовʼязки, Здача зміни; everything else stays open', () => {
  for (const page of ['cash', 'reserve', 'records', 'duties', 'handover'] as const) {
    assert.equal(isClosedOnDayOff(page), true, page);
  }
  for (const page of ['today', 'schedule', 'menu', 'training', 'fun', 'banquets', 'staff', 'admin'] as const) {
    assert.equal(isClosedOnDayOff(page), false, page);
  }
  assert.deepEqual([...DAY_OFF_CLOSED_PAGES].sort(), ['cash', 'duties', 'handover', 'records', 'reserve']);
});

test('the pass lasts the whole day off and only for the tab that was confirmed', () => {
  const storage = memoryStorage();
  assert.equal(hasDayOffPass(storage, 'u1', 'cash', '2026-12-13'), false);
  grantDayOffPass(storage, 'u1', 'cash', '2026-12-13');
  assert.equal(hasDayOffPass(storage, 'u1', 'cash', '2026-12-13'), true, 'same day: no second question');
  assert.equal(hasDayOffPass(storage, 'u1', 'reserve', '2026-12-13'), false, 'another tab asks on its own');
  assert.equal(hasDayOffPass(storage, 'u2', 'cash', '2026-12-13'), false, 'another person on the same device asks again');
  grantDayOffPass(storage, 'u1', 'reserve', '2026-12-13');
  assert.equal(hasDayOffPass(storage, 'u1', 'cash', '2026-12-13'), true, 'a second pass keeps the first');
});

test('the pass resets the next day', () => {
  const storage = memoryStorage();
  grantDayOffPass(storage, 'u1', 'cash', '2026-12-13');
  assert.equal(hasDayOffPass(storage, 'u1', 'cash', '2026-12-14'), false);
  grantDayOffPass(storage, 'u1', 'records', '2026-12-14');
  assert.equal(hasDayOffPass(storage, 'u1', 'cash', '2026-12-14'), false, 'yesterday\'s pass is gone');
  assert.equal(hasDayOffPass(storage, 'u1', 'records', '2026-12-14'), true);
  const saved = JSON.parse(storage.raw.get(DAY_OFF_PASS_KEY)!);
  assert.equal(saved.day, '2026-12-14');
  assert.deepEqual(saved.pages, ['records']);
});

test('Здача зміни opens with Обовʼязки (it is a tab of the same page)', () => {
  const storage = memoryStorage();
  grantDayOffPass(storage, 'u1', 'handover', '2026-12-13');
  assert.equal(hasDayOffPass(storage, 'u1', 'duties', '2026-12-13'), true);
  assert.equal(hasDayOffPass(storage, 'u1', 'handover', '2026-12-13'), true);
});

test('broken or blocked storage never throws: no pass, and the barrier asks again', () => {
  const broken = memoryStorage();
  broken.raw.set(DAY_OFF_PASS_KEY, '{not json');
  assert.equal(hasDayOffPass(broken, 'u1', 'cash', '2026-12-13'), false);
  const blocked: PassStorage = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('blocked'); },
  };
  assert.doesNotThrow(() => grantDayOffPass(blocked, 'u1', 'cash', '2026-12-13'));
  assert.equal(hasDayOffPass(blocked, 'u1', 'cash', '2026-12-13'), false);
});

test('barrier copy: the joke for a day off and for leave, the safe answer first', () => {
  const off = barrierCopy('off', 'cash');
  assert.equal(off.title, 'Стоп, у тебе ж вихідний');
  assert.equal(off.cancel, 'Ні, відпочиваю');
  assert.equal(off.confirm, 'Так, покажи касу');
  assert.match(off.text, /Каса/);
  const leave = barrierCopy('leave', 'cash');
  assert.equal(leave.title, 'Стоп, ти ж у відпустці');
  assert.equal(leave.cancel, 'Ні, відпочиваю далі');
  assert.match(leave.text, /відпустк/);
  for (const page of DAY_OFF_CLOSED_PAGES) {
    for (const kind of ['off', 'leave'] as const) {
      const copy = barrierCopy(kind, page);
      assert.match(copy.confirm, /^Так, покажи /, `${kind}/${page}`);
      assert.ok(copy.text.length > 20, `${kind}/${page}`);
    }
  }
});

test('«закриті до …» counts to the next working shift', () => {
  assert.equal(closedUntilLabel('2026-12-13', '2026-12-14'), 'до завтра');
  assert.equal(closedUntilLabel('2026-12-13', '2026-12-18'), 'до 18 грудня');
  assert.equal(closedUntilLabel('2026-12-31', '2027-01-02'), 'до 2 січня');
  assert.equal(closedUntilLabel('2026-12-13', null), 'на сьогодні');
});

test('my code today comes from my own row of the schedule', () => {
  const schedule = {
    me: { legacyUserId: 'u1' },
    entries: [
      { user_id: 'u2', date: '2026-12-13', shift: 'Х' },
      { user_id: 'u1', date: '2026-12-12', shift: 'Х' },
      { user_id: 'u1', date: '2026-12-13', shift: 'Р' },
    ],
  };
  assert.equal(myCodeOn(schedule, '2026-12-13'), 'Р');
  assert.equal(myCodeOn(schedule, '2026-12-12'), 'Х');
  assert.equal(myCodeOn(schedule, '2026-12-14'), '');
  assert.equal(myCodeOn(null, '2026-12-14'), '');
});

/* Wiring: the gate wraps exactly the closed routes and mounts the page only after the pass. */
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const gate = readFileSync(new URL('../src/components/DayOffGate.tsx', import.meta.url), 'utf8');
const shell = readFileSync(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8');
const home = readFileSync(new URL('../src/pages/DashboardPage.tsx', import.meta.url), 'utf8');

test('App wraps the five closed routes in the day-off gate and nothing else', () => {
  const gated = [...app.matchAll(/<DayOffGate page="(\w+)">/g)].map((match) => match[1]).sort();
  assert.deepEqual(gated, ['cash', 'duties', 'handover', 'records', 'reserve']);
});

test('the gate is a keyboard-safe alert dialog: safe button focused, Tab kept inside, Esc closes', () => {
  assert.match(gate, /role="alertdialog"/);
  assert.match(gate, /aria-modal="true"/);
  assert.match(gate, /safeRef\.current\?\.focus\(\)/);
  assert.match(gate, /'Escape'/);
  assert.match(gate, /'Tab'/);
  // The page itself (and so its data requests) mounts only when the tab is open.
  assert.match(gate, /if \(state === 'open'\) return <>\{children\}<\/>/);
});

test('the shell marks closed tabs with a lock and does not warm their data', () => {
  assert.match(shell, /nav-lock/);
  assert.match(shell, /isLockedNow\(/);
  assert.match(shell, /if \(isLockedNow\(key\)\) continue/);
});

test('Home on a day off lists the closed work tabs', () => {
  assert.match(home, /Робочі вкладки закриті/);
  assert.match(home, /DAY_OFF_CLOSED_PAGES/);
});

/* Rework 2 (task 0005). */
import { greetingLine, tapLine } from '../src/components/mascot/lines.ts';

test('on a day off or leave Хінкалик greets and answers about rest, never about the shift', () => {
  const work = /змін|кас|гост|прац|продай|чайов|зал/i;
  for (const rest of ['off', 'leave'] as const) {
    for (let i = 0; i < 40; i += 1) {
      const rnd = () => (i % 10) / 10;
      assert.doesNotMatch(greetingLine(rnd, rest).text, /змін|прац/i, rest);
      assert.doesNotMatch(tapLine(rnd, rest).text, work, rest);
    }
  }
  // A working day keeps the usual greeting pool.
  assert.ok(greetingLine(() => 0).text.length > 0);
});

const dayOffHook = readFileSync(new URL('../src/hooks/useDayOff.ts', import.meta.url), 'utf8');
const mascotCss = readFileSync(new URL('../src/components/mascot/mascot.css', import.meta.url), 'utf8');
const layer = readFileSync(new URL('../src/components/mascot/MascotLayer.tsx', import.meta.url), 'utf8');

test('the shell lock checks whose day it is and warms again once the day is known', () => {
  assert.match(dayOffHook, /snapshot\.key !== `\$\{user\}:\$\{day\}`/);
  assert.match(shell, /isDayOffLocked\(page, warmUserId\)/);
  assert.match(shell, /\[navigation, userId, dayOff\.ready, dayOff\.day\]/);
});

test('the bubble is small and above him, not pinned over the navigation; it leaves with him', () => {
  assert.doesNotMatch(mascotCss, /\.mk-bubble\.is-docked/);
  assert.match(mascotCss, /max-width: 170px/);
  assert.match(layer, /bubble && !away \?/);
  assert.doesNotMatch(layer, /is-docked' : sideClass/);
});

test('the barrier listens on the document and its sheet is never faded', () => {
  assert.match(gate, /document\.addEventListener\('keydown', onKeyDown, true\)/);
  assert.match(gate, /tabIndex=\{-1\}/);
  assert.match(gate, /<div className="dg-scrim" aria-hidden="true" \/>/);
});

test('Home lists open tabs in the navigation order and not Home itself', () => {
  assert.match(home, /NAV_ORDER\.filter\(\(key\) => key !== 'today'/);
  assert.doesNotMatch(home, /HOME_TAB_ORDER/);
});

test('the bubble goes as soon as the page is scrolled, and never grows past four lines', () => {
  assert.match(layer, /document\.addEventListener\('scroll', onScroll, \{ capture: true, passive: true \}\)/);
  assert.match(layer, /if \(isPageScroll\(event\.target\)\) setBubble\(null\)/);
  // Only the page scroller counts: the document or an element holding the whole shell.
  assert.match(layer, /target\.contains\(shell\)/);
  assert.match(mascotCss, /\.mk-bubble-text \{[^}]*-webkit-line-clamp: 4;/);
  assert.match(layer, /<span className="mk-bubble-text">/);
});

/* Rework 3 (task 0005). */

test('the bubble never takes a touch: it lets presses through and goes on any press outside him', () => {
  assert.match(mascotCss, /\.mk-bubble \{[^}]*pointer-events: none;/);
  // Not a control any more: a plain, unannounced box (the live region speaks the line).
  assert.match(layer, /<div key=\{bubble\.id\} className=\{`mk-bubble [^`]*`\} aria-hidden="true">/);
  assert.doesNotMatch(layer, /<button[^>]*\n?[^>]*className=\{`mk-bubble/);
  assert.match(layer, /document\.addEventListener\('pointerdown', onDown, true\)/);
  assert.match(layer, /if \(!hitRef\.current\?\.contains\(event\.target as Node\)\) setBubble\(null\)/);
});

test('stepping away drops the line on show and does not announce it', () => {
  assert.match(layer, /if \(away && bubble\) setBubble\(null\);/);
  assert.doesNotMatch(layer, /queue\.current\.unshift\(\{ line: bubble\.line/);
  assert.match(layer, /aria-live="polite">\{bubble && !away \? bubble\.line\.text : ''\}/);
});

test('an open gated tab stays open until the route changes; the wait for the schedule is capped', () => {
  assert.match(gate, /if \(live === 'open' && keptOpen !== pathname\) setKeptOpen\(pathname\)/);
  assert.match(gate, /const state = keptOpen === pathname \? 'open' : live/);
  assert.match(dayOffHook, /export const DAY_OFF_WAIT_MS = 8_000/);
  assert.match(dayOffHook, /if \(snapshot\.key === key && !snapshot\.ready\) publish\(\{ ready: true, kind: null \}\)/);
});

test('behind the barrier the shell is hidden from screen readers; «Так, покажи» focuses the page title; a closed tab opens at the top', () => {
  assert.match(gate, /shell\.setAttribute\('aria-hidden', 'true'\)/);
  assert.match(gate, /requestAnimationFrame\(focusPageTitle\)/);
  assert.match(gate, /useLayoutEffect\(\(\) => \{ scrollPageToTop\(rootRef\.current\); \}, \[\]\)/);
});

test('the nav lock is spoken: a named image, and the link says «…, закрито на вихідний»', () => {
  assert.doesNotMatch(shell, /className="nav-lock" aria-hidden="true"/);
  assert.match(shell, /className="nav-lock" role="img" aria-label=/);
  assert.equal([...shell.matchAll(/aria-label=\{lockedAs \|\| undefined\}/g)].length, 3, 'bottom bar, sidebar and «Ще»');
});
