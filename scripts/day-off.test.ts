import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  REST_TIPS,
  VINNYTSIA_PLACES,
  dayOffCopy,
  dayOffKind,
  fountainInSeason,
  placesFor,
} from '../src/lib/dayOff.ts';

/* Day-off home (task 0004): Х and О switch Home into the day-off mode. */

const HOME_PAGE = new URL('../src/pages/DashboardPage.tsx', import.meta.url);

test('dayOffKind: Х is a day off, О is leave, working and empty codes are not a day off', () => {
  assert.equal(dayOffKind('Х'), 'off');
  assert.equal(dayOffKind('О'), 'leave');
  assert.equal(dayOffKind(' Х '), 'off');
  for (const code of ['Р', 'СН', 'СН/Б', 'Д', 'С/Б']) assert.equal(dayOffKind(code), null, code);
  for (const code of ['', '   ', null, undefined]) assert.equal(dayOffKind(code), null, String(code));
});

test('day-off copy: same mode, leave speaks about the leave', () => {
  const off = dayOffCopy('off', 'Андрію');
  const leave = dayOffCopy('leave', 'Андрію');
  assert.match(off.title, /вихідний/i);
  assert.match(off.title, /Андрію/);
  assert.match(leave.title, /відпустц/i);
  assert.match(leave.lead, /відпоч/i);
  assert.equal(off.code, 'Х');
  assert.equal(leave.code, 'О');
  assert.notEqual(off.big, leave.big);
});

test('at least four real Vinnytsia places, the six agreed ones', () => {
  const names = VINNYTSIA_PLACES.map((place) => place.name).join(' | ');
  for (const part of ['Леонтовича', 'Садовського', 'Пирогова', 'Краєзнавчий', 'Кемпа', 'Roshen']) {
    assert.ok(names.includes(part), `missing ${part}`);
  }
  assert.ok(VINNYTSIA_PLACES.length >= 4);
  assert.ok(REST_TIPS.length >= 1);
});

test('no exact opening hours anywhere in the tips', () => {
  const text = JSON.stringify([VINNYTSIA_PLACES, REST_TIPS, placesFor(6), placesFor(12)]);
  assert.doesNotMatch(text, /\d{1,2}[:.]\d{2}/, 'no clock times');
  assert.doesNotMatch(text, /з \d|до \d|щодня|вихідний день/i, 'no opening schedules');
});

test('fountain season: spring to autumn (April–October), never shown as working November–March', () => {
  for (const month of [11, 12, 1, 2, 3]) assert.equal(fountainInSeason(month), false, `month ${month}`);
  for (const month of [4, 5, 6, 7, 8, 9, 10]) assert.equal(fountainInSeason(month), true, `month ${month}`);

  const roshen = (month: number) => placesFor(month).find((place) => place.name.includes('Roshen'))!;
  for (const month of [11, 12, 1, 2, 3]) {
    const place = roshen(month);
    assert.ok(place.season, 'seasonal badge present');
    assert.match(place.season!, /весн.+осен/i);
    assert.match(place.season!, /не працює/);
    assert.doesNotMatch(`${place.note} ${place.season}`, /працює з|діє зараз|сьогодні працює/);
  }
  const summer = roshen(7);
  assert.match(summer.season!, /весн.+осен/i);
  assert.doesNotMatch(summer.season!, /не працює/);
});

test('places only for the fountain carry a season; the list asks to check the schedule', () => {
  assert.equal(placesFor(12).filter((place) => place.season).length, 1);
  const home = readFileSync(HOME_PAGE, 'utf8');
  assert.match(home, /перевір/i);
});

test('Home uses the shared day-off helper', () => {
  const home = readFileSync(HOME_PAGE, 'utf8');
  assert.match(home, /from '\.\.\/lib\/dayOff'/);
  assert.match(home, /dayOffKind\(/);
});

test('Home says the schedule did not load instead of «no shift» when it failed', () => {
  const home = readFileSync(HOME_PAGE, 'utf8');
  assert.match(home, /Графік не завантажився/);
});
