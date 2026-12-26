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
const MAX_ATTEMPTS = 500;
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
  lessons: Record<string, LessonRecord>;
  testedOut: Record<string, string>;
  badges: string[];
  onboarding?: { goal: string; nativeLang: string; dialect: Dialect; level: number; skipIntro: boolean };
  lessonsDone: number;
  drafts: Record<string, SessionState>;
  freezes: number;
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

export function getCurrentStreak(
  xpByDay: Record<string, number>,
  today = new Date(),
): number {
  let streak = 0;
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!((xpByDay[dayKey(d)] ?? 0) > 0)) {
    d.setDate(d.getDate() - 1);
  }
  while ((xpByDay[dayKey(d)] ?? 0) > 0) {
    streak += 1;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

let state: LearningState = initialState();
let hydrated = false;
let hydrating: Promise<void> | null = null;
const listeners = new Set<() => void>();
const localChangeListeners = new Set<() => void>();
let applyingRemote = false;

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
  return state;
}

/** Áp bản gộp từ máy chủ vào kho học mà không phát lại sự kiện đồng bộ cục bộ. */
export async function applySyncedLearningState(
  updater: (current: LearningState) => LearningState,
): Promise<void> {
  await hydrate();
  applyingRemote = true;
  try {
    state = updater(state);
    updateBadges();
    for (const fn of listeners) fn();
    const snapshot = JSON.stringify(state);
    writing = writing.then(() => AsyncStorage.setItem(STORAGE_KEY, snapshot)).catch(() => undefined);
    await writing;
  } finally {
    applyingRemote = false;
  }
}

/** Xóa toàn bộ tiến độ cục bộ (khi người dùng xóa tài khoản hoặc tài khoản bị xóa ở máy khác). */
export async function resetLearningState(): Promise<void> {
  await applySyncedLearningState(() => initialState());
}

let writing = Promise.resolve();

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
  const snapshot = JSON.stringify(state);
  writing = writing.then(() => AsyncStorage.setItem(STORAGE_KEY, snapshot)).catch(() => undefined);
}

function hydrate(): Promise<void> {
  if (hydrated) return Promise.resolve();
  if (hydrating) return hydrating;
  hydrating = AsyncStorage.getItem(STORAGE_KEY)
    .then(raw => {
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LearningState>;
        state = {
          xpByDay: parsed.xpByDay ?? {},
          studySecondsByDay: parsed.studySecondsByDay ?? {},
          reviewedQuestDay: parsed.reviewedQuestDay,
          lessons: parsed.lessons ?? {},
          testedOut: parsed.testedOut ?? {},
          badges: parsed.badges ?? [],
          onboarding: parsed.onboarding,
          lessonsDone: parsed.lessonsDone ?? 0,
          drafts: parsed.drafts ?? {},
          freezes: parsed.freezes ?? 0,
          mistakes: Array.isArray(parsed.mistakes)
            ? parsed.mistakes.slice(-MAX_MISTAKES)
            : [],
          attempts: Array.isArray(parsed.attempts) ? parsed.attempts.slice(-MAX_ATTEMPTS) : [],
          toneStats: parsed.toneStats ?? {},
          srs: parsed.srs ?? {},
        };
      }
      hydrated = true;
      updateBadges();
      emit();
    })
    .catch(() => {
      hydrated = true;
      emit();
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
  state = { ...state, drafts: { ...state.drafts, [lessonId]: draft } };
  persist();
}

export function finishTestOut(unitId: string, passed: boolean, now = new Date()): number {
  const drafts = { ...state.drafts };
  delete drafts[`kiem-tra:${unitId}`];
  const xp = passed && !state.testedOut[unitId] ? 30 : 0;
  if (xp) {
    const today = dayKey(now);
    state = {
      ...state,
      testedOut: { ...state.testedOut, [unitId]: now.toISOString() },
      xpByDay: { ...state.xpByDay, [today]: (state.xpByDay[today] ?? 0) + xp },
    };
  }
  state = { ...state, drafts };
  emit();
  persist();
  return xp;
}

export async function saveOnboarding(onboarding: NonNullable<LearningState['onboarding']>): Promise<void> {
  await hydrate();
  state = { ...state, onboarding };
  emit();
  persist();
  await writing;
}

export function getLearningState(): LearningState {
  return state;
}

export function addStudySeconds(seconds: number, day: string): void {
  if (!hydrated) {
    void hydrate().then(() => addStudySeconds(seconds, day));
    return;
  }
  state = { ...state, studySecondsByDay: {
    ...state.studySecondsByDay,
    [day]: (state.studySecondsByDay[day] ?? 0) + seconds,
  } };
  emit();
  persist();
}

export function completeReviewQuest(day: string): void {
  state = { ...state, reviewedQuestDay: day };
  emit();
  persist();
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
  if (!(amount > 0)) return;
  const key = dayKey(now);
  state = {
    ...state,
    xpByDay: {
      ...state.xpByDay,
      [key]: (state.xpByDay[key] ?? 0) + amount,
    },
  };
  emit();
  persist();
}

export function completeLesson(
  lessonId: string,
  score: { total: number; firstTryCorrect: number },
  now = new Date(),
): { xp: number; freezeEarned: boolean } {
  const xp = lessonXp(score);
  const acc = score.total > 0 ? score.firstTryCorrect / score.total : 0;
  const prev = state.lessons[lessonId];
  const prevDone = state.lessonsDone;
  const nextDone = prevDone + 1;
  const milestones =
    Math.floor(nextDone / LESSONS_PER_FREEZE) -
    Math.floor(prevDone / LESSONS_PER_FREEZE);
  const nextFreezes = Math.min(MAX_FREEZES, state.freezes + Math.max(0, milestones));
  const freezeEarned = nextFreezes > state.freezes;
  const today = dayKey(now);
  const drafts = { ...state.drafts };
  delete drafts[lessonId];

  state = {
    ...state,
    drafts,
    lessonsDone: nextDone,
    freezes: nextFreezes,
    lessons: {
      ...state.lessons,
      [lessonId]: {
        best: Math.max(prev?.best ?? 0, acc),
        times: (prev?.times ?? 0) + 1,
        at: now.toISOString(),
      },
    },
    xpByDay: {
      ...state.xpByDay,
      [today]: (state.xpByDay[today] ?? 0) + xp,
    },
  };
  emit();
  persist();
  return { xp, freezeEarned };
}

export function recordMistake(key: string, now = new Date()): void {
  const next = [...state.mistakes, { key, at: now.toISOString() }].slice(
    -MAX_MISTAKES,
  );
  state = { ...state, mistakes: next };
  emit();
  persist();
}

export function clearMistake(key: string): void {
  const next = state.mistakes.filter(m => m.key !== key);
  if (next.length === state.mistakes.length) return;
  state = { ...state, mistakes: next };
  emit();
  persist();
}

export function recordTone(tone: string, score: number): void {
  const prev = state.toneStats[tone] ?? { n: 0, sum: 0 };
  state = {
    ...state,
    toneStats: {
      ...state.toneStats,
      [tone]: { n: prev.n + 1, sum: prev.sum + score },
    },
  };
  emit();
  persist();
}

export function addCard(input: {
  itemRef: string;
  front: string;
  back: string;
  source: string;
}): void {
  if (state.srs[input.itemRef]) return;
  const card: SrsCard = {
    ...input,
    ease: 250,
    intervalDays: 0,
    repetitions: 0,
    dueAt: new Date().toISOString(),
  };
  state = {
    ...state,
    srs: { ...state.srs, [input.itemRef]: card },
  };
  emit();
  persist();
}

export function reviewCard(itemRef: string, quality: number, now = new Date()): void {
  const card = state.srs[itemRef];
  if (!card) return;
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
  emit();
  persist();
}


/** Ghi kết quả và cập nhật thẻ trong cùng một lần lưu. */
export function recordLearningAttempt(input: {
  skill: string;
  itemRef: string;
  front: string;
  back: string;
  correct: boolean;
  quality: number;
  mistakeKey?: string;
  score?: number;
  tone?: ToneId;
}): void {
  if (!hydrated) {
    void hydrate().then(() => recordLearningAttempt(input));
    return;
  }
  const { skill, itemRef, correct, score, tone, mistakeKey, quality } = input;
  const now = new Date();
  const at = now.toISOString();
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
      ? { ...state.toneStats, [tone]: { n: (stats ? stats.n : 0) + 1, sum: (stats ? stats.sum : 0) + score } }
      : state.toneStats,
    srs: card && schedule
      ? { ...state.srs, [itemRef]: { ...card, ...schedule, dueAt: schedule.dueAt.toISOString() } }
      : state.srs,
  };
  emit();
  persist();
}
