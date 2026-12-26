import { calculateSM2 } from '@vietlearning/shared';
import type * as LearningStoreModule from '../src/lesson/learningStore';
import { COURSE, TONES, type ExerciseRef } from '../src/lesson/contentData';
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
    store.saveLessonDraft('u1l1', startSession(refs));
    expect(await store.loadLessonDraft('u1l1')).toBeDefined();

    const t1 = new Date(2026, 11, 26, 10, 0);
    const first = store.completeLesson('u1l1', { total: 4, firstTryCorrect: 2 }, t1);
    expect(first).toEqual({ xp: 15, freezeEarned: false });
    expect(store.getLearningState().lessons.u1l1).toEqual({
      best: 0.5,
      times: 1,
      at: t1.toISOString(),
    });
    expect(store.getLearningState().drafts.u1l1).toBeUndefined();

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
    store.saveLessonDraft('kiem-tra:u1', startSession(refs, 0));

    expect(store.finishTestOut('u1', false, now)).toBe(0);
    expect(store.getLearningState().drafts['kiem-tra:u1']).toBeUndefined();
    expect(store.getLearningState().testedOut.u1).toBeUndefined();

    expect(store.finishTestOut('u1', true, now)).toBe(30);
    expect(store.getLearningState().testedOut.u1).toBe(now.toISOString());
    expect(store.getLearningState().xpByDay[store.dayKey(now)]).toBe(30);
    expect(store.getLearningState().badges).toContain('testout');
    expect(store.getLearningState().badges).toContain('unit:u1');

    // Second pass on same unit gives 0 XP in mobile (web progressStore.passTestOut always adds 30)
    expect(store.finishTestOut('u1', true, now)).toBe(0);
    expect(store.getLearningState().xpByDay[store.dayKey(now)]).toBe(30);
  });

  it('addXp ignores non-positive amounts and accumulates positive amounts', async () => {
    const store = await loadHydratedStore();
    const now = new Date(2026, 11, 26, 11, 0);
    store.addXp(0, now);
    store.addXp(-10, now);
    expect(store.getLearningState().xpByDay).toEqual({});

    store.addXp(5, now);
    store.addXp(12, now);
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

  it('LỆCH VỚI WEB: mobile earns freezes but getCurrentStreak ignores freezes (no frozenDays)', async () => {
    const store = await loadHydratedStore();
    const day1 = new Date(2026, 11, 24, 12, 0);
    for (let i = 1; i <= 5; i++) {
      store.completeLesson(`l${i}`, { total: 1, firstTryCorrect: 1 }, day1);
    }
    expect(store.getLearningState().freezes).toBe(1);
    // Missed 2026-12-25; checking on 2026-12-26 returns 0 because mobile has no applyStreakFreezes
    expect(
      store.getCurrentStreak(
        store.getLearningState().xpByDay,
        new Date(2026, 11, 26, 12, 0),
      ),
    ).toBe(0);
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

    // Note discrepancy vs web: mobile recordMistake does NOT deduplicate existing key
    store.recordMistake('meaning:w35:vi-en');
    expect(
      store.getLearningState().mistakes.filter(m => m.key === 'meaning:w35:vi-en'),
    ).toHaveLength(2);

    store.clearMistake('meaning:w35:vi-en');
    expect(
      store.getLearningState().mistakes.filter(m => m.key === 'meaning:w35:vi-en'),
    ).toHaveLength(0);
  });

  it('recordLearningAttempt creates SM-2 card only on wrong answer, updates existing card, deduplicates mistake, caps attempts at 500', async () => {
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
      score: 88,
    });
    expect(
      store.getLearningState().srs['path:meaning:w2:vi-en'].repetitions,
    ).toBe(1);
    expect(store.getLearningState().mistakes).toEqual([]);
    expect(store.getLearningState().toneStats.hoi).toEqual({ n: 1, sum: 88 });

    // Attempts cap at MAX_ATTEMPTS = 500 (web learnerStore uses 1000)
    for (let i = 0; i < 505; i++) {
      store.recordLearningAttempt({
        skill: 'meaning',
        itemRef: 'path:meaning:w1:vi-en',
        front: 'a',
        back: 'b',
        correct: true,
        quality: 5,
      });
    }
    expect(store.getLearningState().attempts).toHaveLength(500);
  });

  it('recordLearningAttempt defers until hydration completes so loaded state is preserved', async () => {
    let releaseRead!: (value: string | null) => void;
    mockGetItemImpl = () =>
      new Promise<string | null>(resolve => {
        releaseRead = resolve;
      });
    const store = loadStore();

    store.recordLearningAttempt({
      skill: 'meaning',
      itemRef: 'path:meaning:w2:vi-en',
      mistakeKey: 'meaning:w2:vi-en',
      front: 'cảm ơn',
      back: 'thank you',
      correct: false,
      quality: 1,
    });
    // Not applied synchronously before hydration finishes
    expect(store.getLearningState().attempts).toHaveLength(0);

    releaseRead(
      JSON.stringify({
        xpByDay: { '2026-12-25': 20 },
        lessonsDone: 3,
      }),
    );
    await flush();

    expect(store.getLearningState().lessonsDone).toBe(3);
    expect(store.getLearningState().xpByDay['2026-12-25']).toBe(20);
    expect(store.getLearningState().attempts).toHaveLength(1);
    expect(store.getLearningState().srs['path:meaning:w2:vi-en']).toBeDefined();
  });

  it('hydrate truncates oversized mistakes/attempts and recovers from corrupt JSON', async () => {
    const store = await loadHydratedStore({
      mistakes: Array.from({ length: 40 }, (_, i) => ({
        key: `m${i}`,
        at: '2026-12-26T00:00:00.000Z',
      })),
      attempts: Array.from({ length: 520 }, (_, i) => ({
        skill: 'meaning',
        itemRef: `r${i}`,
        correct: true,
        at: '2026-12-26T00:00:00.000Z',
      })),
    });
    expect(store.getLearningState().mistakes).toHaveLength(30);
    expect(store.getLearningState().attempts).toHaveLength(500);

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

    const unit1 = COURSE.units.find(u => u.id === 'u1')!;
    const roleplayLesson = unit1.lessons.find(l => Boolean(l.roleplay))!;
    // 60% roleplay pass threshold
    store.completeLesson(roleplayLesson.id, { total: 5, firstTryCorrect: 3 });
    expect(store.getLearningState().badges).toContain('roleplay');

    for (const lesson of unit1.lessons.filter(l => !l.roleplay)) {
      store.completeLesson(lesson.id, { total: 1, firstTryCorrect: 1 });
    }
    expect(store.getLearningState().badges).toContain('unit:u1');
  });
});
