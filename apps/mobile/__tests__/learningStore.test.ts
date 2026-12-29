import { calculateSM2 } from '@vietlearning/shared';
import type * as LearningStoreModule from '../src/lesson/learningStore';
import { getCourse, TONES, type ExerciseRef } from '../src/lesson/contentData';
import { getContentVersion } from '../src/content/source';
import { startSession } from '../src/lesson/lessonSession';

let mockStorageData = new Map<string, string>();
let mockGetItemImpl: (key: string) => Promise<string | null> = async key =>
  mockStorageData.get(key) ?? null;
let mockSetItemImpl: (key: string, value: string) => Promise<void> = async (
  key,
  value,
) => {
  mockStorageData.set(key, value);
};

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: (key: string) => mockGetItemImpl(key),
    setItem: (key: string, value: string) => mockSetItemImpl(key, value),
    removeItem: async (key: string) => {
      mockStorageData.delete(key);
    },
  },
}));

const scope={ownerId:'11111111-1111-4111-8111-111111111111',kind:'account' as const,contentVersion:getContentVersion(),signal:new AbortController().signal,current:()=>true};
const STORAGE_KEY = 'cutit_rn_learning_v1';

function loadStore(): typeof LearningStoreModule {
  let mod!: typeof LearningStoreModule;
  jest.isolateModules(() => {
    mod = require('../src/lesson/learningStore') as typeof LearningStoreModule;
  });
  return mod;
}

async function flush() {
  await Promise.resolve();
  await new Promise<void>(resolve => setImmediate(() => resolve()));
  await Promise.resolve();
}

async function loadHydratedStore(
  saved?: Partial<LearningStoreModule.LearningState>,
): Promise<typeof LearningStoreModule> {
  if (saved !== undefined) {
    mockStorageData.set(STORAGE_KEY, JSON.stringify(saved));
  }
  const store = loadStore();
  // saveOnboarding/loadLessonDraft wait on hydrate()
  await store.loadLessonDraft('__bootstrap__');
  return store;
}

beforeEach(() => {
  const map = new Map<string, string>();
  mockStorageData = map;
  mockGetItemImpl = async key => map.get(key) ?? null;
  mockSetItemImpl = async (key, value) => {
    map.set(key, value);
  };
});

afterEach(async () => {
  // Drain queued async writes from the module's internal `writing` chain
  await flush();
});

describe('legacy daily lesson and quest evidence', () => {
  const score = { total: 2, firstTryCorrect: 2 };
  const lesson = { best: 1, times: 5, at: new Date(2026, 11, 26, 10).toISOString() };

  it('preserves actual migrated repeated daily counts and bit1 through hydration, same-owner update and reset', async () => {
    const store = await loadHydratedStore({
      lessonsDone: 5,
      lessons: { u1l1: lesson },
      lessonsByDay: { '2026-12-24': 2, '2026-12-26': 3 },
      lessonQuestDay: '2026-12-24',
      reviewedQuestDay: '2026-12-24',
      advancedQuestDay: '2026-12-24',
      xpByDay: { '2026-12-24': 30 },
    });
    expect(store.getLearningState().lessonsByDay).toEqual({ '2026-12-24': 2, '2026-12-26': 3 });
    expect(store.getLearningState().lessonQuestDay).toBe('2026-12-24');
    const hydrated = store.getLearningState();
    const weekly = store.weeklySummary({ activity: {}, lessonsByDay: hydrated.lessonsByDay!, knownAt: {}, xpByDay: {}, toneStats: {}, toneWeek: null }, new Date(2026, 11, 26, 12));
    expect(weekly.thisWeek.lessons).toBe(5);
    expect(store.lessonCountLabel(hydrated, weekly.thisWeek.lessons, weekly.weekStart)).toBe('5');
    let changes = 0;
    const unsubscribe = store.subscribeLearningChanges(() => { changes++; });
    // Applying another same-owner snapshot must not synthesize local completion events.
    await store.applySyncedLearningState(current => ({
      ...current,
      lessons: { ...current.lessons, 'u1l2': { best: 1, times: 9, at: lesson.at } },
    }));
    expect(changes).toBe(0);
    expect(store.getLearningState().lessonsByDay).toEqual({ '2026-12-24': 2, '2026-12-26': 3 });
    const date = new Date(2026, 11, 26, 12);
    store.completeLesson('u1l1', score, date);
    store.completeLesson('u1l1', { total: 0, firstTryCorrect: 0 }, date); // genuinely finished teaching-only lesson
    expect(store.getLearningState().lessonsByDay).toEqual({ '2026-12-24': 2, '2026-12-26': 5 });
    expect(store.getLearningState().xpByDay['2026-12-26']).toBe(25);
    expect(store.getLearningState().lessonQuestDay).toBe('2026-12-24');
    expect(changes).toBe(2);
    unsubscribe();
    await flush();
    const reloaded = await loadHydratedStore();
    expect(reloaded.getLearningState().lessonsByDay).toEqual({ '2026-12-24': 2, '2026-12-26': 5 });
    expect(reloaded.getLearningState().lessonQuestDay).toBe('2026-12-24');
    await reloaded.resetLearningState();
    expect(reloaded.getLearningState().lessonsByDay).toEqual({});
    expect(reloaded.getLearningState().lessonsByDaySince).toBeUndefined();
    expect(reloaded.getLearningState().lessonQuestDay).toBeUndefined();
    expect(reloaded.getLearningState().xpByDay).toEqual({});
  });

  it('old RN record missing a daily ledger stays unknown instead of inventing times from the last completion', async () => {
    const store = await loadHydratedStore({ lessonsDone: 5, lessons: { u1l1: lesson } });
    expect(store.getLearningState().lessonsByDay).toBeUndefined();
    expect(store.getLearningState().lessons.u1l1.times).toBe(5);
    expect(store.lessonCountLabel(store.getLearningState(), 0, '2026-12-21')).toBe('—');
    expect(store.getLearningState().lessonQuestDay).toBeUndefined();
    store.completeLesson('u1l1', score, new Date(2026, 11, 26, 12));
    expect(store.getLearningState().lessonsByDay).toEqual({ '2026-12-26': 1 });
    expect(store.getLearningState().lessonsByDaySince).toBe('2026-12-26');
    expect(store.lessonCountLabel(store.getLearningState(), 1, '2026-12-21')).toBe('≥1');
    expect(store.lessonCountLabel(store.getLearningState(), 0, '2026-12-14')).toBe('—');
    expect(store.lessonCountLabel(store.getLearningState(), 1, '2026-12-26')).toBe('≥1');
    expect(store.lessonCountLabel(store.getLearningState(), 0, '2026-12-27')).toBe('0');
    await flush();
    const reloaded = await loadHydratedStore();
    expect(reloaded.getLearningState().lessonsByDaySince).toBe('2026-12-26');
    expect(reloaded.getLearningState().lessons.u1l1.times).toBe(6);
  });

  it('normalizes invalid daily entries, retains only the latest 70 actual date counts and increments without reconstruction', async () => {
    const formatDay = loadStore().dayKey;
    const ledger: Record<string, unknown> = Object.fromEntries(Array.from({ length: 71 }, (_, i) => [
      formatDay(new Date(2026, 0, 1 + i, 12)), i + 1,
    ]));
    ledger.invalid = 10;
    ledger['2026-02-30'] = 8;
    ledger['2026-12-20'] = -1;
    ledger['2026-12-21'] = 1.5;
    const store = await loadHydratedStore({ lessonsDone: 71, lessonsByDay: ledger as Record<string, number> });
    const days = store.getLearningState().lessonsByDay!;
    expect(Object.keys(days)).toHaveLength(70);
    expect(days['2026-01-01']).toBeUndefined();
    expect(days['2026-01-02']).toBe(2);
    expect(days.invalid).toBeUndefined();
    expect(days['2026-02-30']).toBeUndefined();
    expect(days['2026-12-20']).toBeUndefined();
    expect(days['2026-12-21']).toBeUndefined();
    store.completeLesson('u1l1', score, new Date(2026, 3, 15, 12));
    expect(Object.keys(store.getLearningState().lessonsByDay!)).toHaveLength(70);
    expect(store.getLearningState().lessonsByDay!['2026-01-02']).toBeUndefined();
    expect(store.getLearningState().lessonsByDay!['2026-04-15']).toBe(1);
  });

  it('quest lesson and path bits require an eligible reviewed non-intro ordinary completion with actual scored items', async () => {
    const store = await loadHydratedStore();
    const unit = getCourse().units.find(u => u.reviewed && u.group !== 'intro' && u.lessons.some(l => !l.roleplay))!;
    const ordinary = unit.lessons.find(l => !l.roleplay)!;
    const day = new Date(2026, 11, 26, 12);
    store.completeLesson('u1l1', score, day);
    expect(store.getLearningState().lessonQuestDay).toBeUndefined();
    store.completeLesson(ordinary.id, { total: 0, firstTryCorrect: 0 }, day, { unitId: unit.id });
    expect(store.getLearningState().lessonQuestDay).toBeUndefined();
    store.completeLesson(ordinary.id, score, day, { unitId: 'not-this-unit' });
    expect(store.getLearningState().lessonQuestDay).toBeUndefined();
    store.completeLesson(ordinary.id, score, day, { unitId: unit.id });
    expect(store.getLearningState().lessonQuestDay).toBe('2026-12-26');
    // A repeat does not fabricate the path-advance bit.
    expect(store.getLearningState().advancedQuestDay).toBeUndefined();
    const next = unit.lessons.find(l => !l.roleplay && l.id !== ordinary.id && l.id !== 'u1l1');
    expect(next).toBeDefined();
    store.completeLesson(next!.id, score, new Date(2026, 11, 27, 12), { unitId: unit.id });
    expect(store.getLearningState().advancedQuestDay).toBe('2026-12-27');
    store.completeLesson(ordinary.id, score, new Date(2026, 11, 25, 12), { unitId: unit.id });
    expect(store.getLearningState().lessonQuestDay).toBe('2026-12-27');
  });
});

describe('learningStore – pure helpers vs web gamification/state', () => {
  it('dayKey formats local YYYY-MM-DD with zero padding', () => {
    const store = loadStore();
    expect(store.dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(store.dayKey(new Date(2026, 11, 26, 0, 0))).toBe('2026-12-26');
  });

  it('lessonXp matches web gamification.ts rules', () => {
    const store = loadStore();
    expect(store.lessonXp({ total: 0, firstTryCorrect: 0 })).toBe(0);
    expect(store.lessonXp({ total: -2, firstTryCorrect: 0 })).toBe(0);
    expect(store.lessonXp({ total: 10, firstTryCorrect: 0 })).toBe(10);
    expect(store.lessonXp({ total: 10, firstTryCorrect: 5 })).toBe(15);
    expect(store.lessonXp({ total: 3, firstTryCorrect: 2 })).toBe(17);
    expect(store.lessonXp({ total: 4, firstTryCorrect: 4 })).toBe(25);
    // Clamps ratio into [0, 1]
    expect(store.lessonXp({ total: 4, firstTryCorrect: 10 })).toBe(25);
    expect(store.lessonXp({ total: 4, firstTryCorrect: -3 })).toBe(10);
  });

  it('reviewXp matches web gamification.ts (1 XP per remembered card, floored, >= 0)', () => {
    const store = loadStore();
    expect(store.reviewXp(0)).toBe(0);
    expect(store.reviewXp(-4)).toBe(0);
    expect(store.reviewXp(3.9)).toBe(3);
    expect(store.reviewXp(7)).toBe(7);
  });

  it('getTotalXp sums only finite positive day values', () => {
    const store = loadStore();
    expect(store.getTotalXp({})).toBe(0);
    expect(
      store.getTotalXp({
        '2026-12-24': 15,
        '2026-12-25': 25,
        '2026-12-26': -5,
        bad: Number.NaN,
        inf: Number.POSITIVE_INFINITY,
      }),
    ).toBe(40);
  });

  it('getCurrentStreak counts consecutive XP days ending today or yesterday', () => {
    const store = loadStore();
    const today = new Date(2026, 11, 26, 12, 0);
    expect(store.getCurrentStreak({}, today)).toBe(0);
    expect(store.getCurrentStreak({ '2026-12-26': 10 }, today)).toBe(1);
    expect(
      store.getCurrentStreak(
        { '2026-12-24': 5, '2026-12-25': 10, '2026-12-26': 20 },
        today,
      ),
    ).toBe(3);
    // Today has 0 XP: still keeps streak ending yesterday
    expect(
      store.getCurrentStreak({ '2026-12-24': 5, '2026-12-25': 10 }, today),
    ).toBe(2);
    // Missed yesterday breaks streak
    expect(store.getCurrentStreak({ '2026-12-24': 10 }, today)).toBe(0);
    // Crosses month boundary
    expect(
      store.getCurrentStreak(
        { '2026-11-30': 10, '2026-12-01': 10 },
        new Date(2026, 11, 1, 9, 0),
      ),
    ).toBe(2);
  });

  it('getDueCards returns cards due at or before now, sorted oldest due first', () => {
    const store = loadStore();
    const now = new Date('2026-12-26T10:00:00.000Z');
    const due = store.getDueCards(
      {
        future: {
          itemRef: 'future',
          front: 'c',
          back: 'C',
          source: 'meaning',
          ease: 250,
          intervalDays: 1,
          repetitions: 1,
          dueAt: '2026-12-26T10:00:01.000Z',
        },
        nowCard: {
          itemRef: 'nowCard',
          front: 'b',
          back: 'B',
          source: 'meaning',
          ease: 250,
          intervalDays: 0,
          repetitions: 0,
          dueAt: '2026-12-26T10:00:00.000Z',
        },
        older: {
          itemRef: 'older',
          front: 'a',
          back: 'A',
          source: 'meaning',
          ease: 250,
          intervalDays: 0,
          repetitions: 0,
          dueAt: '2026-12-25T10:00:00.000Z',
        },
      },
      now,
    );
    expect(due.map(c => c.itemRef)).toEqual(['older', 'nowCard']);
  });

  it('getWeakestTone ignores zero-count entries and picks lowest average', () => {
    const store = loadStore();
    expect(store.getWeakestTone({})).toBeNull();
    expect(store.getWeakestTone({ ngang: { n: 0, sum: 0 } })).toBeNull();
    expect(
      store.getWeakestTone({
        ngang: { n: 2, sum: 160 }, // 80
        hoi: { n: 3, sum: 180 }, // 60
        sac: { n: 1, sum: 90 }, // 90
      }),
    ).toBe('hoi');
  });
});

describe('learningStore – sessions, XP, freezes, drafts, testOut', () => {
  it('completeLesson updates records, adds XP, removes draft, awards freezes capped at 2', async () => {
    const store = await loadHydratedStore();
    const refs: ExerciseRef[] = [{ type: 'meaning', word: 'w1', dir: 'vi-en' }];
    let notifications = 0;
    const unsubscribe = store.subscribeLearningChanges(() => {
      notifications += 1;
    });
    store.saveLessonDraft('u1l1', startSession(refs),scope);
    unsubscribe();
    expect(notifications).toBe(1);
    expect(await store.loadLessonDraft('u1l1',scope)).toBeDefined();

    const t1 = new Date(2026, 11, 26, 10, 0);
    const first = store.completeLesson('u1l1', { total: 4, firstTryCorrect: 2 }, t1,undefined,scope);
    expect(first).toEqual({ xp: 15, freezeEarned: false });
    expect(store.getLearningState().lessons.u1l1).toEqual({
      best: 0.5,
      times: 1,
      at: t1.toISOString(),
    });
    expect(store.getOwnedLessonDrafts(scope).u1l1).toBeUndefined();

    // Replaying same lesson keeps highest best accuracy and increments times
    store.completeLesson('u1l1', { total: 4, firstTryCorrect: 4 }, t1);
    store.completeLesson('u1l1', { total: 4, firstTryCorrect: 1 }, t1);
    expect(store.getLearningState().lessons.u1l1.best).toBe(1);
    expect(store.getLearningState().lessons.u1l1.times).toBe(3);

    // 4th lesson: still 0 freezes; 5th lesson earns 1st freeze
    expect(
      store.completeLesson('u1l2', { total: 2, firstTryCorrect: 2 }, t1)
        .freezeEarned,
    ).toBe(false);
    expect(
      store.completeLesson('u1l3', { total: 2, firstTryCorrect: 2 }, t1)
        .freezeEarned,
    ).toBe(true);
    expect(store.getLearningState().freezes).toBe(1);

    // 10th lesson earns 2nd freeze; 15th lesson stays capped at MAX_FREEZES = 2
    for (let i = 6; i <= 9; i++) {
      store.completeLesson(`u1l${i}`, { total: 1, firstTryCorrect: 1 }, t1);
    }
    expect(
      store.completeLesson('u1l10', { total: 1, firstTryCorrect: 1 }, t1)
        .freezeEarned,
    ).toBe(true);
    expect(store.getLearningState().freezes).toBe(2);

    for (let i = 11; i <= 15; i++) {
      const r = store.completeLesson(
        `u1l${i}`,
        { total: 1, firstTryCorrect: 1 },
        t1,
      );
      expect(r.freezeEarned).toBe(false);
    }
    expect(store.getLearningState().freezes).toBe(2);
    expect(store.getLearningState().lessonsDone).toBe(15);

    // Wait for AsyncStorage write chain and verify reload
    await flush();
    const reloaded = await loadHydratedStore();
    expect(reloaded.getLearningState().lessonsDone).toBe(15);
    expect(reloaded.getLearningState().freezes).toBe(2);
    expect(reloaded.getLearningState().lessons.u1l1.best).toBe(1);
  });

  it('finishTestOut awards 30 XP only on first pass and clears draft', async () => {
    const store = await loadHydratedStore();
    const now = new Date(2026, 11, 26, 15, 0);
    const refs: ExerciseRef[] = [{ type: 'meaning', word: 'w1', dir: 'vi-en' }];
    store.saveLessonDraft('kiem-tra:u1', startSession(refs, 0),scope);

    expect(store.finishTestOut('u1', false, now,scope)).toBe(0);
    expect(store.getOwnedLessonDrafts(scope)['kiem-tra:u1']).toBeUndefined();
    expect(store.getLearningState().testedOut.u1).toBeUndefined();

    expect(store.finishTestOut('u1', true, now)).toBe(30);
    expect(store.getLearningState().testedOut.u1).toBe(now.toISOString());
    expect(store.getLearningState().xpByDay[store.dayKey(now)]).toBe(30);
    expect(store.getLearningState().badges).toContain('testout');
    expect(store.getLearningState().badges).toContain('unit:u1');

    // Second pass on same unit gives 0 XP (matches web EarnedMoment.finishTestOut)
    expect(store.finishTestOut('u1', true, now)).toBe(0);
    expect(store.getLearningState().xpByDay[store.dayKey(now)]).toBe(30);
  });

  it('addXp ignores non-positive/non-finite amounts, rounds decimals, and accumulates', async () => {
    const store = await loadHydratedStore();
    const now = new Date(2026, 11, 26, 11, 0);
    store.addXp(0, now);
    store.addXp(-10, now);
    store.addXp(Number.NaN, now);
    store.addXp(Number.POSITIVE_INFINITY, now);
    expect(store.getLearningState().xpByDay).toEqual({});

    store.addXp(5.4, now);
    store.addXp(11.6, now);
    expect(store.getLearningState().xpByDay['2026-12-26']).toBe(17);
  });

  it('addStudySeconds and completeReviewQuest persist properly', async () => {
    const store = await loadHydratedStore();
    store.addStudySeconds(30, '2026-12-26');
    store.addStudySeconds(45, '2026-12-26');
    store.completeReviewQuest('2026-12-26');
    expect(store.getLearningState().studySecondsByDay['2026-12-26']).toBe(75);
    expect(store.getLearningState().reviewedQuestDay).toBe('2026-12-26');
  });

  it('saveOnboarding persists preferences across reload', async () => {
    const store = await loadHydratedStore();
    await store.saveOnboarding({
      goal: 'travel',
      nativeLang: 'en',
      dialect: 'south',
      level: 1,
      skipIntro: false,
    });
    const reloaded = await loadHydratedStore();
    expect(reloaded.getLearningState().onboarding).toEqual({
      goal: 'travel',
      nativeLang: 'en',
      dialect: 'south',
      level: 1,
      skipIntro: false,
    });
  });

  it('applies streak freezes for missed days when sufficient and preserves streak', async () => {
    const store = await loadHydratedStore();
    const day1 = new Date(2026, 11, 24, 12, 0);
    for (let i = 1; i <= 5; i++) {
      store.completeLesson(`l${i}`, { total: 1, firstTryCorrect: 1 }, day1);
    }
    expect(store.getLearningState().freezes).toBe(1);

    // Missed 2026-12-25; settleFreezes on 2026-12-26 spends 1 freeze
    const today = new Date(2026, 11, 26, 12, 0);
    expect(store.settleFreezes(today)).toBe(1);
    expect(store.getLearningState().freezes).toBe(0);
    expect(store.getLearningState().frozenDays).toEqual(['2026-12-25']);
    expect(
      store.getCurrentStreak(
        store.getLearningState().xpByDay,
        today,
        store.getLearningState().frozenDays,
      ),
    ).toBe(2);
    expect(
      store.streakWithFreezes(
        store.getLearningState().xpByDay,
        store.getLearningState().frozenDays,
        today,
      ),
    ).toBe(2);

    // Idempotent when called again on same day
    expect(store.settleFreezes(today)).toBe(0);

    // Gap longer than available freezes does not consume freezes
    expect(
      store.applyStreakFreezes(
        { learned: { '2026-12-20': 1 }, frozenDays: [], freezes: 1 },
        new Date(2026, 11, 26, 12, 0),
      ),
    ).toEqual({ frozenDays: [], freezes: 1, used: 0 });
  });
});

describe('learningStore – SM-2 cards, mistakes, toneStats, recordLearningAttempt', () => {
  it('addCard initializes SM-2 defaults and ignores duplicates; reviewCard matches calculateSM2', async () => {
    const store = await loadHydratedStore();
    store.addCard({
      itemRef: 'path:meaning:w1:vi-en',
      front: 'xin chào',
      back: 'hello',
      source: 'meaning',
    });
    const initial = store.getLearningState().srs['path:meaning:w1:vi-en'];
    expect(initial).toMatchObject({
      ease: 250,
      intervalDays: 0,
      repetitions: 0,
      front: 'xin chào',
      back: 'hello',
      source: 'meaning',
    });

    // Duplicate addCard is ignored
    store.addCard({
      itemRef: 'path:meaning:w1:vi-en',
      front: 'OTHER',
      back: 'OTHER',
      source: 'drill',
    });
    expect(store.getLearningState().srs['path:meaning:w1:vi-en'].front).toBe(
      'xin chào',
    );

    // Unknown card review is a no-op
    store.reviewCard('missing', 5, new Date('2026-12-26T00:00:00.000Z'));
    expect(store.getLearningState().srs.missing).toBeUndefined();

    // Verify exact parity with calculateSM2 for q=5, q=5, q=5, then q=1 (reset)
    let expectedEase = 250;
    let expectedInterval = 0;
    let expectedReps = 0;
    const steps = [
      { q: 5, now: new Date('2026-12-26T08:00:00.000Z') },
      { q: 5, now: new Date('2026-12-27T08:00:00.000Z') },
      { q: 5, now: new Date('2027-01-02T08:00:00.000Z') },
      { q: 1, now: new Date('2027-01-20T08:00:00.000Z') },
    ];
    for (const step of steps) {
      store.reviewCard('path:meaning:w1:vi-en', step.q, step.now);
      const expected = calculateSM2(
        expectedEase,
        expectedInterval,
        expectedReps,
        step.q,
        step.now,
      );
      expectedEase = expected.ease;
      expectedInterval = expected.intervalDays;
      expectedReps = expected.repetitions;
      const actual = store.getLearningState().srs['path:meaning:w1:vi-en'];
      expect(actual.ease).toBe(expected.ease);
      expect(actual.intervalDays).toBe(expected.intervalDays);
      expect(actual.repetitions).toBe(expected.repetitions);
      expect(actual.dueAt).toBe(expected.dueAt.toISOString());
    }
  });

  it('recordMistake caps at 30 and clearMistake removes matching key', async () => {
    const store = await loadHydratedStore();
    for (let i = 1; i <= 35; i++) {
      store.recordMistake(`meaning:w${i}:vi-en`);
    }
    const list = store.getLearningState().mistakes;
    expect(list).toHaveLength(30);
    expect(list[0].key).toBe('meaning:w6:vi-en');
    expect(list[29].key).toBe('meaning:w35:vi-en');

    // Deduplicates existing key and moves it to the end (matches web progress.ts)
    store.recordMistake('meaning:w10:vi-en');
    const deduped = store.getLearningState().mistakes;
    expect(deduped).toHaveLength(30);
    expect(deduped.filter(m => m.key === 'meaning:w10:vi-en')).toHaveLength(1);
    expect(deduped[29].key).toBe('meaning:w10:vi-en');

    store.clearMistake('meaning:w10:vi-en');
    expect(
      store.getLearningState().mistakes.filter(m => m.key === 'meaning:w10:vi-en'),
    ).toHaveLength(0);
  });

  it('recordLearningAttempt creates SM-2 card only on wrong answer, updates existing card, deduplicates mistake, rounds tone, caps attempts at 1000', async () => {
    const store = await loadHydratedStore();

    // First correct answer: no SRS card created
    store.recordLearningAttempt({
      skill: 'meaning',
      itemRef: 'path:meaning:w1:vi-en',
      mistakeKey: 'meaning:w1:vi-en',
      front: 'xin chào',
      back: 'hello',
      correct: true,
      quality: 5,
    });
    expect(store.getLearningState().srs['path:meaning:w1:vi-en']).toBeUndefined();
    expect(store.getLearningState().attempts).toHaveLength(1);

    // Wrong answer: creates card, runs SM-2 (q=1 -> interval 1, reps 0, ease 196), adds mistake
    store.recordLearningAttempt({
      skill: 'meaning',
      itemRef: 'path:meaning:w2:vi-en',
      mistakeKey: 'meaning:w2:vi-en',
      front: 'cảm ơn',
      back: 'thank you',
      correct: false,
      quality: 1,
    });
    const created = store.getLearningState().srs['path:meaning:w2:vi-en'];
    expect(created).toBeDefined();
    expect(created.intervalDays).toBe(1);
    expect(created.repetitions).toBe(0);
    expect(created.ease).toBe(196);
    expect(store.getLearningState().mistakes.map(m => m.key)).toEqual([
      'meaning:w2:vi-en',
    ]);

    // Wrong answer again on same mistakeKey: deduplicated in recordLearningAttempt
    store.recordLearningAttempt({
      skill: 'meaning',
      itemRef: 'path:meaning:w2:vi-en',
      mistakeKey: 'meaning:w2:vi-en',
      front: 'cảm ơn',
      back: 'thank you',
      correct: false,
      quality: 1,
    });
    expect(store.getLearningState().mistakes.map(m => m.key)).toEqual([
      'meaning:w2:vi-en',
    ]);

    // Correct answer on existing card: updates SM-2 (reps 0 -> 1), clears mistake, records tone stat
    store.recordLearningAttempt({
      skill: 'tone',
      itemRef: 'path:meaning:w2:vi-en',
      mistakeKey: 'meaning:w2:vi-en',
      front: 'cảm ơn',
      back: 'thank you',
      correct: true,
      quality: 4,
      tone: 'hoi',
      score: 87.6,
    });
    expect(
      store.getLearningState().srs['path:meaning:w2:vi-en'].repetitions,
    ).toBe(1);
    expect(store.getLearningState().mistakes).toEqual([]);
    expect(store.getLearningState().toneStats.hoi).toEqual({ n: 1, sum: 88 });

    store.recordTone('hoi', 70.4);
    expect(store.getLearningState().toneStats.hoi).toEqual({ n: 2, sum: 158 });

    // Attempts cap at MAX_ATTEMPTS = 1000 (matches web learnerStore)
    for (let i = 0; i < 1005; i++) {
      store.recordLearningAttempt({
        skill: 'meaning',
        itemRef: 'path:meaning:w1:vi-en',
        front: 'a',
        back: 'b',
        correct: true,
        quality: 5,
      });
    }
    expect(store.getLearningState().attempts).toHaveLength(1000);
  });

  it('queues all writes made before hydration finishes so loaded state is never overwritten and timestamps are preserved', async () => {
    let releaseRead!: (value: string | null) => void;
    mockGetItemImpl = () =>
      new Promise<string | null>(resolve => {
        releaseRead = resolve;
      });
    const store = loadStore();
    const tCall = new Date('2026-12-26T09:15:00.000Z');
    const draft = startSession([{ type: 'meaning', word: 'w1', dir: 'vi-en' }]);

    store.addXp(10.6, tCall);
    store.addStudySeconds(40, '2026-12-26');
    store.completeLesson('u1l5', { total: 2, firstTryCorrect: 2 }, tCall);
    store.finishTestOut('u2', true, tCall);
    store.recordMistake('meaning:w3:vi-en', tCall);
    store.recordTone('sac', 82.6);
    store.addCard(
      { itemRef: 'c-pre', front: 'bạn', back: 'friend', source: 'meaning' },
      tCall,
    );
    store.reviewCard('c-pre', 5, tCall);
    store.saveLessonDraft('u1l6', draft,scope);
    store.completeReviewQuest('2026-12-26');
    store.recordLearningAttempt(
      {
        skill: 'meaning',
        itemRef: 'path:meaning:w2:vi-en',
        mistakeKey: 'meaning:w2:vi-en',
        front: 'cảm ơn',
        back: 'thank you',
        correct: false,
        quality: 1,
      },
      tCall,
    );
    // Not applied synchronously before hydration finishes
    expect(store.getLearningState().attempts).toHaveLength(0);
    expect(store.getLearningState().lessonsDone).toBe(0);

    releaseRead(
      JSON.stringify({
        xpByDay: { '2026-12-25': 20 },
        studySecondsByDay: { '2026-12-25': 120 },
        lessonsDone: 4,
        freezes: 0,
        frozenDays: ['2026-12-23'],
        lessons: { u1l1: { best: 1, times: 1, at: '2026-12-25T10:00:00.000Z' } },
      }),
    );
    await flush();

    const s = store.getLearningState();
    // Loaded data preserved
    expect(s.xpByDay['2026-12-25']).toBe(20);
    expect(s.studySecondsByDay['2026-12-25']).toBe(120);
    expect(s.lessons.u1l1).toBeDefined();
    expect(s.frozenDays).toEqual(['2026-12-23']);
    // Pre-hydrate mutations applied on top in FIFO order
    expect(s.lessonsDone).toBe(5);
    expect(s.freezes).toBe(1);
    expect(s.lessons.u1l5).toBeDefined();
    expect(s.testedOut.u2).toBe(tCall.toISOString());
    expect(s.xpByDay['2026-12-26']).toBe(11 + 25 + 30);
    expect(s.studySecondsByDay['2026-12-26']).toBe(40);
    expect(s.mistakes.map(m => m.key)).toEqual([
      'meaning:w3:vi-en',
      'meaning:w2:vi-en',
    ]);
    expect(s.toneStats.sac).toEqual({ n: 1, sum: 83 });
    expect(s.srs['c-pre'].repetitions).toBe(1);
    expect(store.getOwnedLessonDrafts(scope).u1l6).toBeDefined();
    expect(s.drafts).toEqual({});
    expect(s.reviewedQuestDay).toBe('2026-12-26');
    expect(s.attempts).toHaveLength(1);
    expect(s.attempts[0].at).toBe(tCall.toISOString());
    expect(s.srs['path:meaning:w2:vi-en'].dueAt).toBeDefined();

    // Persisted merged snapshot to AsyncStorage
    const saved = JSON.parse(mockStorageData.get(STORAGE_KEY)!) as LearningStoreModule.LearningState;
    expect(saved.lessonsDone).toBe(5);
    expect(saved.xpByDay['2026-12-25']).toBe(20);
  });

  it('hydrate truncates oversized mistakes/attempts, clamps freezes/lessonsDone, filters invalid entries, and recovers from corrupt JSON', async () => {
    mockStorageData.set(
      STORAGE_KEY,
      JSON.stringify({
        freezes: 9,
        lessonsDone: -3,
        xpByDay: { '2026-12-25': 15, bad: 'nope', nan: null },
        frozenDays: ['2026-12-24', 123],
        mistakes: [
          null,
          { wrong: true },
          ...Array.from({ length: 40 }, (_, i) => ({
            key: `m${i}`,
            at: '2026-12-26T00:00:00.000Z',
          })),
        ],
        attempts: Array.from({ length: 1020 }, (_, i) => ({
          skill: 'meaning',
          itemRef: `r${i}`,
          correct: true,
          at: '2026-12-26T00:00:00.000Z',
        })),
      }),
    );
    const store = loadStore();
    await store.loadLessonDraft('__bootstrap__');
    expect(store.getLearningState().freezes).toBe(2);
    expect(store.getLearningState().lessonsDone).toBe(0);
    expect(store.getLearningState().xpByDay).toEqual({ '2026-12-25': 15 });
    expect(store.getLearningState().frozenDays).toEqual(['2026-12-24']);
    expect(store.getLearningState().mistakes).toHaveLength(30);
    expect(store.getLearningState().attempts).toHaveLength(1000);

    mockStorageData.set(STORAGE_KEY, '{not valid json');
    const broken = loadStore();
    await broken.loadLessonDraft('x');
    expect(broken.getLearningState().lessonsDone).toBe(0);
    expect(broken.getLearningState().srs).toEqual({});
  });
});

describe('learningStore – badges (matching packages/state/src/badges.ts)', () => {
  it('awards cards25, tones80, roleplay, and unit badges when thresholds are met', async () => {
    const store = await loadHydratedStore();
    for (let i = 0; i < 25; i++) {
      store.addCard({
        itemRef: `c${i}`,
        front: `f${i}`,
        back: `b${i}`,
        source: 'meaning',
      });
    }
    // Push all 25 cards to intervalDays >= 21 via SM-2 reviews (1 -> 6 -> 16 -> 42)
    for (let i = 0; i < 25; i++) {
      let now = new Date('2026-01-01T00:00:00.000Z');
      for (let step = 0; step < 4; step++) {
        store.reviewCard(`c${i}`, 5, now);
        now = new Date(now.getTime() + 86_400_000 * 30);
      }
    }
    expect(store.getLearningState().badges).toContain('cards25');
    expect(store.getLearningState().badges).not.toContain('cards100');

    for (const tone of TONES) {
      store.recordTone(tone.id, 80);
      store.recordTone(tone.id, 80);
      store.recordTone(tone.id, 80);
    }
    expect(store.getLearningState().badges).toContain('tones80');

    const unit1 = getCourse().units.find(u => u.id === 'u1')!;
    const roleplayLesson = unit1.lessons.find(l => Boolean(l.roleplay))!;
    // 60% roleplay pass threshold
    store.completeLesson(roleplayLesson.id, { total: 5, firstTryCorrect: 3 });
    expect(store.getLearningState().badges).toContain('roleplay');

    for (const lesson of unit1.lessons.filter(l => !l.roleplay)) {
      store.completeLesson(lesson.id, { total: 1, firstTryCorrect: 1 });
    }
    expect(store.getLearningState().badges).toContain('unit:u1');
    expect(store.getLearningState().badgeMeta['unit:u1'].seen).toBe(false);
    expect(store.getUnseenBadges(store.getLearningState())).toEqual(
      expect.arrayContaining(['cards25', 'tones80', 'roleplay', 'unit:u1']),
    );

    store.markBadgesSeen(['cards25']);
    expect(store.getLearningState().badgeMeta.cards25.seen).toBe(true);
    expect(store.getLearningState().badgeMeta.tones80.seen).toBe(false);

    store.markBadgesSeen();
    expect(store.getUnseenBadges(store.getLearningState())).toEqual([]);
  });

  it('tracks knownAt, toneWeek, weeklySummary, and keeps legacy saved data compatible', async () => {
    const monday = new Date(2026, 11, 21, 9, 0);
    const wednesday = new Date(2026, 11, 23, 12, 0);
    const nextMonday = new Date(2026, 11, 28, 10, 0);

    // Legacy snapshot: string[] badges (no badgeMeta), SRS card already >= 6 days (no knownAt), toneStats (no toneWeek)
    const legacyCard = {
      itemRef: 'legacy-1',
      front: 'chào',
      back: 'hi',
      source: 'meaning',
      ease: 250,
      intervalDays: 6,
      repetitions: 2,
      dueAt: new Date(2026, 11, 20, 10, 0).toISOString(),
    };
    const store = await loadHydratedStore({
      badges: ['unit:u1'],
      srs: { 'legacy-1': legacyCard },
      toneStats: { hoi: { n: 2, sum: 120 }, sac: { n: 2, sum: 160 } },
    });

    // Legacy badge marked seen to avoid re-announcing on upgrade
    expect(store.getLearningState().badgeMeta['unit:u1'].seen).toBe(true);
    expect(store.getUnseenBadges(store.getLearningState())).toEqual([]);
    // Legacy card backfilled into knownAt (due 2026-12-20 minus 6 days = 2026-12-14)
    expect(store.getLearningState().knownAt['legacy-1']).toBe('2026-12-14');

    // First tone score in this week snapshots base before adding
    store.recordTone('hoi', 90, monday);
    expect(store.getLearningState().toneWeek).toEqual({
      week: '2026-12-21',
      base: { hoi: { n: 2, sum: 120 }, sac: { n: 2, sum: 160 } },
    });
    // Record improved tone via recordLearningAttempt in same week (base stays unchanged)
    store.recordLearningAttempt(
      {
        skill: 'tone',
        itemRef: 't1',
        front: 'mả',
        back: 'tomb',
        correct: true,
        quality: 5,
        tone: 'hoi',
        score: 80,
      },
      wednesday,
    );
    expect(store.getLearningState().toneWeek?.week).toBe('2026-12-21');
    expect(store.getLearningState().toneWeek?.base.hoi).toEqual({ n: 2, sum: 120 });

    // Review a card to interval >= 6 days: knownAt recorded once and kept on later review
    store.addCard(
      { itemRef: 'w-new', front: 'bạn', back: 'friend', source: 'meaning' },
      monday,
    );
    store.reviewCard('w-new', 5, new Date(2026, 11, 21, 10, 0)); // interval 1
    expect(store.getLearningState().knownAt['w-new']).toBeUndefined();
    store.reviewCard('w-new', 5, wednesday); // interval 6 -> known day 2026-12-23
    expect(store.getLearningState().knownAt['w-new']).toBe('2026-12-23');
    store.reviewCard('w-new', 5, new Date(2026, 11, 29, 10, 0)); // interval 15
    expect(store.getLearningState().knownAt['w-new']).toBe('2026-12-23');

    const s = store.getLearningState();
    const summary = store.weeklySummary(
      {
        activity: { '2026-12-22': 150 },
        lessonsByDay: { '2026-12-22': 2 },
        knownAt: s.knownAt,
        xpByDay: {},
        toneStats: s.toneStats,
        toneWeek: s.toneWeek,
      },
      wednesday,
    );
    expect(summary.weekStart).toBe('2026-12-21');
    expect(summary.thisWeek).toEqual({ minutes: 3, lessons: 2, words: 1, xp: 0 });
    expect(summary.lastWeek).toEqual({ minutes: 0, lessons: 0, words: 1, xp: 0 });
    expect(summary.hasLastWeek).toBe(true);
    // hoi base avg 60, this week (90+80)/2 = 85 -> delta +25
    expect(summary.bestTone).toEqual({ tone: 'hoi', avg: 85, delta: 25 });

    // Next week rolls over toneWeek base to accumulated stats
    store.recordTone('sac', 88, nextMonday);
    expect(store.getLearningState().toneWeek?.week).toBe('2026-12-28');
    expect(store.getLearningState().toneWeek?.base.hoi).toEqual({ n: 4, sum: 290 });

    // Persisted knownAt, toneWeek, badgeMeta survive reload
    await flush();
    const reloaded = await loadHydratedStore();
    expect(reloaded.getLearningState().knownAt['w-new']).toBe('2026-12-23');
    expect(reloaded.getLearningState().toneWeek?.week).toBe('2026-12-28');
    expect(reloaded.getLearningState().badgeMeta['unit:u1'].seen).toBe(true);

    // Web-style badge map in saved storage is also supported
    mockStorageData.set(
      STORAGE_KEY,
      JSON.stringify({
        badges: {
          testout: { at: '2026-12-20T00:00:00.000Z', seen: false },
        },
      }),
    );
    const fromWebShape = loadStore();
    await fromWebShape.loadLessonDraft('__web__');
    expect(fromWebShape.getLearningState().badges).toContain('testout');
    expect(fromWebShape.getLearningState().badgeMeta.testout).toEqual({
      at: '2026-12-20T00:00:00.000Z',
      seen: false,
    });
  });

  it('applySyncedLearningState preserves knownAt, toneWeek, and badgeMeta seen state', async () => {
    const store = await loadHydratedStore();
    const monday = new Date(2026, 11, 21, 9, 0);
    store.recordTone('ngang', 70, monday);
    store.finishTestOut('u1', true, monday);
    expect(store.getLearningState().badgeMeta.testout.seen).toBe(false);

    await store.applySyncedLearningState(cur => ({
      ...cur,
      badges: [...new Set([...cur.badges, 'roleplay'])],
      badgeMeta: {
        ...cur.badgeMeta,
        roleplay: { at: '2026-12-19T00:00:00.000Z', seen: true },
      },
      srs: {
        ...cur.srs,
        synced: {
          itemRef: 'synced',
          front: 'đi',
          back: 'go',
          source: 'drill',
          ease: 250,
          intervalDays: 10,
          repetitions: 2,
          dueAt: new Date(2026, 11, 30, 0, 0).toISOString(),
        },
      },
    }));

    const s = store.getLearningState();
    expect(s.badgeMeta.testout.seen).toBe(false);
    expect(s.badgeMeta.roleplay.seen).toBe(true);
    expect(s.knownAt.synced).toBe('2026-12-20');
    expect(s.toneWeek?.week).toBe('2026-12-21');
  });
});


test('preserves saved progress and replays queued changes after a transient read failure', async () => {
  const day = '2026-12-27';
  mockStorageData.set(STORAGE_KEY, JSON.stringify({ studySecondsByDay: { [day]: 45 } }));
  const get = mockGetItemImpl;
  mockGetItemImpl = jest.fn(get).mockRejectedValueOnce(new Error('read failed'));
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    const store = loadStore();
    store.addStudySeconds(10, day);
    await expect(store.waitForLearningHydration()).rejects.toThrow('learning-storage-read');
    expect(JSON.parse(mockStorageData.get(STORAGE_KEY)!).studySecondsByDay[day]).toBe(45);
    const hydrated = await store.waitForLearningHydration();
    expect(hydrated.studySecondsByDay[day]).toBe(55);
    await flush();
    expect(JSON.parse(mockStorageData.get(STORAGE_KEY)!).studySecondsByDay[day]).toBe(55);
  } finally {
    warn.mockRestore();
  }
});


describe('genuine local freeze provenance', () => {
  const day = new Date(2026, 11, 26, 12);
  const id = '99999999-9999-4999-8999-999999999999';
  const actual = { xpByDay: { '2026-12-24': 75 }, freezes:1, frozenDays:['2026-12-20'] };
  it('atomic calendar/balance + same original UUID, exact local owner after reload, no XP', async () => {
    const store = await loadHydratedStore(actual);
    const makeId = jest.fn(() => id);
    expect(await store.settleOwnedFreezes('owner-a', () => true, makeId, day)).toBe(1);
    const row = { ownerId:'owner-a', clientEventId:id, at:day.toISOString(), day:'2026-12-25' };
    expect(JSON.parse(mockStorageData.get(STORAGE_KEY)!)).toMatchObject({ freezes:0, frozenDays:['2026-12-20','2026-12-25'], xpByDay:actual.xpByDay, pendingFreezeSpends:[row] });
    const restored = await loadHydratedStore();
    expect(await restored.settleOwnedFreezes('owner-a', () => true, makeId, day)).toBe(0);
    expect(restored.getLearningState().pendingFreezeSpends).toEqual([row]);
    await expect(restored.settleOwnedFreezes('owner-b', () => true, makeId, day)).rejects.toThrow('freeze-owner-changed');
    expect(makeId).toHaveBeenCalledTimes(1);
    expect(restored.getLearningState().xpByDay).toEqual(actual.xpByDay);
    await restored.resetLearningState();
    expect(restored.getLearningState().pendingFreezeSpends).toBeUndefined();
  });
  it('study minutes alone and revoked owner never spend; failed disk write is retried with same event', async () => {
    const noXp=await loadHydratedStore({ studySecondsByDay:{'2026-12-24':900},freezes:1 });
    const makeId=jest.fn(()=>id);
    expect(await noXp.settleOwnedFreezes('owner-a',()=>true,makeId,day)).toBe(0);
    expect(makeId).not.toHaveBeenCalled();
    const store=await loadHydratedStore(actual);
    await expect(store.settleOwnedFreezes('owner-a',()=>false,makeId,day)).rejects.toThrow('freeze-owner-changed');
    expect(makeId).not.toHaveBeenCalled();
    mockSetItemImpl=async()=>{throw Error('disk');};
    await expect(store.settleOwnedFreezes('owner-a',()=>true,makeId,day)).rejects.toThrow('disk');
    mockSetItemImpl=async(k,v)=>{mockStorageData.set(k,v);};
    await store.retryLearningSave();
    expect(JSON.parse(mockStorageData.get(STORAGE_KEY)!).pendingFreezeSpends[0].clientEventId).toBe(id);
    expect(makeId).toHaveBeenCalledTimes(1);
  });
});

describe('immutable owner drafts and durable finish intents',()=>{
  const refs:ExerciseRef[]=[{type:'meaning',word:'w1',dir:'vi-en'}];
  const draft=startSession(refs);
  const receipt={lessonKey:'u1l1',run:{
    run:'33333333-3333-4333-8333-333333333333',owner:scope.ownerId,at:1,
    revision:'44444444-4444-4444-8444-444444444444',contentVersion:scope.contentVersion,
    contentHash:'1'.repeat(64),kind:'lesson' as const,target:'u1l1',dialect:'north' as const
  },answers:['old owner fixture answer']};
  it('must read back exact durable row: an acknowledged no-op write cannot authorize any ranked request',async()=>{
    const original={drafts:{u1l1:{...draft,proofAnswers:['opaque old unknown']}}};
    const store=await loadHydratedStore(original);
    mockSetItemImpl=async()=>undefined;
    await expect(store.persistRankedDraft('u1l1',{...draft,proofRun:receipt.run},scope)).resolves.toBe(false);
    await expect(store.persistLessonProofReceipt(receipt,scope)).resolves.toBe(false);
    expect(JSON.parse(mockStorageData.get(STORAGE_KEY)!)).toEqual(original);
    mockSetItemImpl=async(key,value)=>{mockStorageData.set(key,value);};
    await expect(store.persistRankedDraft('u1l1',{...draft,proofRun:receipt.run},scope)).resolves.toBe(true);
    await expect(store.persistLessonProofReceipt(receipt,scope)).resolves.toBe(true);
    const disk=JSON.parse(mockStorageData.get(STORAGE_KEY)!);
    expect(disk.drafts).toEqual(original.drafts);
    const restarted=await loadHydratedStore();
    expect(restarted.listLessonProofReceipts('u1l1',scope)).toEqual([receipt]);
    await expect(restarted.persistLessonProofReceipt({...receipt,answers:['changed']},scope)).resolves.toBe(false);
    await restarted.acknowledgeLessonProofReceipt(receipt,scope);
    expect(restarted.listLessonProofReceipts('u1l1',scope)).toEqual([]);
  });
  it('foreign owner, wrong content/version, changed server revision, target, or stripped proof never write or relabel',async()=>{
    const store=await loadHydratedStore({drafts:{unknown:{...draft,proofAnswers:['opaque original']}}});
    const proofDraft={...draft,proofRun:receipt.run};
    const b={...scope,ownerId:'22222222-2222-4222-8222-222222222222'};
    // Local-only draft without a run remains allowed for the correct owner.
    await expect(store.persistRankedDraft('u1l1',draft,b)).resolves.toBe(true);
    await expect(store.persistRankedDraft('u1l1',proofDraft,scope)).resolves.toBe(true);
    const before=mockStorageData.get(STORAGE_KEY), write=jest.fn(mockSetItemImpl);
    mockSetItemImpl=write;
    await expect(store.persistRankedDraft('u1l1',proofDraft,b)).resolves.toBe(false);
    store.saveLessonDraft('u1l1',proofDraft,b);
    await expect(store.persistRankedDraft('u1l1',{...proofDraft,proofRun:{...receipt.run,contentVersion:scope.contentVersion+1}},scope)).resolves.toBe(false);
    const changed={...receipt.run,revision:'55555555-5555-4555-8555-555555555555'};
    await expect(store.persistRankedDraft('u1l1',{...proofDraft,proofRun:changed},scope)).resolves.toBe(false);
    store.saveLessonDraft('u1l1',{...proofDraft,proofRun:changed},scope);
    await expect(store.persistRankedDraft('u1l2',proofDraft,scope)).resolves.toBe(false);
    store.saveLessonDraft('u1l1',draft,scope);
    await expect(store.persistLessonProofReceipt({...receipt,run:changed},scope)).resolves.toBe(false);
    await expect(store.persistLessonProofReceipt(receipt,b)).resolves.toBe(false);
    await expect(store.persistLessonProofReceipt({...receipt,lessonKey:'u1l2'},scope)).resolves.toBe(false);
    await store.retryLearningSave();
    expect(write).not.toHaveBeenCalled();
    expect(mockStorageData.get(STORAGE_KEY)).toBe(before);
    expect((await store.loadLessonDraft('u1l1',scope))?.proofRun).toEqual(receipt.run);
    expect((await store.loadLessonDraft('u1l1',b))?.proofRun).toBeUndefined();
    await expect(store.persistLessonProofReceipt(receipt,scope)).resolves.toBe(true);
    store.completeLesson('u1l1',{total:1,firstTryCorrect:1},undefined,undefined,scope);
    await store.retryLearningSave();
    expect(await store.loadLessonDraft('u1l1',scope)).toBeUndefined();
    await expect(store.persistLessonProofReceipt(receipt,scope)).resolves.toBe(true); // exact durable retry after draft clear
  });
  it('failed hydration/reset never destroys the opaque original; owner switch cannot relabel old unknown data',async()=>{
    const original={drafts:{u1l1:{...draft,proofAnswers:['opaque old unknown']}}};
    mockStorageData.set(STORAGE_KEY,JSON.stringify(original));
    const ln=loadStore();
    mockGetItemImpl=async()=>{throw Error('test storage unavailable');};
    const warn=jest.spyOn(console,'warn').mockImplementation(()=>undefined);
    try{
      await expect(ln.resetLearningState()).rejects.toThrow('learning-storage-read');
      expect(JSON.parse(mockStorageData.get(STORAGE_KEY)!)).toEqual(original);
    }finally{warn.mockRestore();}
    mockGetItemImpl=async key=>mockStorageData.get(key)??null;
    const store=await loadHydratedStore();
    expect(await store.loadLessonDraft('u1l1',scope)).toBeUndefined();
    store.saveLessonDraft('u1l1',draft,scope);await store.retryLearningSave();
    const b={...scope,ownerId:'22222222-2222-4222-8222-222222222222'};
    expect(await store.loadLessonDraft('u1l1',b)).toBeUndefined();
    await store.resetLearningState();
    expect(JSON.parse(mockStorageData.get(STORAGE_KEY)!).drafts).toEqual(original.drafts);
    expect(await store.loadLessonDraft('u1l1',scope)).toMatchObject(draft);
  });
});

test('update proof verifies real persisted learning and opaque draft bytes without rewriting or exposing them',async()=>{
 const store=await loadHydratedStore({drafts:{'legacy-synthetic':{opaque:'retained'}} as unknown as LearningStoreModule.LearningState['drafts']});
 const refs=[{type:'meaning',word:'w1',dir:'vi-en'}] as ExerciseRef[];
 store.saveLessonDraft('u1l1',startSession(refs),scope);
 store.addStudySeconds(42,'2026-12-29');
 await store.retryLearningSave();
 const raw=mockStorageData.get(STORAGE_KEY)!;
 expect(JSON.parse(raw).drafts).toEqual({'legacy-synthetic':{opaque:'retained'}});
 expect(JSON.parse(raw).ownedLessonDrafts.owners[scope.ownerId]).toBeDefined();
 const proof=await store.learningUpdateProof();expect(typeof proof).toBe('function');expect(proof?.()).toBe(true);
 expect(mockStorageData.get(STORAGE_KEY)).toBe(raw);
 const tampered=JSON.parse(raw);tampered.drafts['legacy-synthetic'].opaque='changed';
 mockStorageData.set(STORAGE_KEY,JSON.stringify(tampered));
 expect(await store.learningUpdateProof()).toBeNull();
 expect(mockStorageData.get(STORAGE_KEY)).toBe(JSON.stringify(tampered));
});
test('untouched default is provable but acknowledged no-op learning write or read failure blocks update',async()=>{
 const store=await loadHydratedStore();
 const untouched=await store.learningUpdateProof();expect(untouched?.()).toBe(true);expect(mockStorageData.has(STORAGE_KEY)).toBe(false);
 mockSetItemImpl=async()=>undefined;
 store.addStudySeconds(45,'2026-12-29');await store.retryLearningSave();
 expect(untouched?.()).toBe(false);expect(await store.learningUpdateProof()).toBeNull();
 expect(mockStorageData.has(STORAGE_KEY)).toBe(false);
 mockSetItemImpl=async(k,v)=>{mockStorageData.set(k,v);};
 store.addStudySeconds(5,'2026-12-29');await store.retryLearningSave();
 expect((await store.learningUpdateProof())?.()).toBe(true);
 mockGetItemImpl=async()=>{throw Error('disk offline');};
 expect(await store.learningUpdateProof()).toBeNull();
});
