import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { progressStore, QUEST_LESSON as LESSON, QUEST_PATH as PATH, QUEST_REVIEW as REVIEW } from '../dist/progress.js';

const p = () => progressStore.getState();
const noon = (day) => new Date(2026, 11, day, 12);
const finish = (lessonId, day, total = 3, epoch = p().questEpoch) =>
  p().completeLesson(lessonId, { total, firstTryCorrect: 0 }, noon(day), { unit: 'u1', epoch });
beforeEach(() => p().resetProgress());

test('answered lessons earn one local mark and first lesson advances path; skips and replay do not duplicate', () => {
  finish('u1l1', 14, 0);
  assert.equal(p().dailyQuest, undefined);
  finish('u1l2', 14);
  assert.deepEqual(p().dailyQuest, { day: '2026-12-14', bits: LESSON | PATH });
  const xp = {...p().xpByDay};
  p().recordQuest(REVIEW, p().questEpoch, noon(14));
  p().recordQuest(REVIEW, p().questEpoch, noon(14));
  assert.equal(p().dailyQuest.bits, 7);
  assert.deepEqual(p().xpByDay, xp);
  finish('u1l2', 15);
  assert.deepEqual(p().dailyQuest, { day: '2026-12-15', bits: LESSON });
  p().recordQuest(PATH, p().questEpoch, noon(14));
  assert.deepEqual(p().dailyQuest, { day: '2026-12-15', bits: LESSON });
});

test('sync updates alone are not task evidence, and a previous account cannot commit its old receipt', () => {
  const old = p().questEpoch;
  p().recordQuest(REVIEW, old, noon(14));
  progressStore.setState({ xpByDay: { '2026-12-14': 4 }, lessons: { 'u1l1': { times: 1, best: 1, at: noon(14).toISOString() } } });
  assert.equal(p().dailyQuest.bits, REVIEW);
  p().resetProgress();
  p().recordQuest(REVIEW, old, noon(14));
  finish('u1l1', 14, 3, old);
  assert.equal(p().dailyQuest, undefined);
  p().passTestOut('u1', noon(14));
  assert.equal(p().dailyQuest, undefined);
  finish('u1l2', 14);
  assert.equal(p().dailyQuest.bits, LESSON);
});
