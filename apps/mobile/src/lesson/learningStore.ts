import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { Buffer } from 'buffer';
import { getContentVersion } from '../content/source';
/**
 * Kho lưu tiến độ học và thẻ SM-2 trên thiết bị (AsyncStorage),
 * dùng lại thuật toán A4 `calculateSM2` từ `@vietlearning/shared`
 * và đúng luật XP/đóng băng chuỗi từ `packages/state/src/gamification.ts`.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { calculateSM2 } from '@vietlearning/shared';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Dialect } from '../audio/playSample';
import { getCourse, isIntroUnit, TONES, type ToneId } from './contentData';
import type { SessionState } from './lessonSession';
import type { LessonDraftOwner } from './lessonDraftOwner';
import { DiligenceFinish } from '@vietlearning/contracts/api/verifiedXp';
import type { ProofReceipt, ProofRun } from './verifiedProof';
import { readOwnerDeletionMarker, type OwnerDeletionMarker } from '../auth/ownerDeletionMarker';

const STORAGE_KEY = 'cutit_rn_learning_v1';
const MAX_MISTAKES = 30;
const MAX_ATTEMPTS = 1000;
const XP_BASE = 10;
const XP_ACCURACY = 10;
const XP_PERFECT = 5;
const LESSONS_PER_FREEZE = 5;
const MAX_FREEZES = 2;
const LESSON_DAYS_KEPT = 70;

export const TONE_MASTERY = 80;
export const TONE_MIN_TRIES = 3;
/** Thẻ “nhớ dài hạn”: khoảng ôn SM-2 ≥ 21 ngày */
export const LONG_TERM_DAYS = 21;
/** Từ “đã thuộc” (tổng kết tuần): đã nhớ qua 2 lần ôn giãn cách (khoảng ôn ≥ 6 ngày) */
export const KNOWN_DAYS = 6;
export const ROLEPLAY_PASS = 0.6;

export interface EarnedBadge {
  /** ISO lúc đạt */
  at: string;
  /** đã hiện thông báo cho người học chưa (chỉ trên máy) */
  seen: boolean;
}

export interface ToneWeek {
  /** Thứ Hai của tuần mà mốc thuộc về */
  week: string;
  /** điểm thanh tích lũy lúc bắt đầu tuần */
  base: Record<string, { n: number; sum: number }>;
}

export interface WeekNumbers {
  minutes: number;
  lessons: number;
  words: number;
  xp: number;
}

export interface WeeklySummary {
  weekStart: string;
  thisWeek: WeekNumbers;
  lastWeek: WeekNumbers;
  /** tuần trước có học gì không (không có => giao diện nói “chưa có số liệu tuần trước”) */
  hasLastWeek: boolean;
  /** thanh tăng điểm trung bình nhiều nhất so với trước tuần này (chỉ tính khi tăng) */
  bestTone: { tone: string; avg: number; delta: number } | null;
}

export interface WeeklyInput {
  activity: Record<string, number>;
  lessonsByDay: Record<string, number>;
  knownAt: Record<string, string>;
  xpByDay: Record<string, number>;
  toneStats: Record<string, { n: number; sum: number }>;
  toneWeek: ToneWeek | null;
}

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

/** Explicit local freeze spends only; imported/server frozenDays never create these. */
export type PendingFreezeSpend = { ownerId: string; clientEventId: string; at: string; day: string };
const MAX_PENDING_FREEZE_SPENDS = 200;

export interface LearningState {
  xpByDay: Record<string, number>;
  studySecondsByDay: Record<string, number>;
  /** Actual completion counts by day; absent means older RN history has no daily ledger. */
  lessonsByDay?: Record<string, number>;
  /** First (possibly partial) tracked day after older undated completion history. */
  lessonsByDaySince?: string;
  lessonQuestDay?: string;
  reviewedQuestDay?: string;
  advancedQuestDay?: string;
  lessons: Record<string, LessonRecord>;
  testedOut: Record<string, string>;
  badges: string[];
  badgeMeta: Record<string, EarnedBadge>;
  knownAt: Record<string, string>;
  toneWeek: ToneWeek | null;
  onboarding?: { goal: string; nativeLang: string; dialect: Dialect; level: number; skipIntro: boolean };
  lessonsDone: number;
  /** Public/sync state never exposes owner drafts. Home uses getOwnedLessonDrafts. */
  drafts: Record<string, SessionState & { contentVersion?: number }>;
  freezes: number;
  frozenDays: string[];
  pendingFreezeSpends?: PendingFreezeSpend[];
  mistakes: { key: string; at: string }[];
  attempts: { skill: string; itemRef: string; correct: boolean; at: string; score?: number }[];
  toneStats: Record<string, { n: number; sum: number }>;
  srs: Record<string, SrsCard>;
}

const initialState = (): LearningState => ({
  xpByDay: {},
  studySecondsByDay: {},
  lessonsByDay: {},
  lessons: {},
  testedOut: {},
  badges: [],
  badgeMeta: {},
  knownAt: {},
  toneWeek: null,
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

/** A stored daily ledger is evidence, not a reconstruction from latest lesson dates. */
function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

const freezeUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function readFreezeSpends(raw: unknown, frozen: unknown): PendingFreezeSpend[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > MAX_PENDING_FREEZE_SPENDS || !Array.isArray(frozen)) throw new Error('freeze-storage-read');
  const ids = new Set<string>();
  const dates = new Set<string>();
  const rows: PendingFreezeSpend[] = [];
  for (const item of raw) {
    if (!isObj(item) || Object.keys(item).some(k => !['ownerId','clientEventId','at','day'].includes(k)) ||
        typeof item.ownerId !== 'string' || !item.ownerId || item.ownerId.length > 128 ||
        typeof item.clientEventId !== 'string' || !freezeUuid.test(item.clientEventId) ||
        typeof item.at !== 'string' || !Number.isFinite(Date.parse(item.at)) || !validDay(item.day) ||
        !frozen.includes(item.day) || ids.has(item.clientEventId) || dates.has(item.day)) throw new Error('freeze-storage-read');
    ids.add(item.clientEventId); dates.add(item.day);
    rows.push({ ownerId:item.ownerId, clientEventId:item.clientEventId, at:item.at, day:item.day });
  }
  return rows.length ? rows : undefined;
}

function boundedLessonDays(days: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(days).sort(([a], [b]) => a.localeCompare(b)).slice(-LESSON_DAYS_KEPT));
}

function lessonDays(raw: unknown): Record<string, number> | undefined {
  if (!isObj(raw)) return undefined;
  const valid = Object.fromEntries(Object.entries(raw).filter(([day, n]) => validDay(day) &&
    typeof n === 'number' && Number.isSafeInteger(n) && n >= 0)) as Record<string, number>;
  // A corrupted nonempty map is not evidence of zero lessons.
  if (Object.keys(raw).length && !Object.keys(valid).length) return undefined;
  return boundedLessonDays(valid);
}

/** Exact count, known lower bound, or unavailable when prior days were not recorded. */
export function lessonCountLabel(s: Pick<LearningState, 'lessonsByDay' | 'lessonsByDaySince'>, count: number, from: string): string {
  if (!s.lessonsByDay) return '—';
  if (s.lessonsByDaySince && s.lessonsByDaySince >= from) return count > 0 ? `≥${count}` : '—';
  return String(count);
}

const shiftDay = (today: Date, days: number) => {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  d.setDate(d.getDate() + days);
  return d;
};

/** Thứ Hai của tuần chứa `d` (cùng quy ước `packages/state/src/badges.ts`). */
export function weekStart(d = new Date()): string {
  return dayKey(shiftDay(d, -((d.getDay() + 6) % 7)));
}

/** Ngày ôn gần nhất của thẻ = hạn ôn − khoảng ôn (SM-2 đặt hạn = lúc ôn + khoảng). */
export function knownDay(c: { intervalDays: number; dueAt: string }): string {
  const due = new Date(c.dueAt);
  return dayKey(shiftDay(due, -Math.round(c.intervalDays)));
}

function sumDays(rec: Record<string, number>, from: string, to: string): number {
  let s = 0;
  for (const [d, v] of Object.entries(rec)) {
    if (d >= from && d < to && v > 0) s += v;
  }
  return s;
}

function countDays(rec: Record<string, string>, from: string, to: string): number {
  return Object.values(rec).filter(d => d >= from && d < to).length;
}

/** So tuần này (từ Thứ Hai tới nay) với cả tuần trước của chính người học (`packages/state/src/badges.ts`). */
export function weeklySummary(input: WeeklyInput, now = new Date()): WeeklySummary {
  const start = weekStart(now);
  const [y, m, d] = start.split('-').map(Number);
  const startDate = new Date(y, m - 1, d);
  const next = dayKey(shiftDay(startDate, 7));
  const prev = dayKey(shiftDay(startDate, -7));
  const numbers = (from: string, to: string): WeekNumbers => ({
    minutes: Math.round(sumDays(input.activity, from, to) / 60),
    lessons: sumDays(input.lessonsByDay, from, to),
    words: countDays(input.knownAt, from, to),
    xp: sumDays(input.xpByDay, from, to),
  });
  const lastWeek = numbers(prev, start);

  let bestTone: WeeklySummary['bestTone'] = null;
  if (input.toneWeek?.week === start) {
    for (const [tone, cur] of Object.entries(input.toneStats)) {
      const base = input.toneWeek.base[tone] ?? { n: 0, sum: 0 };
      const n = cur.n - base.n;
      if (!(n > 0) || !(base.n > 0)) continue;
      const avg = Math.round((cur.sum - base.sum) / n);
      const delta = avg - Math.round(base.sum / base.n);
      if (delta > 0 && (!bestTone || delta > bestTone.delta)) {
        bestTone = { tone, avg, delta };
      }
    }
  }
  return {
    weekStart: start,
    thisWeek: numbers(start, next),
    lastWeek,
    hasLastWeek:
      lastWeek.minutes + lastWeek.lessons + lastWeek.words + lastWeek.xp > 0,
    bestTone,
  };
}

export function getUnseenBadges(
  s: Pick<LearningState, 'badges' | 'badgeMeta'>,
): string[] {
  return s.badges.filter(key => !s.badgeMeta[key]?.seen);
}

function sanitizeToneWeek(raw: unknown): ToneWeek | null {
  if (!isObj(raw) || typeof raw.week !== 'string' || !isObj(raw.base)) return null;
  const base: Record<string, { n: number; sum: number }> = {};
  for (const [k, v] of Object.entries(raw.base)) {
    if (
      isObj(v) &&
      typeof v.n === 'number' &&
      Number.isFinite(v.n) &&
      typeof v.sum === 'number' &&
      Number.isFinite(v.sum)
    ) {
      base[k] = { n: v.n, sum: v.sum };
    }
  }
  return { week: raw.week, base };
}

function mergeKnownWords(
  current: Record<string, string>,
  srs: Record<string, SrsCard>,
): Record<string, string> | null {
  const add: Record<string, string> = {};
  for (const card of Object.values(srs)) {
    if (
      !card ||
      !card.itemRef ||
      !(card.intervalDays >= KNOWN_DAYS) ||
      current[card.itemRef]
    ) {
      continue;
    }
    if (!Number.isFinite(Date.parse(card.dueAt))) continue;
    add[card.itemRef] = knownDay(card);
  }
  return Object.keys(add).length ? { ...current, ...add } : null;
}

function nextToneWeek(
  current: ToneWeek | null,
  toneStats: Record<string, { n: number; sum: number }>,
  now: Date,
): ToneWeek {
  const week = weekStart(now);
  return current?.week === week ? current : { week, base: { ...toneStats } };
}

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
// Existing untagged data stays opaque at its original disk field. Never assign
// it to an account, expose it to Home, or silently erase it during a reset.
let retainedUnownedDrafts: unknown = {};
type OwnedDraft = SessionState & { contentVersion: number };
type OwnerEnvelope = { version:1; ownerId:string; kind:'guest'|'account'; drafts:Record<string,OwnedDraft>; receipts:Record<string,ProofReceipt> };
let ownedLessonDraftsRaw: unknown = { version:1, owners:{} };
const deletedDraftOwners = new Set<string>();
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
    state = { ...updater(state), drafts: {} };
    updateBadges();
    for (const fn of listeners) fn();
    await writeSnapshot();
  } finally {
    applyingRemote = false;
  }
}

/** Xóa toàn bộ tiến độ cục bộ (khi người dùng xóa tài khoản hoặc tài khoản bị xóa ở máy khác). */
export async function resetLearningState(): Promise<void> {
  await waitForLearningHydration();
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
  const snapshot = JSON.stringify({ ...state, drafts: retainedUnownedDrafts,
    ownedLessonDrafts: ownedLessonDraftsRaw });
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

/** Update-only readback. Keep opaque draft envelopes inside this store; never
 * export their bytes or normalize/rewrite an older snapshot just to permit install. */
export async function learningUpdateProof(): Promise<(() => boolean) | null> {
  try {
    await waitForLearningHydration();
    const queue = writing;
    await queue;
    const version = writeVersion;
    const serialized = () => JSON.stringify({ ...state, drafts: retainedUnownedDrafts, ownedLessonDrafts: ownedLessonDraftsRaw });
    const digest = (raw:string) => bytesToHex(sha256(Buffer.from(raw,'utf8')));
    const expected = digest(serialized());
    const untouched = digest(JSON.stringify({ ...initialState(), drafts: {}, ownedLessonDrafts: { version:1, owners:{} } }));
    const current = () => hydrated && writing === queue && writeVersion === version && !dirty &&
      !pendingMutations.length && digest(serialized()) === expected;
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!current()) return null;
    // Older valid snapshots may omit the subsequently added empty draft
    // envelope or serialize fields in a different order. Compare their exact
    // meaning without writing/normalizing them; preserve all opaque fields.
    let matches = raw !== null && digest(raw) === expected;
    if (!matches && raw !== null && version === 0) {
      const disk = JSON.parse(raw) as Record<string,unknown>;
      const canonical = (item:unknown) => JSON.stringify(item,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
        ?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v);
      if (isObj(disk)) {
        const want=JSON.parse(serialized()) as Record<string,unknown>;
        if (!Object.hasOwn(disk,'ownedLessonDrafts') && canonical(ownedLessonDraftsRaw)===canonical({version:1,owners:{}}))
          delete want.ownedLessonDrafts;
        // No field except the explicitly known missing empty envelope is skipped.
        matches=canonical(disk)===canonical(want);
      }
    }
    if (!matches && !(raw === null && version === 0 && expected === untouched)) return null;
    if (await AsyncStorage.getItem(STORAGE_KEY)!==raw || !current()) return null;
    return current;
  } catch { return null; }
}

// Điều kiện huy hiệu & ngày "đã thuộc" như packages/state/src/badges.ts, tính từ tiến độ trên máy.
function updateBadges(now = new Date()) {
  const earned = new Set(state.badges);
  const badgeMeta = { ...state.badgeMeta };
  const freshKeys: string[] = [];
  const grant = (key: string) => {
    if (earned.has(key)) return;
    earned.add(key);
    freshKeys.push(key);
  };
  const longTerm = Object.values(state.srs).filter(card => card.intervalDays >= LONG_TERM_DAYS).length;
  if (longTerm >= 25) grant('cards25');
  if (longTerm >= 100) grant('cards100');
  if (TONES.every(tone => {
    const stats = state.toneStats[tone.id];
    return stats && stats.n >= TONE_MIN_TRIES && stats.sum / stats.n >= TONE_MASTERY;
  })) grant('tones80');
  if (Object.keys(state.testedOut).length) grant('testout');
  for (const unit of getCourse().units.filter(item => item.group !== 'intro')) {
    const lessons = unit.lessons.filter(lesson => !lesson.roleplay);
    if (state.testedOut[unit.id] || (lessons.length && lessons.every(lesson => state.lessons[lesson.id]))) {
      grant('unit:' + unit.id);
    }
    if (unit.lessons.some(lesson => lesson.roleplay && (state.lessons[lesson.id]?.best ?? 0) >= ROLEPLAY_PASS)) grant('roleplay');
  }
  const nextKnownAt = mergeKnownWords(state.knownAt, state.srs);
  if (freshKeys.length === 0 && !nextKnownAt) return;
  const at = now.toISOString();
  for (const key of freshKeys) {
    badgeMeta[key] = { at, seen: false };
  }
  state = {
    ...state,
    ...(freshKeys.length ? { badges: [...earned], badgeMeta } : {}),
    ...(nextKnownAt ? { knownAt: nextKnownAt } : {}),
  };
  emit();
}

export function markBadgesSeen(keys?: readonly string[]): void {
  runMutation(() => {
    const pick = keys ? new Set(keys) : null;
    let changed = false;
    const badgeMeta: Record<string, EarnedBadge> = { ...state.badgeMeta };
    for (const key of state.badges) {
      const cur = badgeMeta[key];
      if (cur?.seen || (pick && !pick.has(key))) continue;
      badgeMeta[key] = { at: cur?.at ?? new Date().toISOString(), seen: true };
      changed = true;
    }
    if (!changed) return false;
    state = { ...state, badgeMeta };
  });
}

export function noteKnownWords(
  srs: Record<string, Pick<SrsCard, 'itemRef' | 'intervalDays' | 'dueAt'>>,
): void {
  runMutation(() => {
    const nextKnownAt = mergeKnownWords(
      state.knownAt,
      srs as Record<string, SrsCard>,
    );
    if (!nextKnownAt) return false;
    state = { ...state, knownAt: nextKnownAt };
  });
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
        retainedUnownedDrafts = Object.hasOwn(p, 'drafts') ? p.drafts : {};
        ownedLessonDraftsRaw = Object.hasOwn(p, 'ownedLessonDrafts') ? p.ownedLessonDrafts : { version:1, owners:{} };
        const nowIso = new Date().toISOString();
        const badgeMeta: Record<string, EarnedBadge> = {};
        let badges: string[] = [];
        if (Array.isArray(p.badges)) {
          badges = [...new Set(p.badges.filter((b): b is string => typeof b === 'string'))];
        } else if (isObj(p.badges)) {
          for (const [k, b] of Object.entries(p.badges)) {
            if (isObj(b) && typeof b.at === 'string') {
              badges.push(k);
              badgeMeta[k] = { at: b.at, seen: b.seen === true };
            }
          }
        }
        if (isObj(p.badgeMeta)) {
          for (const [k, b] of Object.entries(p.badgeMeta)) {
            if (isObj(b) && typeof b.at === 'string') {
              badgeMeta[k] = { at: b.at, seen: b.seen === true };
            }
          }
        }
        // Dữ liệu cũ chỉ có mảng `badges` => coi là đã xem để không báo lại huy hiệu cũ.
        for (const k of badges) {
          if (!badgeMeta[k]) {
            badgeMeta[k] = { at: nowIso, seen: true };
          }
        }
        const knownAt: Record<string, string> = isObj(p.knownAt)
          ? (Object.fromEntries(
              Object.entries(p.knownAt).filter(([, d]) => typeof d === 'string'),
            ) as Record<string, string>)
          : {};
        const storedLessonDays = lessonDays(p.lessonsByDay);
        const hasOldLessons = (typeof p.lessonsDone === 'number' && p.lessonsDone > 0) ||
          (isObj(p.lessons) && Object.keys(p.lessons).length > 0);
        state = {
          xpByDay: numRecord(p.xpByDay),
          studySecondsByDay: numRecord(p.studySecondsByDay),
          lessonsByDay: storedLessonDays ?? (hasOldLessons ? undefined : {}),
          lessonsByDaySince: storedLessonDays && validDay(p.lessonsByDaySince) ? p.lessonsByDaySince : undefined,
          lessonQuestDay: validDay(p.lessonQuestDay) ? p.lessonQuestDay : undefined,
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
          badges,
          badgeMeta,
          knownAt,
          toneWeek: sanitizeToneWeek(p.toneWeek),
          onboarding: isObj(p.onboarding)
            ? (p.onboarding as LearningState['onboarding'])
            : undefined,
          lessonsDone:
            typeof p.lessonsDone === 'number' &&
            Number.isFinite(p.lessonsDone) &&
            p.lessonsDone > 0
              ? Math.floor(p.lessonsDone)
              : 0,
          drafts: {},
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
          pendingFreezeSpends: readFreezeSpends(p.pendingFreezeSpends, p.frozenDays),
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

export function getRetainedUnownedDraftCount():number {
  return isObj(retainedUnownedDrafts) ? Object.keys(retainedUnownedDrafts).length : 0;
}
function ownedRoot(raw:unknown = ownedLessonDraftsRaw): { version:1; owners:Record<string,unknown> } | null {
  return isObj(raw) && raw.version === 1 && isObj(raw.owners) &&
    Object.keys(raw).every(k => k === 'version' || k === 'owners')
    ? {version:1,owners:raw.owners} : null;
}
const draftUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validDraftKey(key:string) {
  return typeof key === 'string' && key.length > 0 && key.length <= 200 &&
    !['__proto__','constructor','prototype'].includes(key);
}
function storedKey(scope:LessonDraftOwner, lessonId:string) { return scope.contentVersion + '/' + lessonId; }
function isStoredDraft(value:unknown):value is OwnedDraft {
  return isObj(value) && Number.isSafeInteger(value.contentVersion) && Number(value.contentVersion)>=0 &&
    Array.isArray(value.queue) && value.queue.length <= 4000 &&
    Number.isSafeInteger(value.pos) && Number(value.pos)>=0 && Number(value.pos)<=value.queue.length &&
    typeof value.done==='boolean' && isObj(value.firstTry) &&
    Array.isArray(value.skipped) && Array.isArray(value.pending) && Array.isArray(value.off) &&
    Number.isSafeInteger(value.maxRetries) && Number(value.maxRetries)>=0 &&
    value.queue.every(entry => isObj(entry) && isObj(entry.ref) && typeof entry.key==='string' &&
      Number.isSafeInteger(entry.slot) && Number(entry.slot)>=0 && Number.isSafeInteger(entry.attempt) && Number(entry.attempt)>=1);
}
function isStoredProofRun(value:unknown):value is ProofRun {
  if(!isObj(value))return false;
  return Object.keys(value).every(k=>['run','owner','revision','at','contentVersion','contentHash','target','kind','dialect'].includes(k))&&
    typeof value.run==='string'&&draftUuid.test(value.run)&&typeof value.owner==='string'&&draftUuid.test(value.owner)&&
    typeof value.revision==='string'&&draftUuid.test(value.revision)&&typeof value.at==='number'&&Number.isFinite(value.at)&&
    Number.isSafeInteger(value.contentVersion)&&Number(value.contentVersion)>=0&&
    typeof value.contentHash==='string'&&/^[a-f0-9]{64}$/.test(value.contentHash)&&
    typeof value.target==='string'&&value.target.length>0&&value.target.length<=80&&(value.kind==='lesson'||value.kind==='test')&&
    (value.dialect==='north'||value.dialect==='central'||value.dialect==='south');
}
const proofKey=(run:ProofRun)=>run.kind==='test'?'kiem-tra:'+run.target:run.target;
function validDraftProof(draft:OwnedDraft,ownerId:string,key:string):boolean{
  const run=draft.proofRun;
  return run===undefined||(isStoredProofRun(run)&&run.owner===ownerId&&run.contentVersion===draft.contentVersion&&proofKey(run)===key);
}
function sameProofRun(a:ProofRun,b:ProofRun):boolean{
  return a.run===b.run&&a.owner===b.owner&&a.revision===b.revision&&a.at===b.at&&a.contentVersion===b.contentVersion&&
    a.contentHash===b.contentHash&&a.kind===b.kind&&a.target===b.target&&a.dialect===b.dialect;
}
function isStoredReceipt(value:unknown):value is ProofReceipt {
  if(!isObj(value)||!isStoredProofRun(value.run)||typeof value.lessonKey!=='string'||!validDraftKey(value.lessonKey)||
    proofKey(value.run)!==value.lessonKey)return false;
  return DiligenceFinish.safeParse({run:value.run.run,answers:value.answers}).success;
}
function scopeOwner(scope?:LessonDraftOwner):string|undefined {
  const owner=scope?.ownerId;
  return scope?.current() && scope.contentVersion===getContentVersion() && typeof owner==='string' && draftUuid.test(owner) &&
    (scope.kind==='account'||scope.kind==='guest') && !deletedDraftOwners.has(owner) ? owner : undefined;
}
function ownerEnvelope(scope?:LessonDraftOwner, raw:unknown=ownedLessonDraftsRaw):{root:NonNullable<ReturnType<typeof ownedRoot>>;envelope:OwnerEnvelope}|null {
  const id=scopeOwner(scope), root=ownedRoot(raw);
  if(!id||!root||!scope?.kind) return null;
  if(!Object.hasOwn(root.owners,id)) return {root,envelope:{version:1,ownerId:id,kind:scope.kind,drafts:{},receipts:{}}};
  const row=root.owners[id];
  if(!isObj(row)||row.version!==1||row.ownerId!==id||(row.kind!=='guest'&&row.kind!=='account')||
    !isObj(row.drafts)||!isObj(row.receipts)||Object.keys(row).some(k=>!['version','ownerId','kind','drafts','receipts'].includes(k))||
    !Object.entries(row.drafts).every(([key,draft])=>{
      if(!isStoredDraft(draft)||!key.startsWith(draft.contentVersion+'/'))return false;
      const lessonKey=key.slice(String(draft.contentVersion).length+1);
      return validDraftKey(lessonKey)&&validDraftProof(draft,id,lessonKey);
    })||
    !Object.entries(row.receipts).every(([key,receipt])=>isStoredReceipt(receipt)&&receipt.run.run===key&&receipt.run.owner===id)) return null;
  return {root,envelope:row as OwnerEnvelope};
}
function mutateOwned(scope:LessonDraftOwner|undefined, change:(row:OwnerEnvelope)=>OwnerEnvelope|null):boolean {
  const found=ownerEnvelope(scope);
  if(!found) return false;
  const row=change(found.envelope);
  if(!row) return false;
  ownedLessonDraftsRaw={...found.root,owners:{...found.root.owners,[row.ownerId]:row}};
  return true;
}
function mutateOwnedDraft(scope:LessonDraftOwner|undefined,key:string,draft?:OwnedDraft):boolean {
  if(!scope||!validDraftKey(key))return false;
  return mutateOwned(scope,row=>{
    const k=storedKey(scope,key), drafts={...row.drafts};
    if(draft===undefined){ if(!Object.hasOwn(drafts,k))return null; delete drafts[k]; }
    else if(draft.contentVersion===scope.contentVersion&&validDraftProof(draft,row.ownerId,key)){
      if(draft.proofRun&&scope.kind!=='account')return null;
      const prior=drafts[k]?.proofRun;
      // Once a ranked run is pinned, the same draft may advance locally but
      // may not replace its immutable server revision/ticket or strip proof.
      if(prior&&(!draft.proofRun||!sameProofRun(prior,draft.proofRun)))return null;
      drafts[k]=draft;
    }else return null;
    return {...row,drafts};
  });
}
const cloneJson = <T>(value:T):T=>JSON.parse(JSON.stringify(value)) as T;
export function getOwnedLessonDrafts(scope?:LessonDraftOwner):LearningState['drafts'] {
  if(!hydrated||!scope)return {};
  const drafts=ownerEnvelope(scope)?.envelope.drafts;
  if(!drafts)return {};
  const prefix=scope.contentVersion+'/';
  return Object.fromEntries(Object.entries(drafts).filter(([key,draft])=>key.startsWith(prefix)&&draft.contentVersion===scope.contentVersion)
    .map(([key,draft])=>[key.slice(prefix.length),cloneJson(draft)]));
}
export async function loadLessonDraft(lessonId:string,scope?:LessonDraftOwner):Promise<SessionState|undefined>{
  await hydrate();
  if(!validDraftKey(lessonId))return undefined;
  const drafts=getOwnedLessonDrafts(scope);
  return Object.hasOwn(drafts,lessonId)?drafts[lessonId]:undefined;
}
export function saveLessonDraft(lessonId:string,draft:SessionState,scope?:LessonDraftOwner):void {
  if(!scopeOwner(scope)||!scope)return;
  let value:unknown;
  try{value=cloneJson({...draft,contentVersion:scope.contentVersion});}catch{return;}
  if(!isStoredDraft(value))return;
  runMutation(()=>{
    if(!mutateOwnedDraft(scope,lessonId,value))return false;
    state={...state};
  });
}
/** Before a ranked question or finish request, confirm the exact captured row is durable, not
 * just a successful no-op of the generic storage queue. */
export async function persistRankedDraft(lessonId:string,draft:SessionState,scope:LessonDraftOwner):Promise<boolean>{
  try{
    await waitForLearningHydration();
    const captured=cloneJson({...draft,contentVersion:scope.contentVersion});
    if(!isStoredDraft(captured)||!mutateOwnedDraft(scope,lessonId,captured))return false;
    state={...state}; emit(); await writeSnapshot();
    const disk=JSON.parse((await AsyncStorage.getItem(STORAGE_KEY))??'null');
    const actual=scope.current()&&ownerEnvelope(scope,disk?.ownedLessonDrafts??null)?.envelope.drafts[storedKey(scope,lessonId)];
    return Boolean(actual&&JSON.stringify(actual)===JSON.stringify(captured));
  }catch{return false;}
}
export function listLessonProofReceipts(lessonKey:string,scope:LessonDraftOwner):ProofReceipt[]{
  const receipts=ownerEnvelope(scope)?.envelope.receipts;
  if(!hydrated||!receipts)return [];
  return Object.values(receipts).filter(x=>x.lessonKey===lessonKey&&x.run.contentVersion===scope.contentVersion).map(cloneJson);
}
export async function persistLessonProofReceipt(receipt:ProofReceipt,scope:LessonDraftOwner):Promise<boolean>{
  try {
    await waitForLearningHydration();
    const value=cloneJson(receipt);
    if(scope.kind!=='account'||!isStoredReceipt(value)||value.run.owner!==scopeOwner(scope)||value.run.contentVersion!==scope.contentVersion)return false;
    if(!mutateOwned(scope,row=>{
      const prior=row.receipts[value.run.run];
      // An exact retry can read the same intent, but never change it to other answers.
      if(prior&&JSON.stringify(prior)!==JSON.stringify(value))return null;
      if(!prior){
        const bound=row.drafts[storedKey(scope,value.lessonKey)]?.proofRun;
        // First intent needs the same previously persisted proof. An already
        // durable exact retry remains allowed after the draft was completed.
        if(!bound||!sameProofRun(bound,value.run)||Object.keys(row.receipts).length>=256)return null;
      }
      return {...row,receipts:{...row.receipts,[value.run.run]:value}};
    }))return false;
    state={...state}; emit(); await writeSnapshot();
    const disk=JSON.parse((await AsyncStorage.getItem(STORAGE_KEY))??'null');
    const actual=scope.current()&&ownerEnvelope(scope,disk?.ownedLessonDrafts??null)?.envelope.receipts[value.run.run];
    return Boolean(actual&&JSON.stringify(actual)===JSON.stringify(value));
  }catch{return false;}
}
export async function acknowledgeLessonProofReceipt(receipt:ProofReceipt,scope:LessonDraftOwner):Promise<void>{
  if(!mutateOwned(scope,row=>{
    if(JSON.stringify(row.receipts[receipt.run.run])!==JSON.stringify(receipt))return null;
    const receipts={...row.receipts};delete receipts[receipt.run.run];return {...row,receipts};
  }))return;
  state={...state};emit(); await writeSnapshot();
}
export async function clearConfirmedOwnerDrafts(marker:OwnerDeletionMarker):Promise<void>{
  const id=marker.ownerId;
  if(!draftUuid.test(id)||marker.phase!=='confirmed')throw Error('owner-draft-deletion-unconfirmed');
  const verifyMarker=async()=>{
    const saved=await readOwnerDeletionMarker(AsyncStorage,id);
    if(saved?.phase!=='confirmed'||saved.operationId!==marker.operationId||saved.kind!==marker.kind)
      throw Error('owner-draft-deletion-unconfirmed');
  };
  const ownedRow=(row:unknown)=>isObj(row)&&row.version===1&&row.ownerId===id&&
    (row.kind==='guest'||row.kind==='account');
  await verifyMarker();
  deletedDraftOwners.add(id);
  await waitForLearningHydration();
  const root=ownedRoot();
  if(!root)throw Error('owner-draft-storage-read');
  if(Object.hasOwn(root.owners,id)){
    if(!ownedRow(root.owners[id]))throw Error('owner-draft-deletion-unverified');
    const owners={...root.owners};delete owners[id];
    ownedLessonDraftsRaw={...root,owners};state={...state};
    for(const fn of listeners)fn();
  }
  // Serialize with every ordinary snapshot. A prior acknowledged no-op may
  // leave the confirmed owner's row on disk after the memory fence removed it.
  // Re-read and remove just that proven row, never rewrite foreign/public or
  // original unowned fields from a cached whole-store snapshot.
  const cleanup=writing.then(async()=>{
    await verifyMarker();
    const raw=await AsyncStorage.getItem(STORAGE_KEY);
    if(raw===null){await verifyMarker();return;}
    const disk:unknown=JSON.parse(raw);
    if(!isObj(disk))throw Error('owner-draft-deletion-unverified');
    if(!Object.hasOwn(disk,'ownedLessonDrafts')){await verifyMarker();return;}
    const savedRoot=ownedRoot(disk.ownedLessonDrafts??null);
    if(!savedRoot)throw Error('owner-draft-deletion-unverified');
    if(!Object.hasOwn(savedRoot.owners,id)){await verifyMarker();return;}
    if(!ownedRow(savedRoot.owners[id]))throw Error('owner-draft-deletion-unverified');
    const owners={...savedRoot.owners};delete owners[id];
    const expected=JSON.stringify({...disk,ownedLessonDrafts:{...savedRoot,owners}});
    await verifyMarker();
    if(await AsyncStorage.getItem(STORAGE_KEY)!==raw)throw Error('owner-draft-deletion-unverified');
    await AsyncStorage.setItem(STORAGE_KEY,expected);
    if(await AsyncStorage.getItem(STORAGE_KEY)!==expected)throw Error('owner-draft-deletion-unverified');
    await verifyMarker();
  });
  writing=cleanup.catch(()=>undefined);
  await cleanup;
}
function draftScopeCurrent(scope?:LessonDraftOwner):boolean{
  return !scope || scope.current()&&scope.contentVersion===getContentVersion()&&(scope.ownerId===null||scopeOwner(scope)!==undefined);
}
export function finishTestOut(unitId: string, passed: boolean, now = new Date(), scope?:LessonDraftOwner): number {
  if(!draftScopeCurrent(scope))return 0;
  const optimisticXp = passed && !state.testedOut[unitId] ? 30 : 0;
  const at = now.toISOString();
  const today = dayKey(now);
  runMutation(() => {
    if(!draftScopeCurrent(scope))return false;
    mutateOwnedDraft(scope,`kiem-tra:${unitId}`);
    const xp = passed && !state.testedOut[unitId] ? 30 : 0;
    if (xp) {
      state = {
        ...state,
        testedOut: { ...state.testedOut, [unitId]: at },
        xpByDay: { ...state.xpByDay, [today]: (state.xpByDay[today] ?? 0) + xp },
      };
    } else {
      state = { ...state };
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

/** Owner-confirmed producer: store the original event IDs in the same durable
 * snapshot as the changed balance/calendar. No XP, inferred imported flags or
 * generic learning event. The sync owner checks its generation again in guard.
 */
export async function settleOwnedFreezes(
  ownerId: string, guard: () => boolean, makeId: () => string, now = new Date(),
): Promise<number> {
  const initial = await waitForLearningHydration();
  if (!guard() || (initial.pendingFreezeSpends ?? []).some(row => row.ownerId !== ownerId)) throw new Error('freeze-owner-changed');
  if (!applyStreakFreezes({ learned:initial.xpByDay, frozenDays:initial.frozenDays, freezes:initial.freezes }, now).used) return 0;
  let used = 0;
  await applySyncedLearningState(current => {
    if (!guard()) throw new Error('freeze-owner-changed');
    if (!ownerId || ownerId.length > 128) throw new Error('freeze-owner-required');
    const pending = current.pendingFreezeSpends ?? [];
    if (pending.some(row => row.ownerId !== ownerId)) throw new Error('freeze-owner-changed');
    const r = applyStreakFreezes({ learned: current.xpByDay, frozenDays: current.frozenDays, freezes: current.freezes }, now);
    if (!r.used) return current;
    if (pending.length + r.used > MAX_PENDING_FREEZE_SPENDS) throw new Error('freeze-pending-full');
    const at = now.toISOString();
    const added = r.frozenDays.filter(day => !current.frozenDays.includes(day));
    const rows = [...pending, ...added.map(day => ({ ownerId, clientEventId: makeId(), at, day }))];
    const validated = readFreezeSpends(rows, r.frozenDays);
    used = r.used;
    return { ...current, frozenDays:r.frozenDays, freezes:r.freezes, pendingFreezeSpends:validated };
  });
  return used;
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
  quest?: { unitId: string },
  scope?:LessonDraftOwner,
): { xp: number; freezeEarned: boolean } {
  if(!draftScopeCurrent(scope))return {xp:0,freezeEarned:false};
  const xp = lessonXp(score);
  const acc = score.total > 0 ? score.firstTryCorrect / score.total : 0;
  const today = dayKey(now);
  const at = now.toISOString();
  const apply = () => {
    if(!draftScopeCurrent(scope))return false;
    const prev = state.lessons[lessonId];
    const prevDone = state.lessonsDone;
    const nextDone = prevDone + 1;
    const milestones =
      Math.floor(nextDone / LESSONS_PER_FREEZE) -
      Math.floor(prevDone / LESSONS_PER_FREEZE);
    const nextFreezes = Math.min(MAX_FREEZES, state.freezes + Math.max(0, milestones));
    const freezeEarned = nextFreezes > state.freezes;
    mutateOwnedDraft(scope,lessonId);
    const previousDayCounts = state.lessonsByDay;
    const questUnit = quest && getCourse().units.find(unit => unit.id === quest.unitId);
    const eligibleLesson = questUnit && questUnit.reviewed && !isIntroUnit(questUnit) &&
      score.total > 0 && questUnit.lessons.some(lesson => lesson.id === lessonId && !lesson.roleplay);
    // As on Web, going back in time must not replace a later actual quest marker.
    const latestQuestDay = [state.lessonQuestDay, state.reviewedQuestDay, state.advancedQuestDay]
      .filter((day): day is string => typeof day === 'string').sort().at(-1);
    const markQuest = eligibleLesson && (!latestQuestDay || latestQuestDay <= today);

    state = {
      ...state,
      lessonsDone: nextDone,
      lessonsByDay: boundedLessonDays({ ...(previousDayCounts ?? {}), [today]: (previousDayCounts?.[today] ?? 0) + 1 }),
      lessonsByDaySince: previousDayCounts ? state.lessonsByDaySince : today,
      lessonQuestDay: markQuest ? today : state.lessonQuestDay,
      advancedQuestDay: markQuest && !prev && !state.testedOut[questUnit!.id] ? today : state.advancedQuestDay,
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

export function recordTone(tone: string, score: number, now = new Date()): void {
  const rounded = Math.round(score);
  runMutation(() => {
    const prev = state.toneStats[tone] ?? { n: 0, sum: 0 };
    const toneWeek = nextToneWeek(state.toneWeek, state.toneStats, now);
    state = {
      ...state,
      toneStats: {
        ...state.toneStats,
        [tone]: { n: prev.n + 1, sum: prev.sum + rounded },
      },
      toneWeek,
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
    const hasToneScore = Boolean(tone && score !== undefined);
    const toneWeek = hasToneScore
      ? nextToneWeek(state.toneWeek, state.toneStats, now)
      : state.toneWeek;
    state = {
      ...state,
      attempts: [...state.attempts, { skill, itemRef, correct, score, at }].slice(-MAX_ATTEMPTS),
      mistakes: !correct && mistakeKey ? [...mistakes, { key: mistakeKey, at }].slice(-MAX_MISTAKES) : mistakes,
      toneStats: hasToneScore && tone && score !== undefined
        ? { ...state.toneStats, [tone]: { n: (stats ? stats.n : 0) + 1, sum: (stats ? stats.sum : 0) + Math.round(score) } }
        : state.toneStats,
      toneWeek,
      srs: card && schedule
        ? { ...state.srs, [itemRef]: { ...card, ...schedule, dueAt: schedule.dueAt.toISOString() } }
        : state.srs,
    };
  });
}
