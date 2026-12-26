/**
 * Kho lưu tiến độ học và thẻ SM-2 trên thiết bị (AsyncStorage),
 * dùng lại thuật toán A4 `calculateSM2` từ `@vietlearning/shared`
 * và đúng luật XP/đóng băng chuỗi từ `packages/state/src/gamification.ts`.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { calculateSM2 } from '@vietlearning/shared';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Dialect } from '../audio/playSample';
import { COURSE, TONES, type ToneId } from './contentData';
import type { SessionState } from './lessonSession';

const STORAGE_KEY = 'cutit_rn_learning_v1';
const MAX_MISTAKES = 30;
const MAX_ATTEMPTS = 1000;
const XP_BASE = 10;
const XP_ACCURACY = 10;
const XP_PERFECT = 5;
const LESSONS_PER_FREEZE = 5;
const MAX_FREEZES = 2;

export interface SrsCard {
  itemRef: string;
  front: string;
  back: string;
  source: string;
  ease: number;
  intervalDays: number;
  repetitions: number;
  dueAt: string;
}

export interface LessonRecord {
  best: number;
  times: number;
  at: string;
}

export interface LearningState {
  xpByDay: Record<string, number>;
  studySecondsByDay: Record<string, number>;
  reviewedQuestDay?: string;
  advancedQuestDay?: string;
  lessons: Record<string, LessonRecord>;
  testedOut: Record<string, string>;
  badges: string[];
  onboarding?: { goal: string; nativeLang: string; dialect: Dialect; level: number; skipIntro: boolean };
  lessonsDone: number;
  drafts: Record<string, SessionState>;
  freezes: number;
  frozenDays: string[];
  mistakes: { key: string; at: string }[];
  attempts: { skill: string; itemRef: string; correct: boolean; at: string; score?: number }[];
  toneStats: Record<string, { n: number; sum: number }>;
  srs: Record<string, SrsCard>;
}

const initialState = (): LearningState => ({
  xpByDay: {},
  studySecondsByDay: {},
  lessons: {},
  testedOut: {},
  badges: [],
  lessonsDone: 0,
  drafts: {},
  freezes: 0,
  frozenDays: [],
  mistakes: [],
  attempts: [],
  toneStats: {},
  srs: {},
});

export function dayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** XP một bài: 10 cơ bản + tới 10 theo tỉ lệ đúng ngay lần đầu + 5 nếu đúng hết. */
export function lessonXp(r: { total: number; firstTryCorrect: number }): number {
  if (!(r.total > 0)) return 0;
  const acc = Math.max(0, Math.min(1, r.firstTryCorrect / r.total));
  return XP_BASE + Math.round(XP_ACCURACY * acc) + (acc === 1 ? XP_PERFECT : 0);
}

/** Ôn thẻ: 1 XP cho mỗi thẻ nhớ được. */
export function reviewXp(remembered: number): number {
  return Math.max(0, Math.floor(remembered));
}

export function getDueCards(
  srs: Record<string, SrsCard>,
  now = new Date(),
): SrsCard[] {
  const nowMs = now.getTime();
  return Object.values(srs)
    .filter(card => new Date(card.dueAt).getTime() <= nowMs)
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
}

export function getWeakestTone(
  stats: Record<string, { n: number; sum: number }>,
): ToneId | null {
  let best: { id: string; avg: number } | null = null;
  for (const [id, s] of Object.entries(stats)) {
    if (!(s.n > 0)) continue;
    const avg = s.sum / s.n;
    if (!best || avg < best.avg) best = { id, avg };
  }
  return (best?.id as ToneId) ?? null;
}

export function getTotalXp(xpByDay: Record<string, number>): number {
  let total = 0;
  for (const v of Object.values(xpByDay)) {
    if (Number.isFinite(v) && v > 0) total += v;
  }
  return total;
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

const numRecord = (x: unknown): Record<string, number> =>
  isObj(x)
    ? (Object.fromEntries(
        Object.entries(x).filter(
          ([, v]) => typeof v === 'number' && Number.isFinite(v),
        ),
      ) as Record<string, number>)
    : {};

const shiftDay = (today: Date, days: number) => {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  d.setDate(d.getDate() + days);
  return d;
};

/** Port từ `packages/state/src/gamification.ts`: tiêu đóng băng cho ngày lỡ nếu đủ để nối chuỗi. */
export function applyStreakFreezes(
  input: {
    learned: Record<string, number>;
    frozenDays: readonly string[];
    freezes: number;
  },
  today = new Date(),
): { frozenDays: string[]; freezes: number; used: number } {
  const frozen = new Set(input.frozenDays);
  const covered = (d: string) => input.learned[d] > 0 || frozen.has(d);
  const freezes = Math.max(
    0,
    Math.min(MAX_FREEZES, Math.floor(input.freezes || 0)),
  );
  const keep = { frozenDays: [...input.frozenDays], freezes, used: 0 };
  const gap: string[] = [];
  for (let i = 1; i <= freezes + 1; i++) {
    const d = dayKey(shiftDay(today, -i));
    if (covered(d)) {
      if (gap.length === 0) return keep;
      return {
        frozenDays: [...input.frozenDays, ...gap.reverse()],
        freezes: freezes - gap.length,
        used: gap.length,
      };
    }
    gap.push(d);
  }
  return keep;
}

export function getCurrentStreak(
  xpByDay: Record<string, number>,
  today = new Date(),
  frozenDays: readonly string[] = [],
): number {
  const frozen = new Set(frozenDays);
  const active = (d: string) => (xpByDay[d] ?? 0) > 0 || frozen.has(d);
  let streak = 0;
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!active(dayKey(d))) {
    d.setDate(d.getDate() - 1);
  }
  while (active(dayKey(d))) {
    streak += 1;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

export function streakWithFreezes(
  xpByDay: Record<string, number>,
  frozenDays: readonly string[],
  today = new Date(),
): number {
  return getCurrentStreak(xpByDay, today, frozenDays);
}

let state: LearningState = initialState();
let hydrated = false;
let hydrating: Promise<void> | null = null;
const pendingMutations: Array<() => void> = [];
const listeners = new Set<() => void>();
const localChangeListeners = new Set<() => void>();
let applyingRemote = false;

function runMutation(apply: () => boolean | void): void {
  if (!hydrated) {
    pendingMutations.push(() => {
      apply();
    });
    void hydrate();
    return;
  }
  if (apply() === false) return;
  emit();
  persist();
}

function emit() {
  for (const fn of listeners) fn();
  if (!applyingRemote) {
    for (const fn of localChangeListeners) fn();
  }
}

export function subscribeLearningChanges(listener: () => void) {
  localChangeListeners.add(listener);
  return () => {
    localChangeListeners.delete(listener);
  };
}

export async function waitForLearningHydration(): Promise<LearningState> {
  await hydrate();
  if (!hydrated) throw new Error('learning-storage-read');
  return state;
}

/** Áp bản gộp từ máy chủ vào kho học mà không phát lại sự kiện đồng bộ cục bộ. */
export async function applySyncedLearningState(
  updater: (current: LearningState) => LearningState,
): Promise<void> {
  await waitForLearningHydration();
  applyingRemote = true;
  try {
    state = updater(state);
    updateBadges();
    for (const fn of listeners) fn();
    await writeSnapshot();
  } finally {
    applyingRemote = false;
  }
}

/** Xóa toàn bộ tiến độ cục bộ (khi người dùng xóa tài khoản hoặc tài khoản bị xóa ở máy khác). */
export async function resetLearningState(): Promise<void> {
  await hydrate();
  pendingMutations.length = 0;
  state = initialState();
  await writeSnapshot();
  hydrated = true;
  for (const fn of listeners) fn();
}

let writing = Promise.resolve();
let dirty = false;
let writeVersion = 0;

function writeSnapshot(): Promise<void> {
  const snapshot = JSON.stringify(state);
  const version = ++writeVersion;
  dirty = true;
  const next = writing.then(async () => {
    await AsyncStorage.setItem(STORAGE_KEY, snapshot);
    if (version === writeVersion) dirty = false;
  });
  writing = next.catch(() => {
    console.warn('Không lưu được tiến độ học trên thiết bị.');
  });
  return next;
}

export async function retryLearningSave(): Promise<void> {
  await writing;
  if (dirty) await writeSnapshot();
}

// Điều kiện huy hiệu như packages/state/src/badges.ts, tính từ tiến độ trên máy.
function updateBadges() {
  const earned = new Set(state.badges);
  const longTerm = Object.values(state.srs).filter(card => card.intervalDays >= 21).length;
  if (longTerm >= 25) earned.add('cards25');
  if (longTerm >= 100) earned.add('cards100');
  if (TONES.every(tone => {
    const stats = state.toneStats[tone.id];
    return stats && stats.n >= 3 && stats.sum / stats.n >= 80;
  })) earned.add('tones80');
  if (Object.keys(state.testedOut).length) earned.add('testout');
  for (const unit of COURSE.units.filter(item => item.group !== 'intro')) {
    const lessons = unit.lessons.filter(lesson => !lesson.roleplay);
    if (state.testedOut[unit.id] || (lessons.length && lessons.every(lesson => state.lessons[lesson.id]))) {
      earned.add('unit:' + unit.id);
    }
    if (unit.lessons.some(lesson => lesson.roleplay && (state.lessons[lesson.id]?.best ?? 0) >= 0.6)) earned.add('roleplay');
  }
  if (earned.size !== state.badges.length) {
    state = { ...state, badges: [...earned] };
    emit();
  }
}

function persist() {
  updateBadges();
  void writeSnapshot().catch(() => undefined);
}

function hydrate(): Promise<void> {
  if (hydrated) return Promise.resolve();
  if (hydrating) return hydrating;
  const finishHydration = () => {
    const queued = pendingMutations.splice(0);
    for (const apply of queued) apply();
    hydrated = true;
    updateBadges();
    emit();
    if (queued.length > 0) persist();
  };
  hydrating = AsyncStorage.getItem(STORAGE_KEY)
    .then(raw => {
      if (raw !== null) {
        const p: unknown = JSON.parse(raw);
        if (!isObj(p)) throw new Error('Invalid learning storage');
        state = {
          xpByDay: numRecord(p.xpByDay),
          studySecondsByDay: numRecord(p.studySecondsByDay),
          advancedQuestDay: typeof p.advancedQuestDay === 'string' ? p.advancedQuestDay : undefined,
          reviewedQuestDay:
            typeof p.reviewedQuestDay === 'string'
              ? p.reviewedQuestDay
              : undefined,
          lessons: isObj(p.lessons)
            ? (p.lessons as Record<string, LessonRecord>)
            : {},
          testedOut: isObj(p.testedOut)
            ? (p.testedOut as Record<string, string>)
            : {},
          badges: Array.isArray(p.badges)
            ? p.badges.filter((b): b is string => typeof b === 'string')
            : [],
          onboarding: isObj(p.onboarding)
            ? (p.onboarding as LearningState['onboarding'])
            : undefined,
          lessonsDone:
            typeof p.lessonsDone === 'number' &&
            Number.isFinite(p.lessonsDone) &&
            p.lessonsDone > 0
              ? Math.floor(p.lessonsDone)
              : 0,
          drafts: isObj(p.drafts)
            ? (p.drafts as Record<string, SessionState>)
            : {},
          freezes: Math.max(
            0,
            Math.min(
              MAX_FREEZES,
              typeof p.freezes === 'number' && Number.isFinite(p.freezes)
                ? Math.floor(p.freezes)
                : 0,
            ),
          ),
          frozenDays: Array.isArray(p.frozenDays)
            ? p.frozenDays.filter((d): d is string => typeof d === 'string')
            : [],
          mistakes: Array.isArray(p.mistakes)
            ? (p.mistakes
                .filter(
                  m =>
                    isObj(m) &&
                    typeof m.key === 'string' &&
                    typeof m.at === 'string',
                )
                .slice(-MAX_MISTAKES) as LearningState['mistakes'])
            : [],
          attempts: Array.isArray(p.attempts)
            ? (p.attempts
                .filter(isObj)
                .slice(-MAX_ATTEMPTS) as LearningState['attempts'])
            : [],
          toneStats: isObj(p.toneStats)
            ? (p.toneStats as Record<string, { n: number; sum: number }>)
            : {},
          srs: isObj(p.srs) ? (p.srs as Record<string, SrsCard>) : {},
        };
      }
      finishHydration();
    })
    .catch(() => {
      console.warn('Không đọc được tiến độ học trên thiết bị.');
    })
    .finally(() => {
      hydrating = null;
    });
  return hydrating;
}

export async function loadLessonDraft(lessonId: string): Promise<SessionState | undefined> {
  await hydrate();
  return state.drafts[lessonId];
}

export function saveLessonDraft(lessonId: string, draft: SessionState): void {
  runMutation(() => {
    state = { ...state, drafts: { ...state.drafts, [lessonId]: draft } };
  });
}

export function finishTestOut(unitId: string, passed: boolean, now = new Date()): number {
  const optimisticXp = passed && !state.testedOut[unitId] ? 30 : 0;
  const at = now.toISOString();
  const today = dayKey(now);
  runMutation(() => {
    const drafts = { ...state.drafts };
    delete drafts[`kiem-tra:${unitId}`];
    const xp = passed && !state.testedOut[unitId] ? 30 : 0;
    if (xp) {
      state = {
        ...state,
        drafts,
        testedOut: { ...state.testedOut, [unitId]: at },
        xpByDay: { ...state.xpByDay, [today]: (state.xpByDay[today] ?? 0) + xp },
      };
    } else {
      state = { ...state, drafts };
    }
  });
  return optimisticXp;
}

export async function saveOnboarding(onboarding: NonNullable<LearningState['onboarding']>): Promise<void> {
  await waitForLearningHydration();
  state = { ...state, onboarding };
  emit();
  updateBadges();
  await writeSnapshot();
}

export function getLearningState(): LearningState {
  return state;
}

export function settleFreezes(now = new Date()): number {
  const compute = () => {
    const learned: Record<string, number> = {};
    for (const [d, x] of Object.entries(state.xpByDay)) {
      if (x > 0) learned[d] = 1;
    }
    return applyStreakFreezes(
      { learned, frozenDays: state.frozenDays, freezes: state.freezes },
      now,
    );
  };
  if (!hydrated) {
    runMutation(() => {
      const r = compute();
      if (r.used <= 0) return false;
      state = { ...state, frozenDays: r.frozenDays, freezes: r.freezes };
    });
    return 0;
  }
  const r = compute();
  if (r.used > 0) {
    state = { ...state, frozenDays: r.frozenDays, freezes: r.freezes };
    emit();
    persist();
  }
  return r.used;
}

export function addStudySeconds(seconds: number, day: string): void {
  runMutation(() => {
    state = {
      ...state,
      studySecondsByDay: {
        ...state.studySecondsByDay,
        [day]: (state.studySecondsByDay[day] ?? 0) + seconds,
      },
    };
  });
}

export function completeReviewQuest(day: string): void {
  runMutation(() => {
    state = { ...state, reviewedQuestDay: day };
  });
}

export function useLearningState(): LearningState {
  const [snap, setSnap] = useState<LearningState>(state);
  useEffect(() => {
    void hydrate();
    const listener = () => setSnap(state);
    listeners.add(listener);
    if (hydrated) setSnap(state);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return snap;
}

function subscribeLearning(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useLearningReady() {
  useEffect(() => { void hydrate(); }, []);
  return useSyncExternalStore(subscribeLearning, () => hydrated);
}

export function addXp(amount: number, now = new Date()): void {
  if (!(amount > 0) || !Number.isFinite(amount)) return;
  const rounded = Math.round(amount);
  const key = dayKey(now);
  runMutation(() => {
    state = {
      ...state,
      xpByDay: {
        ...state.xpByDay,
        [key]: (state.xpByDay[key] ?? 0) + rounded,
      },
    };
  });
}

export function completeLesson(
  lessonId: string,
  score: { total: number; firstTryCorrect: number },
  now = new Date(),
): { xp: number; freezeEarned: boolean } {
  const xp = lessonXp(score);
  const acc = score.total > 0 ? score.firstTryCorrect / score.total : 0;
  const today = dayKey(now);
  const at = now.toISOString();
  const apply = () => {
    const prev = state.lessons[lessonId];
    const prevDone = state.lessonsDone;
    const nextDone = prevDone + 1;
    const milestones =
      Math.floor(nextDone / LESSONS_PER_FREEZE) -
      Math.floor(prevDone / LESSONS_PER_FREEZE);
    const nextFreezes = Math.min(MAX_FREEZES, state.freezes + Math.max(0, milestones));
    const freezeEarned = nextFreezes > state.freezes;
    const drafts = { ...state.drafts };
    delete drafts[lessonId];

    state = {
      ...state,
      drafts,
      lessonsDone: nextDone,
      advancedQuestDay: !prev && !COURSE.units.some(unit => state.testedOut[unit.id] &&
        unit.lessons.some(lesson => lesson.id === lessonId)) ? today : state.advancedQuestDay,
      freezes: nextFreezes,
      lessons: {
        ...state.lessons,
        [lessonId]: {
          best: Math.max(prev?.best ?? 0, acc),
          times: (prev?.times ?? 0) + 1,
          at,
        },
      },
      xpByDay: {
        ...state.xpByDay,
        [today]: (state.xpByDay[today] ?? 0) + xp,
      },
    };
    return freezeEarned;
  };
  if (!hydrated) {
    const optimisticFreeze =
      Math.min(
        MAX_FREEZES,
        state.freezes +
          Math.max(
            0,
            Math.floor((state.lessonsDone + 1) / LESSONS_PER_FREEZE) -
              Math.floor(state.lessonsDone / LESSONS_PER_FREEZE),
          ),
      ) > state.freezes;
    runMutation(() => {
      apply();
    });
    return { xp, freezeEarned: optimisticFreeze };
  }
  const freezeEarned = apply();
  emit();
  persist();
  return { xp, freezeEarned };
}

export function recordMistake(key: string, now = new Date()): void {
  const at = now.toISOString();
  runMutation(() => {
    const next = [
      ...state.mistakes.filter(m => m.key !== key),
      { key, at },
    ].slice(-MAX_MISTAKES);
    state = { ...state, mistakes: next };
  });
}

export function clearMistake(key: string): void {
  runMutation(() => {
    const next = state.mistakes.filter(m => m.key !== key);
    if (next.length === state.mistakes.length) return false;
    state = { ...state, mistakes: next };
  });
}

export function recordTone(tone: string, score: number): void {
  const rounded = Math.round(score);
  runMutation(() => {
    const prev = state.toneStats[tone] ?? { n: 0, sum: 0 };
    state = {
      ...state,
      toneStats: {
        ...state.toneStats,
        [tone]: { n: prev.n + 1, sum: prev.sum + rounded },
      },
    };
  });
}

export function addCard(
  input: {
    itemRef: string;
    front: string;
    back: string;
    source: string;
  },
  now = new Date(),
): void {
  const dueAt = now.toISOString();
  runMutation(() => {
    if (state.srs[input.itemRef]) return false;
    const card: SrsCard = {
      ...input,
      ease: 250,
      intervalDays: 0,
      repetitions: 0,
      dueAt,
    };
    state = {
      ...state,
      srs: { ...state.srs, [input.itemRef]: card },
    };
  });
}

export function reviewCard(itemRef: string, quality: number, now = new Date()): void {
  runMutation(() => {
    const card = state.srs[itemRef];
    if (!card) return false;
    const result = calculateSM2(
      card.ease,
      card.intervalDays,
      card.repetitions,
      quality,
      now,
    );
    state = {
      ...state,
      srs: {
        ...state.srs,
        [itemRef]: {
          ...card,
          ease: result.ease,
          intervalDays: result.intervalDays,
          repetitions: result.repetitions,
          dueAt: result.dueAt.toISOString(),
        },
      },
    };
  });
}


/** Ghi kết quả và cập nhật thẻ trong cùng một lần lưu. */
export function recordLearningAttempt(
  input: {
    skill: string;
    itemRef: string;
    front: string;
    back: string;
    correct: boolean;
    quality: number;
    mistakeKey?: string;
    score?: number;
    tone?: ToneId;
  },
  now = new Date(),
): void {
  const at = now.toISOString();
  runMutation(() => {
    const { skill, itemRef, correct, score, tone, mistakeKey, quality } = input;
    let card = state.srs[itemRef];
    if (!card && !correct) {
      card = { itemRef, front: input.front, back: input.back, source: skill,
        ease: 250, intervalDays: 0, repetitions: 0, dueAt: at };
    }
    const schedule = card && calculateSM2(card.ease, card.intervalDays, card.repetitions, quality, now);
    const mistakes = mistakeKey ? state.mistakes.filter(m => m.key !== mistakeKey) : state.mistakes;
    const stats = tone && state.toneStats[tone];
    state = {
      ...state,
      attempts: [...state.attempts, { skill, itemRef, correct, score, at }].slice(-MAX_ATTEMPTS),
      mistakes: !correct && mistakeKey ? [...mistakes, { key: mistakeKey, at }].slice(-MAX_MISTAKES) : mistakes,
      toneStats: tone && score !== undefined
        ? { ...state.toneStats, [tone]: { n: (stats ? stats.n : 0) + 1, sum: (stats ? stats.sum : 0) + Math.round(score) } }
        : state.toneStats,
      srs: card && schedule
        ? { ...state.srs, [itemRef]: { ...card, ...schedule, dueAt: schedule.dueAt.toISOString() } }
        : state.srs,
    };
  });
}
