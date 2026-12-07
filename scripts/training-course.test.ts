import test from 'node:test';
import assert from 'node:assert/strict';
import { COURSE, COURSE_LESSONS, ruleBlocks, ruleLessonId } from '../src/lib/trainingCourse.ts';

// Must match the check in supabase/migrations/20261207000000_training.sql and tiflis-training-api.
const SERVER_LESSON_ID = /^(?:[a-z0-9-]{1,40}|rule:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

test('every lesson id is unique and accepted by the server', () => {
  const ids = COURSE_LESSONS.map((lesson) => lesson.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, SERVER_LESSON_ID, id);
  assert.match(ruleLessonId('0f8fad5b-d9cb-469f-a165-70867728950e'), SERVER_LESSON_ID);
});

test('lessons have something to read and a check with one right answer', () => {
  for (const lesson of COURSE_LESSONS) {
    assert.ok(lesson.blocks.length > 0, lesson.id);
    assert.ok(lesson.quiz.length >= 2 && lesson.quiz.length <= 10, `${lesson.id}: 2–10 questions`);
    for (const question of lesson.quiz) {
      assert.ok(question.options.length >= 2 && question.options.length <= 5, question.q);
      assert.ok(Number.isInteger(question.answer) && question.answer >= 0 && question.answer < question.options.length, question.q);
      assert.equal(new Set(question.options).size, question.options.length, `${question.q}: duplicate option`);
    }
  }
});

test('the right answer is not always in the same place', () => {
  const positions = new Set(COURSE_LESSONS.flatMap((lesson) => lesson.quiz.map((question) => question.answer)));
  assert.ok(positions.size >= 2);
});

test('course covers service and table setting, Ukrainian text without placeholders', () => {
  assert.deepEqual(COURSE.map((module) => module.id), ['service', 'setting']);
  const text = JSON.stringify(COURSE);
  assert.doesNotMatch(text, /TODO|\{\w+\}|lorem/i);
  assert.doesNotMatch(text, /[ыэъё]/i, 'Russian letters');
});

test('rule text from the admin becomes paragraphs, lists, steps and tips', () => {
  const blocks = ruleBlocks('Приходимо за 15 хвилин.\nПереодягаємось.\n\n- Форма чиста\n- Бейдж на місці\n\n1. Перевір зону\n2. Доповідай адміну\n\n! Запізнення — штраф.');
  assert.deepEqual(blocks, [
    { kind: 'text', text: 'Приходимо за 15 хвилин. Переодягаємось.' },
    { kind: 'list', items: ['Форма чиста', 'Бейдж на місці'] },
    { kind: 'steps', items: ['Перевір зону', 'Доповідай адміну'] },
    { kind: 'tip', text: 'Запізнення — штраф.' },
  ]);
  assert.deepEqual(ruleBlocks('Вступ:\n- раз\n- два\nПісля.'), [
    { kind: 'text', text: 'Вступ:' },
    { kind: 'list', items: ['раз', 'два'] },
    { kind: 'text', text: 'Після.' },
  ]);
  assert.deepEqual(ruleBlocks('  \n\n '), []);
});
