import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { Buffer } from 'buffer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { MusicChoice } from '@vietlearning/shared/audio';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';
import { CONSENT_FIELDS, consentChanges, readConsentIntent, type ConsentAuthority, type ConsentIntent, type ConsentKey } from '../sync/consentProvenance';

const KEY = 'cutit_rn_device_settings';

export type UiLanguage = 'vi' | 'en';
export type ThemeChoice = 'light' | 'dark' | 'system';
export type { MusicChoice };
export const dailyGoalOptions = [5, 10, 15, 20] as const;
export type DailyGoal = (typeof dailyGoalOptions)[number];

export interface DeviceSettings {
  theme: ThemeChoice;
  dailyGoal: DailyGoal;
  studyReminder: number | null;
  listening: boolean;
  speaking: boolean;
  sfx: boolean;
  haptics: boolean;
  music: boolean;
  musicTrack: MusicChoice;
  musicVolume: number;
  reducedMotion: boolean;
  voiceConsent: boolean;
  cameraConsent: boolean;
  liveConsent: boolean;
  liveVideoConsent: boolean;
  /** Bản danh sách dịch vụ AI đã xác nhận trên máy này; danh sách đổi thì hỏi lại. */
  aiProvidersAck: number;
  persona: 'be_cu_tit' | 'co_giao';
  correctionLevel: 'gentle' | 'strict' | 'off';
  uiLanguage: UiLanguage;
}

const defaults: DeviceSettings = {
  theme: 'light',
  dailyGoal: 10,
  studyReminder: null,
  listening: true,
  speaking: true,
  sfx: true,
  haptics: true,
  music: true,
  musicTrack: 'rotate',
  musicVolume: 0.35,
  reducedMotion: false,
  voiceConsent: false,
  cameraConsent: false,
  liveConsent: false,
  liveVideoConsent: false,
  aiProvidersAck: 0,
  persona: 'be_cu_tit',
  correctionLevel: 'gentle',
  uiLanguage: 'vi',
};

let value: DeviceSettings = defaults;
let loaded = false;
let storageReadable = false;
let lastVerifiedDiskRaw: string | null = null;
let updateStorageUncertain = false;
let updateActionsPending = 0;
const pendingWithdrawals = new Map<string, Set<ConsentKey>>();
// Kept outside public settings: preserve old opaque data and serialize actual user choices with the flag.
let rawConsentIntents: unknown[] = [];
let rawConsentProjectionEvidence: unknown[] = [];
let consentAuthority: ConsentAuthority | undefined;
const MAX_CONSENT_INTENTS = 5000;

export function registerConsentAuthority(authority: ConsentAuthority) {
  consentAuthority = authority;
}
export function getDurableConsentIntents(): ConsentIntent[] {
  return storageReadable ? rawConsentIntents.flatMap(raw => { const intent = readConsentIntent(raw); return intent ? [intent] : []; }) : [];
}
const serialize = (settings: DeviceSettings, intents = rawConsentIntents) => JSON.stringify({
  ...settings,
  ...(intents.length ? { consentIntents: intents } : {}),
  ...(rawConsentProjectionEvidence.length ? { consentProjectionEvidence: rawConsentProjectionEvidence } : {}),
});
export function isConsentWithdrawalPending(ownerId: string, key: string): boolean {
  return pendingWithdrawals.get(ownerId)?.has(key as ConsentKey) === true;
}
function noteWithdrawal(intent: ConsentIntent, pending: boolean) {
  if (pending && intent.event.type !== 'consent.revoke') return;
  if (!Object.hasOwn(CONSENT_FIELDS,intent.event.key)) return;
  const key = intent.event.key as ConsentKey;
  const keys = pendingWithdrawals.get(intent.ownerId);
  if (pending) {
    const set = keys ?? new Set<ConsentKey>();set.add(key);pendingWithdrawals.set(intent.ownerId,set);
  } else if (keys) {
    keys.delete(key);if (!keys.size) pendingWithdrawals.delete(intent.ownerId);
  }
}
function uncertainDeviceStorage() {
  storageReadable = false;
  denyLocalWithdrawals({voiceConsent:false,cameraConsent:false,liveConsent:false,liveVideoConsent:false});
}
type UnchangedWriteError = Error & { deviceWriteUnchanged?: boolean };
/** Do not expose or retire proof based on an acknowledged but unverifiable write. */
async function persistVerified(settings: DeviceSettings, intents = rawConsentIntents): Promise<void> {
  const expected = serialize(settings,intents);
  let before: string | null;
  try { before = await AsyncStorage.getItem(KEY); }
  catch (error) { uncertainDeviceStorage(); throw error; }
  if (before !== lastVerifiedDiskRaw) { uncertainDeviceStorage(); throw new Error('device_storage_readback'); }
  let failure: unknown;
  try { await AsyncStorage.setItem(KEY,expected); } catch(error) { failure = error; }
  let after: string | null;
  try { after = await AsyncStorage.getItem(KEY); }
  catch (error) { uncertainDeviceStorage(); throw failure ?? error; }
  if (after === expected) { lastVerifiedDiskRaw = expected; updateStorageUncertain = false; return; }
  if (after === before) {
    updateStorageUncertain = true;
    const error = failure instanceof Error ? failure : new Error('device_storage_readback');
    throw Object.assign(error,{deviceWriteUnchanged:true}) as UnchangedWriteError;
  }
  // Unexpected bytes may contain newer or foreign evidence. Never overwrite them from stale memory.
  uncertainDeviceStorage();throw failure ?? new Error('device_storage_readback');
}
function denyLocalWithdrawals(patch: Partial<DeviceSettings>) {
  const withdrawn = consentChanges(patch).filter(c => !c.allowed);
  if (!withdrawn.length) return;
  updateStorageUncertain = true;
  value = { ...value, ...Object.fromEntries(withdrawn.map(c => [CONSENT_FIELDS[c.key], false])) };
  emit('remote');
}


const listeners = new Set<() => void>();
const changeListeners = new Set<(source: 'local' | 'remote') => void>();

const ready = AsyncStorage.getItem(KEY)
  .then(raw => {
    lastVerifiedDiskRaw = raw;
    if (raw) {
      const { consentIntents, consentProjectionEvidence, ...parsed } = JSON.parse(raw) as Partial<DeviceSettings> & { consentIntents?: unknown; consentProjectionEvidence?: unknown };
      rawConsentIntents = Array.isArray(consentIntents) ? consentIntents : consentIntents === undefined ? [] : [consentIntents];
      rawConsentProjectionEvidence = Array.isArray(consentProjectionEvidence)
        ? consentProjectionEvidence : consentProjectionEvidence === undefined ? [] : [consentProjectionEvidence];
      const opaqueFlags = Object.fromEntries(Object.values(CONSENT_FIELDS).flatMap(field =>
        typeof parsed[field] === 'boolean' ? [[field, parsed[field]]] : []));
      if (Object.values(opaqueFlags).includes(true) && !rawConsentProjectionEvidence.some(raw => JSON.stringify(raw) === JSON.stringify(opaqueFlags))) {
        rawConsentProjectionEvidence.push(opaqueFlags);
      }
      value = {
        ...defaults,
        ...parsed,
        // Stored booleans have no current-owner authority. Restore only via exact server snapshot or a new explicit owner action.
        voiceConsent: false, cameraConsent: false, liveConsent: false, liveVideoConsent: false,
        dailyGoal: parsed.dailyGoal && dailyGoalOptions.includes(parsed.dailyGoal) ? parsed.dailyGoal : defaults.dailyGoal,
        studyReminder: typeof parsed.studyReminder === 'number' && Number.isInteger(parsed.studyReminder) &&
          parsed.studyReminder >= 420 && parsed.studyReminder < 1320 ? parsed.studyReminder : null,
        musicVolume:
          typeof parsed.musicVolume === 'number' && Number.isFinite(parsed.musicVolume)
            ? Math.max(0, Math.min(1, parsed.musicVolume))
            : defaults.musicVolume,
        theme: parsed.theme === 'dark' || parsed.theme === 'system' ? parsed.theme : 'light',
        uiLanguage: parsed.uiLanguage === 'en' ? 'en' : 'vi',
      };
    }
    storageReadable = true;
  })
  .catch(() => { storageReadable = false; })
  .then(() => {
    loaded = true;
    emit('local');
  });

let writes: Promise<unknown> = Promise.resolve();

function emit(source: 'local' | 'remote') {
  for (const listener of listeners) listener();
  for (const listener of changeListeners) listener(source);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function subscribeDeviceSettingsChanges(listener: (source: 'local' | 'remote') => void) {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

export function getDeviceSettings(): DeviceSettings {
  return value;
}

export function useDeviceSettings() {
  return useSyncExternalStore(subscribe, () => value);
}

export function useDeviceSettingsReady() {
  return useSyncExternalStore(subscribe, () => loaded);
}

export async function readDeviceSettings() {
  await ready;
  if (!storageReadable) throw new Error('device_storage_read');
  return value;
}

/** Exact last verified disk value, including opaque consent evidence, never
 * reproject or write user settings as a side effect of preparing an update. */
export async function deviceUpdateProof(): Promise<(() => boolean) | null> {
  try {
    await ready;
    const queue = writes;
    await queue;
    const hash = (raw:string|null) => raw===null?null:bytesToHex(sha256(Buffer.from(raw,'utf8')));
    const disk = hash(lastVerifiedDiskRaw);
    const expected = hash(serialize(value));
    const current = () => storageReadable && !updateStorageUncertain && updateActionsPending === 0 &&
      writes === queue && hash(lastVerifiedDiskRaw) === disk && hash(serialize(value)) === expected;
    if (!current()) return null;
    const raw = await AsyncStorage.getItem(KEY);
    if (hash(raw) !== disk || !current()) return null;
    if (raw !== null) {
      const object = JSON.parse(raw);
      if (!object || typeof object!=='object' || Array.isArray(object)) return null;
    }
    return current;
  } catch { return null; }
}

export function useReduceMotion() {
  const { reducedMotion } = useDeviceSettings();
  const [system, setSystem] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then(v => {
        if (active) setSystem(v);
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystem);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return reducedMotion || system;
}

/**
 * Local user action (including the existing Agree/revoke callbacks), not a remote snapshot.
 * Capture original time/owner before awaiting storage; a boolean alone is never sync authority.
 */
export async function updateDeviceSettings(patch: Partial<DeviceSettings>, commitIf?: () => boolean) {
  updateActionsPending++;
  try {
  const changes = consentChanges(patch);
  const originalAt = new Date().toISOString();
  // Capture the sync owner's revision at the actual callback. Keep cancellation silent as before.
  const requested = changes.length && consentAuthority ? consentAuthority(changes, originalAt, commitIf) : undefined;
  const prepared = requested?.then(action => ({ action, error: undefined }), error => ({ action: null, error }));
  await ready;
  if (commitIf && !commitIf()) return;
  if (!storageReadable) { denyLocalWithdrawals(patch); throw new Error('device_storage_read'); }
  const result = await prepared;
  if (commitIf && !commitIf()) return;
  if (changes.length && !result?.action) { denyLocalWithdrawals(patch); throw result?.error ?? new Error('consent_owner_unconfirmed'); }
  const action = result?.action ?? null;
  const commit = writes.catch(() => undefined).then(async () => {
    if (commitIf && !commitIf()) return;
    if (action && !await action.isCurrent()) { denyLocalWithdrawals(patch); throw new Error('consent_owner_changed'); }
    const nextVolume = patch.musicVolume === undefined ? value.musicVolume : Math.max(0, Math.min(1, patch.musicVolume));
    const next = { ...value, ...patch, musicVolume: nextVolume };
    const nextIntents = action ? [...rawConsentIntents, ...action.intents] : rawConsentIntents;
    if (action && nextIntents.length > MAX_CONSENT_INTENTS) { denyLocalWithdrawals(patch); throw new Error('consent_queue_full'); }
    for (const intent of action?.intents ?? []) noteWithdrawal(intent,true);
    if (action && changes.some(c=>!c.allowed)) denyLocalWithdrawals(patch);
    try {
      // Flag + exact owner/UUID/time are verified together; no success on an acknowledged no-op.
      try { await persistVerified(next,nextIntents); }
      catch (error) {
        // A withdrawal may retry once with the identical original intent if the old bytes are proven unchanged.
        if (!action || !changes.length || !changes.every(c=>!c.allowed) ||
            !(error as UnchangedWriteError)?.deviceWriteUnchanged || !await action.isCurrent()) throw error;
        await persistVerified(next,nextIntents);
      }
    } catch (error) {
      denyLocalWithdrawals(patch);
      // The exact owner-bound revocation may be preserved in the existing sync outbox if device storage failed.
      // It still is not a successful local settings commit; older pending grants stay fenced.
      if (action && changes.some(c=>!c.allowed)) {
        try { await action.persistWithdrawal?.(); } catch { /* remain fail-closed */ }
      }
      throw error;
    }
    rawConsentIntents = nextIntents;
    for (const intent of action?.intents ?? []) noteWithdrawal(intent,false);
    if (action && !await action.isCurrent()) {
      // The durable choice still belongs to the original owner; never expose its grant to a new one.
      const safe = { ...next, ...Object.fromEntries(changes.map(c => [CONSENT_FIELDS[c.key], false])) };
      value = safe;
      emit('remote');
      await persistVerified(safe);
      throw new Error('consent_owner_changed');
    }
    value = next;
    emit('local');
  });
  writes = commit;
  await commit;
  } finally { updateActionsPending--; }
}

/** Apply server settings without inferring a user choice. Serialize with any explicit action. */
export async function applySyncedDeviceSettings(patch: Partial<DeviceSettings>, commitIf?: () => boolean | Promise<boolean>) {
  await ready;
  if (!storageReadable) { denyLocalWithdrawals(patch); throw new Error('device_storage_read'); }
  const commit = writes.catch(() => undefined).then(async () => {
    const previous = value;
    const safe = () => ({ ...previous, voiceConsent:false, cameraConsent:false, liveConsent:false, liveVideoConsent:false });
    if (commitIf && !await commitIf()) {
      value = safe(); emit('remote');
      throw new Error('consent_owner_changed');
    }
    const next = { ...previous, ...patch };
    try { await persistVerified(next); }
    catch (error) { value=safe();emit('remote');throw error; }
    if (commitIf && !await commitIf()) {
      // A late old-owner snapshot cannot reveal its true flags or overwrite the next owner's preferences.
      value = safe(); emit('remote');
      await persistVerified(value);
      throw new Error('consent_owner_changed');
    }
    value = next;
    emit('remote');
  });
  writes = commit;
  await commit;
}

/** Remove only proven same-owner exact events after a durable sync ACK. Unknown/foreign evidence stays intact. */
export async function retireDurableConsentIntents(ownerId: string, ids: ReadonlySet<string>) {
  await ready;
  if (!storageReadable) throw new Error('device_storage_read');
  const commit = writes.catch(() => undefined).then(async () => {
    const retained = rawConsentIntents.filter(raw => {
      const intent = readConsentIntent(raw);
      return !intent || intent.ownerId !== ownerId || !ids.has(intent.event.clientEventId);
    });
    if (retained.length === rawConsentIntents.length) return;
    await persistVerified(value,retained);
    rawConsentIntents = retained;
  });
  writes = commit;
  await commit;
}

/** Nhạc nền theo giờ địa phương: 5–11 sáng, 12–17 chiều, còn lại tối (giống packages/state/src/deviceSettings.ts). */
export function trackForHour(hour: number): 'sang-lang' | 'chieu-dong' | 'trau-ve' {
  if (hour >= 5 && hour < 12) return 'sang-lang';
  if (hour >= 12 && hour < 18) return 'chieu-dong';
  return 'trau-ve';
}

export async function resetDeviceSettings(ownerId?: string): Promise<void> {
  await ready;
  if (!storageReadable) throw new Error('device_storage_read');
  const commit = writes.catch(() => undefined).then(async () => {
    const next = { ...defaults, uiLanguage: value.uiLanguage };
    const retained = ownerId ? rawConsentIntents.filter(raw => readConsentIntent(raw)?.ownerId !== ownerId) : rawConsentIntents;
    try { await persistVerified(next,retained); }
    catch (error) { denyLocalWithdrawals({voiceConsent:false,cameraConsent:false,liveConsent:false,liveVideoConsent:false});throw error; }
    value = next;
    rawConsentIntents = retained;
    if (ownerId) pendingWithdrawals.delete(ownerId);
    emit('remote');
  });
  writes = commit;
  await commit;
}
