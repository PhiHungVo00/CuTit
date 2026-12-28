/**
 * Đồng bộ tiến độ local-first cho React Native — cùng hợp đồng `/v1/sync` và cùng luật bóng/hàng đợi
 * như `packages/state/src/sync.ts`.
 *
 * Bảo đảm không mất dữ liệu cục bộ:
 * - Mọi thay đổi ghi xuống AsyncStorage ngay rồi đưa vào outbox lưu bền (`cutit_rn_sync_v1`).
 * - Chỉ áp snapshot máy chủ khi outbox đã gửi xong (0 sự kiện chờ).
 * - Khi hợp nhất (`replace = false`), XP/giây học lấy max theo ngày, bài học lấy điểm cao nhất,
 *   thẻ SRS/vượt unit/huy hiệu lấy hợp, lượt làm bài gộp theo thời gian không trùng lặp.
 * - Khi dùng mã khôi phục (`pullAndReplace`), chỉ thay dữ liệu cục bộ sau khi `switchAccount()` thành công.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { request } from '@vietlearning/api-client';
import {
  SyncResponseSchema,
  type ProgressSnapshot,
  type SyncEvent,
} from '@vietlearning/contracts/api';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import {
  getCachedSpeechPreferences,
  getSpeechPreferences,
  setSpeechPreferences,
  subscribeSpeechPreferences,
  type Dialect,
} from '../audio/playSample';
import { clearAccountExports } from '../auth/accountExport';
import { clearLocalAccountData } from '../auth/localAccountData';
import { session } from '../auth/session';
import {
  applySyncedLearningState,
  resetLearningState,
  subscribeLearningChanges,
  waitForLearningHydration,
  retryLearningSave,
  type LearningState,
  type LessonRecord,
  type SrsCard,
} from '../lesson/learningStore';
import {
  applySyncedDeviceSettings,
  getDeviceSettings,
  readDeviceSettings,
  subscribeDeviceSettingsChanges,
  type DeviceSettings,
} from '../more/deviceSettings';

const SYNC_STORAGE_KEY = 'cutit_rn_sync_v1';
const BATCH = 200;
const OUTBOX_MAX = 5000;
const MAX_UNACKED_BATCH_ATTEMPTS = 3;
const TESTOUT = 'testout:';
const XP_EVENT_MAX = 1000;
const MAX_ATTEMPTS = 1000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const BADGE_RE = /^[\w.:-]{1,60}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T/;

const VALID_SKILLS = new Set([
  'pronunciation',
  'honorific',
  'drill',
  'sentence',
  'dialect',
  'vision',
  'conversation',
]);

type ValidSkill =
  | 'pronunciation'
  | 'honorific'
  | 'drill'
  | 'sentence'
  | 'dialect'
  | 'vision'
  | 'conversation';

/** Phiên bản nội dung hộp đồng ý khớp `packages/state/src/index.ts`. */
export const CONSENT_VERSIONS: Record<string, string> = {
  voice: '4',
  camera: '2',
  live: '1',
  liveVideo: '1',
};

interface ProfilePayload {
  onboarded: boolean;
  level: number;
  goal: string | null;
  nativeLang: string;
  dialect: Dialect;
}

interface PreferencesPayload {
  voiceId: string;
  speed: number;
  dialect: Dialect;
  correctionLevel: 'gentle' | 'strict' | 'off';
  persona: string;
  uiLanguage: 'vi' | 'en';
}

interface Shadow {
  profile: ProfilePayload;
  preferences: PreferencesPayload;
  srs: Record<string, string>;
  activity: Record<string, number>;
  consents: string[];
  attemptCursor: string | null;
}

interface ProgressShadow {
  xpByDay: Record<string, number>;
  lessons: Record<string, number>;
  testedOut: string[];
  badges: string[];
  scalars: string;
}

interface Persisted {
  owner: string | null;
  outbox: SyncEvent[];
  failedEvents?: SyncEvent[];
  batchUnacked?: {
    key: string;
    count: number;
  };
  shadow: Shadow;
  progressShadow: ProgressShadow;
  lastSyncAt: string | null;
  replacePending?: boolean;
  signOut?: { userId: string; everywhere: boolean };
}

export interface SyncStatus {
  pending: number;
  failed: number;
  lastSyncAt: string | null;
  syncing: boolean;
  error: string | null;
  ready: boolean;
  signOutPending: boolean;
}

type NewSyncEvent =
  | Omit<Extract<SyncEvent, { type: 'profile.set' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'preferences.set' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'srs.upsert' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'attempt.add' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'activity.set' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'consent.grant' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'consent.revoke' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'xp.add' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'lesson.progress' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'achievement.earn' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'progress.set' }>, 'clientEventId' | 'at'>;

function uuid(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (b: Uint8Array) => Uint8Array } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const scoreOf = (best: number) => clamp(Math.round((Number.isFinite(best) ? best : 0) * 100), 0, 100);
const toSkill = (s: string): ValidSkill => (VALID_SKILLS.has(s) ? (s as ValidSkill) : 'drill');
const toIso = (s: string): string => {
  if (ISO_RE.test(s) && !Number.isNaN(Date.parse(s))) return new Date(s).toISOString();
  return new Date().toISOString();
};
const toDialect = (d?: string): Dialect =>
  d === 'central' || d === 'south' ? d : 'north';

function profileOf(learning: LearningState): ProfilePayload {
  const ob = learning.onboarding;
  return {
    onboarded: Boolean(ob),
    level: clamp(Math.round(ob?.level ?? 1), 1, 6),
    goal: ob?.goal ? ob.goal.slice(0, 40) : null,
    nativeLang: ob?.nativeLang && ob.nativeLang.length >= 2 ? ob.nativeLang.slice(0, 12) : 'en',
    dialect: toDialect(ob?.dialect),
  };
}

function preferencesOf(device: DeviceSettings): PreferencesPayload {
  const speech = getCachedSpeechPreferences();
  return {
    voiceId: speech.voiceId || 'vi-VN-Standard-A',
    speed: clamp(Number.isFinite(speech.speed) ? speech.speed : 1, 0.5, 2.0),
    dialect: toDialect(speech.dialect),
    correctionLevel: device.correctionLevel,
    persona: device.persona,
    uiLanguage: device.uiLanguage === 'en' ? 'en' : 'vi',
  };
}

function consentsOf(device: DeviceSettings): Record<string, boolean> {
  return {
    voice: device.voiceConsent,
    camera: device.cameraConsent,
    live: device.liveConsent,
    liveVideo: device.liveVideoConsent,
  };
}

function cardJson(c: SrsCard): string {
  return JSON.stringify([c.front, c.back, c.source, c.ease, c.intervalDays, c.repetitions, c.dueAt]);
}

function defaultProfile(): ProfilePayload {
  return { onboarded: false, level: 1, goal: null, nativeLang: 'en', dialect: 'north' };
}

function defaultPreferences(): PreferencesPayload {
  return {
    voiceId: 'vi-VN-Standard-A',
    speed: 1,
    dialect: 'north',
    correctionLevel: 'gentle',
    persona: 'be_cu_tit',
    uiLanguage: 'vi',
  };
}

function freshPersisted(): Persisted {
  return {
    owner: null,
    outbox: [],
    failedEvents: [],
    shadow: {
      profile: defaultProfile(),
      preferences: defaultPreferences(),
      srs: {},
      activity: {},
      consents: [],
      attemptCursor: null,
    },
    progressShadow: {
      xpByDay: {},
      lessons: {},
      testedOut: [],
      badges: [],
      scalars: JSON.stringify([0, 0, 10]),
    },
    lastSyncAt: null,
  };
}

function coalesceKey(e: SyncEvent): string | null {
  switch (e.type) {
    case 'profile.set':
    case 'preferences.set':
    case 'progress.set':
      return e.type;
    case 'srs.upsert':
      return `srs:${e.card.itemRef}`;
    case 'activity.set':
      return `activity:${e.day}`;
    case 'lesson.progress':
      return `lesson:${e.lessonId}`;
    default:
      return null;
  }
}

let rec: Persisted = freshPersisted();
let started = false;
let lifecycle = 0;
let loading: Promise<boolean> | undefined;
let storageError: string | null = null;
let ready = false;
let syncing = false;
let applying = false;
let switching = false;
let pausedReason: 'update-required' | null = null;
let lastError: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let pullInterval: ReturnType<typeof setInterval> | undefined;
let backoff = 0;
let inflight: Promise<boolean> | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();
let unsubs: (() => void)[] = [];
let statusSnapshot: SyncStatus = {
  pending: 0,
  failed: 0,
  lastSyncAt: null,
  syncing: false,
  error: null,
  ready: false,
  signOutPending: false,
};

const listeners = new Set<() => void>();

function sessionErrorKind(err: unknown): 'session-reset' | 'session-read' {
  return (err as { code?: string } | null)?.code === 'E_SECURE_STORAGE_RESET'
    ? 'session-reset'
    : 'session-read';
}

function notify() {
  statusSnapshot = {
    pending: rec.outbox.length,
    failed: rec.failedEvents?.length ?? 0,
    lastSyncAt: rec.lastSyncAt,
    syncing,
    error: storageError ?? lastError,
    ready,
    signOutPending: Boolean(rec.signOut),
  };
  for (const fn of listeners) fn();
}

function save(): Promise<boolean> {
  if (!ready) return Promise.resolve(false);
  const payload = JSON.stringify(rec);
  const saved = writeQueue.then(async () => {
    try {
      await AsyncStorage.setItem(SYNC_STORAGE_KEY, payload);
      if (storageError === 'storage-write') {
        storageError = null;
        notify();
      }
      return true;
    } catch {
      storageError = 'storage-write';
      notify();
      return false;
    }
  });
  writeQueue = saved;
  return saved;
}

function pushEvent(e: SyncEvent) {
  const key = coalesceKey(e);
  if (key) rec.outbox = rec.outbox.filter(x => coalesceKey(x) !== key);
  rec.outbox.push(e);
  if (rec.outbox.length > OUTBOX_MAX) {
    rec.outbox.splice(0, rec.outbox.length - OUTBOX_MAX);
  }
}

function schedule(ms: number) {
  if (!started || pausedReason || switching) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    void flush();
  }, ms);
}

function loadAll(): Promise<boolean> {
  if (ready) return Promise.resolve(true);
  loading ??= (async () => {
    try {
      await Promise.all([waitForLearningHydration(), readDeviceSettings(), getSpeechPreferences()]);
      const raw = await AsyncStorage.getItem(SYNC_STORAGE_KEY);
      if (raw !== null) {
        const parsed = JSON.parse(raw) as Partial<Persisted>;
        if (!parsed || !Array.isArray(parsed.outbox) ||
            !parsed.shadow || typeof parsed.shadow !== 'object' || Array.isArray(parsed.shadow)) {
          throw new Error('Invalid sync storage');
        }
        const base = freshPersisted();
        rec = {
          owner: parsed.owner ?? null,
          outbox: parsed.outbox,
          failedEvents: Array.isArray(parsed.failedEvents) ? parsed.failedEvents : [],
          batchUnacked:
            parsed.batchUnacked &&
            typeof parsed.batchUnacked.key === 'string' &&
            typeof parsed.batchUnacked.count === 'number'
              ? parsed.batchUnacked
              : undefined,
          shadow: { ...base.shadow, ...parsed.shadow },
          progressShadow: { ...base.progressShadow, ...parsed.progressShadow },
          lastSyncAt: parsed.lastSyncAt ?? null,
          replacePending: parsed.replacePending,
          signOut: typeof parsed.signOut?.userId === 'string' && typeof parsed.signOut.everywhere === 'boolean'
            ? parsed.signOut : undefined,
        };
      }
      ready = true;
      storageError = null;
      return true;
    } catch {
      storageError = 'storage-read';
      return false;
    } finally {
      loading = undefined;
      notify();
    }
  })();
  return loading;
}

async function scan(triggerFlush = true) {
  if (!ready || applying || switching || rec.replacePending) return;
  const learning = await waitForLearningHydration();
  if (applying || switching || rec.replacePending) return;
  const device = getDeviceSettings();
  const sh = rec.shadow;
  const psh = rec.progressShadow;
  const at = new Date().toISOString();
  const make = (body: NewSyncEvent, eventAt?: string): SyncEvent =>
    ({ ...body, clientEventId: uuid(), at: eventAt ?? at }) as SyncEvent;

  let changed = false;

  const profile = profileOf(learning);
  if (!sameJson(profile, sh.profile)) {
    pushEvent(make({ type: 'profile.set', profile }));
    sh.profile = profile;
    changed = true;
  }

  const prefs = preferencesOf(device);
  if (!sameJson(prefs, sh.preferences)) {
    pushEvent(make({ type: 'preferences.set', preferences: prefs }));
    sh.preferences = prefs;
    changed = true;
  }

  for (const card of Object.values(learning.srs)) {
    if (!card.itemRef || card.itemRef.length > 120) continue;
    const j = cardJson(card);
    if (sh.srs[card.itemRef] === j) continue;
    pushEvent(
      make({
        type: 'srs.upsert',
        card: {
          itemRef: card.itemRef,
          front: card.front.slice(0, 300),
          back: card.back.slice(0, 300),
          source: toSkill(card.source),
          ease: clamp(Math.round(card.ease), 100, 1000),
          intervalDays: clamp(Math.round(card.intervalDays), 0, 36500),
          repetitions: clamp(Math.round(card.repetitions), 0, 10000),
          dueAt: toIso(card.dueAt),
        },
      }),
    );
    sh.srs[card.itemRef] = j;
    changed = true;
  }

  for (const [day, seconds] of Object.entries(learning.studySecondsByDay)) {
    if (!DAY_RE.test(day) || sh.activity[day] === seconds || !(seconds > 0)) continue;
    pushEvent(make({ type: 'activity.set', day, seconds: clamp(Math.round(seconds), 0, 86400) }));
    sh.activity[day] = seconds;
    changed = true;
  }

  const consents = consentsOf(device);
  for (const key of Object.keys(CONSENT_VERSIONS)) {
    if (consents[key] && !sh.consents.includes(key)) {
      pushEvent(make({ type: 'consent.grant', key, version: CONSENT_VERSIONS[key] }));
      sh.consents.push(key);
      changed = true;
    } else if (!consents[key] && sh.consents.includes(key)) {
      pushEvent(make({ type: 'consent.revoke', key }));
      sh.consents = sh.consents.filter(k => k !== key);
      changed = true;
    }
  }

  const freshAttempts = learning.attempts.filter(
    a => !sh.attemptCursor || a.at > sh.attemptCursor,
  );
  for (const a of freshAttempts) {
    const attemptAt = toIso(a.at);
    const score =
      typeof a.score === 'number' && Number.isFinite(a.score)
        ? clamp(a.score, 0, 100)
        : undefined;
    pushEvent(
      make(
        {
          type: 'attempt.add',
          attempt: {
            skill: toSkill(a.skill),
            correct: Boolean(a.correct),
            ...(score === undefined ? {} : { score }),
            at: attemptAt,
          },
        },
        attemptAt,
      ),
    );
    changed = true;
  }
  if (freshAttempts.length) {
    sh.attemptCursor = freshAttempts[freshAttempts.length - 1].at;
  }

  for (const [day, raw] of Object.entries(learning.xpByDay)) {
    const value = Math.round(raw);
    let delta = value - Math.round(psh.xpByDay[day] ?? 0);
    if (delta === 0) continue;
    psh.xpByDay[day] = value;
    changed = true;
    if (!DAY_RE.test(day)) continue;
    while (delta > 0) {
      const amount = Math.min(XP_EVENT_MAX, delta);
      pushEvent(make({ type: 'xp.add', source: 'path', amount, day }));
      delta -= amount;
    }
  }

  for (const [lessonId, l] of Object.entries(learning.lessons)) {
    const score = scoreOf(l.best);
    if ((psh.lessons[lessonId] ?? -1) >= score) continue;
    psh.lessons[lessonId] = score;
    changed = true;
    if (lessonId.length >= 1 && lessonId.length <= 80) {
      pushEvent(make({ type: 'lesson.progress', lessonId, status: 'completed', score }));
    }
  }

  for (const unit of Object.keys(learning.testedOut)) {
    if (psh.testedOut.includes(unit)) continue;
    psh.testedOut.push(unit);
    changed = true;
    const lessonId = TESTOUT + unit;
    if (lessonId.length <= 80) {
      pushEvent(make({ type: 'lesson.progress', lessonId, status: 'completed', score: 100 }));
    }
  }

  for (const badge of learning.badges) {
    if (psh.badges.includes(badge)) continue;
    psh.badges.push(badge);
    changed = true;
    if (BADGE_RE.test(badge)) {
      pushEvent(make({ type: 'achievement.earn', key: badge }));
    }
  }

  const scalars = JSON.stringify([learning.lessonsDone, learning.freezes, 10]);
  if (scalars !== psh.scalars) {
    psh.scalars = scalars;
    changed = true;
    pushEvent(
      make({
        type: 'progress.set',
        lessonsDone: Math.max(0, Math.floor(learning.lessonsDone)),
        freezes: clamp(Math.floor(learning.freezes), 0, 2),
        dailyGoal: 10,
      }),
    );
  }

  if (changed) {
    save();
    notify();
    if (triggerFlush && rec.outbox.length) schedule(2000);
  }
}

async function applySnapshot(snap: ProgressSnapshot, replace: boolean) {
  applying = true;
  try {
    await applySyncedLearningState(current => {
      const srs: Record<string, SrsCard> = replace ? {} : { ...current.srs };
      for (const c of snap.srs) {
        srs[c.itemRef] = { ...c };
      }

      const studySecondsByDay: Record<string, number> = replace
        ? {}
        : { ...current.studySecondsByDay };
      for (const [d, sec] of Object.entries(snap.activity)) {
        studySecondsByDay[d] = Math.max(studySecondsByDay[d] ?? 0, sec);
      }

      const xpByDay: Record<string, number> = replace ? {} : { ...current.xpByDay };
      for (const [d, xp] of Object.entries(snap.xp.byDay)) {
        xpByDay[d] = replace ? xp : Math.max(xpByDay[d] ?? 0, xp);
      }

      const lessons: Record<string, LessonRecord> = replace ? {} : { ...current.lessons };
      const testedOut: Record<string, string> = replace ? {} : { ...current.testedOut };
      const nowIso = new Date().toISOString();
      for (const l of snap.lessons) {
        if (l.status !== 'completed') continue;
        if (l.lessonId.startsWith(TESTOUT)) {
          const unit = l.lessonId.slice(TESTOUT.length);
          testedOut[unit] ??= l.completedAt ?? nowIso;
          continue;
        }
        const best = clamp((l.bestScore ?? 0) / 100, 0, 1);
        const prev = lessons[l.lessonId];
        lessons[l.lessonId] = prev
          ? { ...prev, best: Math.max(prev.best, best) }
          : { best, times: 1, at: l.completedAt ?? nowIso };
      }

      const badgeSet = new Set<string>(replace ? [] : current.badges);
      const badgeMeta: LearningState['badgeMeta'] = replace
        ? {}
        : { ...(current.badgeMeta ?? {}) };
      for (const a of snap.achievements) {
        badgeSet.add(a.key);
        if (!badgeMeta[a.key]) {
          badgeMeta[a.key] = { at: a.earnedAt ?? nowIso, seen: true };
        }
      }

      let attempts: LearningState['attempts'];
      if (replace) {
        attempts = snap.attempts.map(a => ({
          skill: a.skill,
          itemRef: a.skill,
          correct: a.correct,
          score: a.score,
          at: a.at,
        })).slice(-MAX_ATTEMPTS);
      } else {
        const byAt = new Map<string, LearningState['attempts'][number]>();
        for (const a of current.attempts) byAt.set(`${a.at}|${a.skill}`, a);
        for (const a of snap.attempts) {
          const key = `${a.at}|${a.skill}`;
          if (!byAt.has(key)) {
            byAt.set(key, {
              skill: a.skill,
              itemRef: a.skill,
              correct: a.correct,
              score: a.score,
              at: a.at,
            });
          }
        }
        attempts = [...byAt.values()]
          .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
          .slice(-MAX_ATTEMPTS);
      }

      const ps = snap.progressState;
      const onboarding = snap.profile?.onboarded
        ? {
            goal: snap.profile.goal ?? current.onboarding?.goal ?? 'daily',
            nativeLang: snap.profile.nativeLang,
            dialect: snap.profile.dialect,
            level: snap.profile.level,
            skipIntro: current.onboarding?.skipIntro ?? false,
          }
        : replace
          ? undefined
          : current.onboarding;

      return {
        ...current,
        xpByDay,
        studySecondsByDay,
        lessons,
        testedOut,
        badges: [...badgeSet],
        badgeMeta,
        knownAt: replace ? {} : { ...(current.knownAt ?? {}) },
        toneWeek: replace ? null : (current.toneWeek ?? null),
        srs,
        attempts,
        onboarding,
        lessonsDone: replace
          ? ps?.lessonsDone ?? Object.keys(lessons).length
          : Math.max(current.lessonsDone, ps?.lessonsDone ?? 0),
        freezes: replace
          ? ps?.freezes ?? 0
          : Math.max(current.freezes, ps?.freezes ?? 0),
      };
    });

    const serverConsentKeys = new Set(snap.consents.map(c => c.key));
    const devicePatch: Partial<DeviceSettings> = {};
    if (snap.preferences) {
      const p = snap.preferences;
      setSpeechPreferences(
        {
          dialect: toDialect(p.dialect),
          speed: clamp(p.speed, 0.5, 2.0),
          voiceId: p.voiceId,
        },
        false,
      );
      if (p.persona === 'be_cu_tit' || p.persona === 'co_giao') {
        devicePatch.persona = p.persona;
      }
      devicePatch.correctionLevel = p.correctionLevel;
      devicePatch.uiLanguage = p.uiLanguage === 'en' ? 'en' : 'vi';
    }
    if (replace || snap.consents.length > 0) {
      devicePatch.voiceConsent = serverConsentKeys.has('voice');
      devicePatch.cameraConsent = serverConsentKeys.has('camera');
      devicePatch.liveConsent = serverConsentKeys.has('live');
      devicePatch.liveVideoConsent = serverConsentKeys.has('liveVideo');
    }
    if (Object.keys(devicePatch).length) {
      await applySyncedDeviceSettings(devicePatch);
    }

    const learning = await waitForLearningHydration();
    const device = getDeviceSettings();
    rec.owner = snap.userId;
    rec.shadow = {
      profile: profileOf(learning),
      preferences: preferencesOf(device),
      srs: Object.fromEntries(Object.values(learning.srs).map(c => [c.itemRef, cardJson(c)])),
      activity: { ...learning.studySecondsByDay },
      consents: Object.keys(CONSENT_VERSIONS).filter(k => consentsOf(device)[k]),
      attemptCursor: learning.attempts.length
        ? learning.attempts[learning.attempts.length - 1].at
        : null,
    };
    rec.progressShadow = {
      xpByDay: { ...learning.xpByDay },
      lessons: Object.fromEntries(
        Object.entries(learning.lessons).map(([id, l]) => [id, scoreOf(l.best)]),
      ),
      testedOut: Object.keys(learning.testedOut),
      badges: [...learning.badges],
      scalars: JSON.stringify([learning.lessonsDone, learning.freezes, 10]),
    };
    save();
  } finally {
    applying = false;
  }
}

async function replaceFromServer() {
  const res = await request('/v1/sync', {
    method: 'POST',
    body: { events: [] },
    schema: SyncResponseSchema,
  });
  await applySnapshot(res.snapshot, true);
  rec.replacePending = false;
  rec.lastSyncAt = new Date().toISOString();
  save();
}

async function doFlush(pull: boolean): Promise<boolean> {
  if (!(await loadAll())) {
    schedule(5_000);
    return false;
  }
  if (switching || pausedReason) return false;
  try {
    await retryLearningSave();
  } catch {
    lastError = 'storage-write';
    notify();
    schedule(5_000);
    return false;
  }
  if (lastError === 'storage-write') {
    lastError = null;
    notify();
  }
  await scan(false);
  if (storageError === 'storage-write' && !(await save())) {
    schedule(5_000);
    return false;
  }
  let user: Awaited<ReturnType<typeof session.info>>;
  try {
    user = await session.info();
  } catch (err) {
    lastError = sessionErrorKind(err);
    notify();
    if (lastError !== 'session-reset') {
      backoff = Math.min(60_000, backoff ? backoff * 3 : 5_000);
      schedule(backoff);
    }
    return false;
  }
  if (switching || pausedReason) return false;
  if (!user && (!pull || (!rec.outbox.length && !rec.replacePending))) {
    if (lastError === 'session-read' || lastError === 'session-reset') {
      lastError = null;
      notify();
    }
    return true;
  }
  if (!rec.outbox.length && !pull && !rec.replacePending) {
    if (lastError === 'session-read' || lastError === 'session-reset') {
      lastError = null;
      notify();
    }
    return true;
  }

  syncing = true;
  notify();
  try {
    if (rec.replacePending) {
      await replaceFromServer();
      lastError = null;
      backoff = 0;
      return true;
    }
    let movedFailed = false;
    do {
      const batch = rec.outbox.slice(0, BATCH);
      const res = await request('/v1/sync', {
        method: 'POST',
        body: { events: batch },
        schema: SyncResponseSchema,
      });
      const done = new Set([...res.accepted, ...res.duplicates]);
      if (batch.length && !batch.some(e => done.has(e.clientEventId))) {
        const batchKey = batch.map(e => e.clientEventId).join(',');
        const count = rec.batchUnacked?.key === batchKey ? rec.batchUnacked.count + 1 : 1;
        if (count < MAX_UNACKED_BATCH_ATTEMPTS) {
          rec.batchUnacked = { key: batchKey, count };
          throw new Error('Sync did not acknowledge any event in the batch');
        }
        // Chuyển batch kẹt sang hàng lỗi (giữ nguyên, không xóa) để phần sau và pull vẫn chạy.
        const batchIds = new Set(batch.map(e => e.clientEventId));
        rec.failedEvents = [...(rec.failedEvents ?? []), ...batch];
        rec.outbox = rec.outbox.filter(e => !batchIds.has(e.clientEventId));
        rec.batchUnacked = undefined;
        movedFailed = true;
        await save();
        if (rec.outbox.length) continue;
      } else {
        rec.batchUnacked = undefined;
        rec.outbox = rec.outbox.filter(e => !done.has(e.clientEventId));
        rec.lastSyncAt = new Date().toISOString();
        if (rec.outbox.length) continue;
      }

      if (!res.snapshot) break;
      if (rec.owner && rec.owner !== res.snapshot.userId) {
        // Phiên chuyển sang tài khoản mới (vd. tài khoản cũ bị xóa): tải lại toàn bộ dữ liệu máy
        rec.owner = res.snapshot.userId;
        const fresh = freshPersisted();
        rec.shadow = fresh.shadow;
        rec.progressShadow = fresh.progressShadow;
        save();
        await scan(false);
        if (rec.outbox.length) continue;
      }
      await applySnapshot(res.snapshot, false);
    } while (rec.outbox.length);
    lastError = movedFailed ? 'sync-unacked' : null;
    backoff = 0;
    return true;
  } catch (err) {
    const kind = (err as { kind?: string } | null)?.kind ?? 'error';
    lastError = kind;
    if (kind === 'update-required') {
      pausedReason = 'update-required';
      return false;
    }
    backoff = Math.min(60_000, backoff ? backoff * 3 : 5_000);
    schedule(backoff);
    return false;
  } finally {
    syncing = false;
    if (!(await save())) schedule(5_000);
    notify();
  }
}

export function flush(opts: { pull?: boolean } = {}): Promise<boolean> {
  clearTimeout(timer);
  inflight ??= doFlush(Boolean(opts.pull)).finally(() => {
    inflight = null;
  }).then(ok => {
    if (ok && rec.signOut && !signOutAttempt && !switching && started) {
      void finishSignOut().catch(() => undefined);
    }
    return ok;
  });
  return inflight;
}

let signOutAttempt = false;
let revokingSession = false;

async function finishSignOut(): Promise<boolean> {
  if (signOutAttempt || !rec.signOut || switching) return false;
  signOutAttempt = true;
  const intent = rec.signOut;
  try {
    const user = await session.info();
    if (user?.userId !== intent.userId) {
      if (rec.signOut === intent) await cancelSignOut();
      return false;
    }
    if (!(await flush()) || rec.signOut !== intent || switching) return false;
    revokingSession = true;
    await resetLocalSync(async () => {
      if ((await session.info())?.userId !== intent.userId) throw new Error('session-changed');
      await session.logout(intent.everywhere);
    }, () => clearLocalAccountData(intent.userId));
    return true;
  } catch (error) {
    const kind = (error as { kind?: string } | null)?.kind;
    if (kind === 'offline' || kind === 'timeout') return false;
    throw error;
  } finally {
    revokingSession = false;
    signOutAttempt = false;
    if (rec.signOut) schedule(5_000);
  }
}

export async function requestSignOut(everywhere: boolean): Promise<boolean> {
  if (!(await loadAll()) || switching) throw new Error('Cannot read local sync data');
  const user = await session.info();
  if (!user) return true;
  rec.signOut ??= { userId: user.userId, everywhere };
  if (!(await save())) throw new Error('Cannot save sign-out request');
  notify();
  return finishSignOut();
}

export async function cancelSignOut(): Promise<void> {
  if (revokingSession) return;
  rec.signOut = undefined;
  await save();
  notify();
}

export async function signOutKeepLocal(): Promise<void> {
  if (!(await loadAll()) || switching) throw new Error('Cannot read local sync data');
  switching = true;
  clearTimeout(timer);
  try {
    await inflight?.catch(() => undefined);
    await cancelSignOut();
    await session.logout();
    rec = freshPersisted();
    lastError = null;
    await clearAccountExports(false);
  } finally {
    switching = false;
    await scan(false);
    await save();
    notify();
  }
}

export async function syncNow(): Promise<boolean> {
  let user: Awaited<ReturnType<typeof session.info>>;
  try {
    user = await session.info();
  } catch (err) {
    lastError = sessionErrorKind(err);
    notify();
    throw err;
  }
  if (!user) await session.getToken();
  return flush({ pull: true });
}

export async function pullAndReplace(switchAccount?: () => Promise<unknown>): Promise<void> {
  if (pausedReason) throw Object.assign(new Error('sync paused'), { kind: pausedReason });
  if (!(await loadAll()) || switching) throw new Error('Cannot switch the local sync account');
  switching = true;
  clearTimeout(timer);
  try {
    await inflight?.catch(() => undefined);
    await switchAccount?.();
    rec.signOut = undefined;
    rec.outbox = [];
    rec.replacePending = true;
    save();
    try {
      await replaceFromServer();
    } catch (err) {
      lastError = (err as { kind?: string } | null)?.kind ?? 'error';
      backoff = 5_000;
      schedule(backoff);
      throw err;
    }
    lastError = null;
  } finally {
    switching = false;
    save();
    notify();
    if (rec.outbox.length) schedule(2000);
  }
}

let resetting: Promise<void> | undefined;

export function resetLocalSync(
  deleteAccount?: () => Promise<unknown>,
  clearDeviceData?: () => Promise<void>,
): Promise<void> {
  if (resetting) {
    return deleteAccount
      ? resetting.then(() => resetLocalSync(deleteAccount, clearDeviceData))
      : resetting;
  }
  if (switching && deleteAccount) return Promise.reject(new Error('Cannot switch the local sync account'));
  switching = true;
  clearTimeout(timer);
  resetting = (async () => {
    try {
      await inflight?.catch(() => undefined);
      await loading;
      await deleteAccount?.();

      rec = freshPersisted();
      ready = true;
      storageError = null;
      lastError = null;
      backoff = 0;
      const results = await Promise.allSettled([resetLearningState(), clearDeviceData?.(), save()]);
      const failed = results.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
      if (storageError) throw new Error('Cannot clear local sync data');
    } finally {
      switching = false;
      resetting = undefined;
      notify();
      if (rec.outbox.length) schedule(2000);
    }
  })();
  return resetting;
}

export function getSyncStatus(): SyncStatus {
  return statusSnapshot;
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    cb => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => statusSnapshot,
  );
}

export function startAccountSync(): () => void {
  if (started) return stopAccountSync;
  started = true;
  const run = ++lifecycle;
  const current = () => started && run === lifecycle;
  let lastConfirmedOwner: string | undefined;
  let ownerEventRevision = 0;

  unsubs.push(subscribeLearningChanges(() => void scan(true)));
  unsubs.push(
    subscribeDeviceSettingsChanges(source => {
      if (source === 'local') void scan(true);
    }),
  );
  unsubs.push(subscribeSpeechPreferences(() => void scan(true)));

  const appStateSub = AppState.addEventListener('change', state => {
    if (!current()) return;
    if (state === 'active') {
      void session
        .info()
        .then(user => {
          if (current() && user) void flush({ pull: true });
        })
        .catch(err => {
          if (!current()) return;
          lastError = sessionErrorKind(err);
          notify();
        });
    } else if (state === 'background' || state === 'inactive') {
      void flush();
    }
  });
  unsubs.push(() => appStateSub.remove());

  const offUser = session.onUserChange(event => {
    const previousOwner = lastConfirmedOwner;
    ownerEventRevision++;
    lastConfirmedOwner = event.userId ?? undefined;
    if (event.reason === 'remote-deleted') {
      // Sự kiện đã bỏ phiên, chỉ dùng chủ đã xác nhận ngay trước đó; nếu
      // chưa biết chủ thì không dò/xóa lịch sử của tài khoản khác.
      void resetLocalSync(undefined, () => clearLocalAccountData(previousOwner)).catch(() => undefined);
    }
  });
  unsubs.push(offUser);

  pullInterval = setInterval(() => {
    if (!current() || AppState.currentState !== 'active' || pausedReason || switching) return;
    void session
      .info()
      .then(user => {
        if (current() && user) void flush({ pull: true });
      })
      .catch(err => {
        if (!current()) return;
        lastError = sessionErrorKind(err);
        notify();
      });
  }, 300_000);

  void loadAll().then(async loaded => {
    if (!current()) return;
    if (!loaded) {
      schedule(5_000);
      return;
    }
    await scan(false);
    if (!current()) return;
    let has = false;
    const revision = ownerEventRevision;
    try {
      const info = await session.info();
      has = Boolean(info);
      if (current() && ownerEventRevision === revision) lastConfirmedOwner = info?.userId;
    } catch (err) {
      if (!current()) return;
      lastError = sessionErrorKind(err);
      notify();
      if (lastError !== 'session-reset') schedule(5_000);
      return;
    }
    if (current() && (has || rec.outbox.length || rec.replacePending || rec.signOut)) {
      void flush({ pull: has });
    }
  });

  return stopAccountSync;
}

export function pauseSync(reason: 'update-required'): void {
  pausedReason = reason;
  clearTimeout(timer);
  notify();
}

export function resumeSync(): void {
  if (pausedReason !== 'update-required') return;
  pausedReason = null;
  if (started && !switching && (rec.outbox.length || rec.replacePending)) {
    schedule(2000);
  }
  notify();
}

export function stopAccountSync(): void {
  started = false;
  clearTimeout(timer);
  clearInterval(pullInterval);
  timer = undefined;
  pullInterval = undefined;
  for (const fn of unsubs) fn();
  unsubs = [];
}
