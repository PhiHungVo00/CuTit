/**
 * Luật của phòng tập thanh điệu (GĐ2) + kho AsyncStorage —
 * port nguyên văn từ `apps/mfe-speech-lab/src/gym/toneGymModel.ts` và `gymStore.ts`.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { getToneSets, type ToneSet } from '../../../../packages/content/src/pitch/toneSets';
import type { ToneId } from '../../../../packages/content/src/pitch/PitchReferenceFlyweight';

const STORAGE_KEY = 'cutit_rn_tone_gym_v1';
export const TONES: readonly ToneId[] = ['ngang', 'huyen', 'sac', 'hoi', 'nga', 'nang'];
export const START_MS = 5000;
const MIN_MS = 1500;
const MAX_MS = 6000;
const KEEP_DAYS = 30;

export interface ToneOption {
  tone: ToneId;
  vi: string;
  en: string;
}

export interface MinimalPairQuestion {
  setId: string;
  word: string;
  answer: ToneId;
  options: ToneOption[];
}

export type ListenByDay = Record<
  string,
  Partial<Record<ToneId, { n: number; c: number }>>
>;

export interface ToneProgressRow {
  tone: ToneId;
  speakAvg: number | null;
  listenRate: number | null;
  trend: (number | null)[];
}

function rng(seed: number): () => number {
  let s = Math.abs(Math.floor(seed)) % 2147483646 || 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

const formsOf = (s: ToneSet): ToneOption[] =>
  TONES.filter(t => s.forms[t]).map(t => ({ tone: t, ...s.forms[t]! }));

const pick = <T,>(arr: readonly T[], r: () => number): T =>
  arr[Math.floor(r() * arr.length)];

function shuffle<T>(arr: readonly T[], r: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function minimalPairQuestion(seed: number, sets: readonly ToneSet[] = getToneSets()): MinimalPairQuestion | undefined {
  const r = rng(seed);
  const eligible = sets.filter(set => formsOf(set).length >= 2);
  if (!eligible.length) return undefined;
  const set = pick(eligible, r);
  const n = r() < 0.5 ? 2 : 3;
  const options = shuffle(formsOf(set), r).slice(0, n);
  const answer = pick(options, r);
  return { setId: set.id, word: answer.vi, answer: answer.tone, options };
}

export function catchToneRound(
  seed: number,
  n = 10,
  sets: readonly ToneSet[] = getToneSets(),
): { word: string; tone: ToneId }[] {
  const r = rng(seed);
  const all = sets.flatMap(s =>
    formsOf(s).map(f => ({ word: f.vi, tone: f.tone })),
  );
  return all.length ? Array.from({ length: n }, () => pick(all, r)) : [];
}

export function nextTimeLimit(ms: number, correct: boolean): number {
  return Math.round(Math.min(MAX_MS, Math.max(MIN_MS, ms * (correct ? 0.85 : 1.15))));
}

export const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function recordListen(
  byDay: ListenByDay,
  tone: ToneId,
  correct: boolean,
  now = new Date(),
): ListenByDay {
  const day = localDay(now);
  const cur = byDay[day]?.[tone] ?? { n: 0, c: 0 };
  const next: ListenByDay = {
    ...byDay,
    [day]: {
      ...byDay[day],
      [tone]: { n: cur.n + 1, c: cur.c + (correct ? 1 : 0) },
    },
  };
  const keep = Object.keys(next).sort().slice(-KEEP_DAYS);
  return Object.fromEntries(keep.map(k => [k, next[k]]));
}

export function toneProgress(
  toneStats: Record<string, { n: number; sum: number }>,
  byDay: ListenByDay,
  now = new Date(),
): ToneProgressRow[] {
  const days = Array.from({ length: 7 }, (_, i) =>
    localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i)),
  );
  return TONES.map(tone => {
    const s = toneStats[tone];
    let n = 0;
    let c = 0;
    for (const d of Object.values(byDay)) {
      n += d[tone]?.n ?? 0;
      c += d[tone]?.c ?? 0;
    }
    const trend = days.map(d => {
      const x = byDay[d]?.[tone];
      return x && x.n ? x.c / x.n : null;
    });
    return {
      tone,
      speakAvg: s && s.n ? Math.round(s.sum / s.n) : null,
      listenRate: n ? c / n : null,
      trend,
    };
  });
}

let gymState: ListenByDay = {};
let hydrated = false;
let hydrating: Promise<void> | null = null;
const listeners = new Set<() => void>();
const pendingListens: Array<(state: ListenByDay) => ListenByDay> = [];
let writes = Promise.resolve();

function emit() {
  for (const fn of listeners) fn();
}

function hydrate(): Promise<void> {
  if (hydrated) return Promise.resolve();
  if (hydrating) return hydrating;
  hydrating = AsyncStorage.getItem(STORAGE_KEY)
    .then(raw => {
      if (raw !== null) {
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Invalid tone gym storage');
        }
        gymState = parsed as ListenByDay;
      }
      hydrated = true;
      if (pendingListens.length) {
        for (const record of pendingListens.splice(0)) gymState = record(gymState);
        saveListens();
      }
      emit();
    })
    .catch(() => {
      console.warn('Không đọc được lịch sử luyện thanh điệu.');
    })
    .finally(() => {
      hydrating = null;
    });
  return hydrating;
}

function saveListens() {
  const snapshot = JSON.stringify(gymState);
  writes = writes.then(() => AsyncStorage.setItem(STORAGE_KEY, snapshot)).catch(() => {
    console.warn('Không lưu được lịch sử luyện thanh điệu.');
  });
}

export function recordGymListen(tone: ToneId, correct: boolean): void {
  if (!hydrated) {
    pendingListens.push(state => recordListen(state, tone, correct));
    void hydrate();
    return;
  }
  gymState = recordListen(gymState, tone, correct);
  emit();
  saveListens();
}

export function useGymByDay(): ListenByDay {
  const [snap, setSnap] = useState<ListenByDay>(gymState);
  useEffect(() => {
    void hydrate();
    const onChange = () => setSnap(gymState);
    listeners.add(onChange);
    if (hydrated) setSnap(gymState);
    return () => {
      listeners.delete(onChange);
    };
  }, []);
  return snap;
}

export async function resetGymListens(): Promise<void> {
  await hydrating;
  pendingListens.length = 0;
  gymState = {};
  hydrated = true;
  emit();
  writes = writes.catch(() => undefined).then(() => AsyncStorage.removeItem(STORAGE_KEY));
  await writes;
}
