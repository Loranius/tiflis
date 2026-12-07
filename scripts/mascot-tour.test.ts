import test from 'node:test';
import assert from 'node:assert/strict';
import { tourDoneKey, tourSteps } from '../src/components/mascot/tour.ts';

const TRAINEE = ['today', 'menu', 'training', 'staff', 'duties'];

test('trainee tour: greets by first name, covers Головна, Меню and Навчання, ends with the farewell', () => {
  const steps = tourSteps(TRAINEE, 'Марія Коваленко');
  assert.equal(steps[0]?.id, 'hello');
  assert.equal(steps[0]?.title, 'Привіт, Марія!');
  assert.equal(steps.at(-1)?.id, 'bye');
  const ids = steps.map((step) => step.id);
  for (const id of ['home', 'menu-tab', 'menu-guide', 'training-tab', 'training-course', 'training-menu', 'menu-how', 'staff-page', 'duties-page']) assert.ok(ids.includes(id), id);
});

test('steps for pages the person cannot open are left out', () => {
  const ids = tourSteps(TRAINEE, 'Марія').map((step) => step.id);
  assert.ok(!ids.includes('schedule-tab'));
  assert.ok(!tourSteps(['today', 'menu'], 'Марія').some((step) => step.id === 'staff-page'));
  assert.ok(tourSteps([...TRAINEE, 'schedule'], 'Марія').some((step) => step.id === 'schedule-tab'));
});

test('every step goes only to routes of pages the person has', () => {
  for (const pages of [TRAINEE, ['today', 'menu'], ['today']]) {
    for (const step of tourSteps(pages, 'Марія')) {
      assert.ok(pages.includes(step.route.slice(1)), `${step.id} → ${step.route}`);
    }
  }
});

test('no name: no dangling comma, no placeholder left anywhere', () => {
  const steps = tourSteps(TRAINEE, '  ');
  assert.equal(steps[0]?.title, 'Привіт!');
  for (const step of steps) assert.ok(!/\{[a-z]+\}/.test(step.title + step.text), step.id);
});

test('done flag is per account', () => {
  assert.notEqual(tourDoneKey('a'), tourDoneKey('b'));
});
