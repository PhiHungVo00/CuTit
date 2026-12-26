/**
 * Kho lưu tiến độ học và thẻ SM-2 trên thiết bị (AsyncStorage),
 * dùng lại thuật toán A4 `calculateSM2` từ `@vietlearning/shared`
 * và đúng luật XP/đóng băng chuỗi từ `packages/state/src/gamification.ts`.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { calculateSM2 } from '@vietlearning/shared';
import { useEffect, useState } from 'react';
import type { ToneId } from './contentData';

const STORAGE_KEY = 'cutit_rn_learning_v1';
const MAX_MISTAKES = 30;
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
  lessons: Record<string, LessonRecord>;
  lessonsDone: number;
  freezes: number;
  mistakes: { key: string; at: string }[];
  toneStats: Record<string, { n: number; sum: number }>;
  srs: Record<string, SrsCard>;
}

const initialState = (): LearningState => ({
  xpByDay: {},
  lessons: {},
  lessonsDone: 0,
  freezes: 0,
  mistakes: [],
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

function emit() {
  for (const fn of listeners) fn();
}

function persist() {
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => undefined);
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
          lessons: parsed.lessons ?? {},
          lessonsDone: parsed.lessonsDone ?? 0,
          freezes: parsed.freezes ?? 0,
          mistakes: Array.isArray(parsed.mistakes)
            ? parsed.mistakes.slice(-MAX_MISTAKES)
            : [],
          toneStats: parsed.toneStats ?? {},
          srs: parsed.srs ?? {},
        };
      }
      hydrated = true;
      emit();
    })
    .catch(() => {
      hydrated = true;
    })
    .finally(() => {
      hydrating = null;
    });
  return hydrating;
}

export function getLearningState(): LearningState {
  return state;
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

  state = {
    ...state,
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
