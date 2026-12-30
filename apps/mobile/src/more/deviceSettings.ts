import AsyncStorage from '@react-native-async-storage/async-storage';
import type { MusicChoice } from '@vietlearning/shared/audio';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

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
  liveConsentAsked?: boolean;
  liveVideoConsentAsked?: boolean;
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
  liveConsentAsked: false,
  liveVideoConsentAsked: false,
  aiProvidersAck: 0,
  persona: 'be_cu_tit',
  correctionLevel: 'gentle',
  uiLanguage: 'vi',
};

let value: DeviceSettings = defaults;
let loaded = false;
const listeners = new Set<() => void>();
const changeListeners = new Set<(source: 'local' | 'remote') => void>();

const ready = AsyncStorage.getItem(KEY)
  .then(raw => {
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DeviceSettings>;
      value = {
        ...defaults,
        ...parsed,
        dailyGoal: parsed.dailyGoal && dailyGoalOptions.includes(parsed.dailyGoal) ? parsed.dailyGoal : defaults.dailyGoal,
        studyReminder: typeof parsed.studyReminder === 'number' && Number.isInteger(parsed.studyReminder) &&
          parsed.studyReminder >= 420 && parsed.studyReminder < 1320 ? parsed.studyReminder : null,
        musicVolume:
          typeof parsed.musicVolume === 'number' && Number.isFinite(parsed.musicVolume)
            ? Math.max(0, Math.min(1, parsed.musicVolume))
            : defaults.musicVolume,
        theme: parsed.theme === 'dark' || parsed.theme === 'system' ? parsed.theme : 'light',
        uiLanguage: parsed.uiLanguage === 'en' ? 'en' : 'vi',
        liveConsentAsked: Boolean(parsed.liveConsentAsked || parsed.liveConsent),
        liveVideoConsentAsked: Boolean(parsed.liveVideoConsentAsked || parsed.liveVideoConsent),
      };
    }
  })
  .catch(() => undefined)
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
  return value;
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

export async function updateDeviceSettings(patch: Partial<DeviceSettings>, commitIf?: () => boolean) {
  await ready;
  // Scoped callers may revoke a pending consent before this asynchronous store
  // becomes ready. Check at the actual mutation boundary, not after it.
  if (commitIf && !commitIf()) return;
  const nextVolume =
    patch.musicVolume !== undefined
      ? Math.max(0, Math.min(1, patch.musicVolume))
      : value.musicVolume;
  value = {
    ...value,
    ...patch,
    musicVolume: nextVolume,
    liveConsentAsked: value.liveConsentAsked || patch.liveConsent !== undefined,
    liveVideoConsentAsked: value.liveVideoConsentAsked || patch.liveVideoConsent !== undefined,
  };
  emit('local');
  const snapshot = JSON.stringify(value);
  writes = writes.catch(() => undefined).then(() => AsyncStorage.setItem(KEY, snapshot));
  await writes;
}

/** Áp thay đổi đồng bộ từ máy chủ mà không phát ngược thành sự kiện local. */
export async function applySyncedDeviceSettings(patch: Partial<DeviceSettings>) {
  await ready;
  value = {
    ...value,
    ...patch,
    liveConsentAsked: value.liveConsentAsked || patch.liveConsent !== undefined,
    liveVideoConsentAsked: value.liveVideoConsentAsked || patch.liveVideoConsent !== undefined,
  };
  emit('remote');
  const snapshot = JSON.stringify(value);
  writes = writes.catch(() => undefined).then(() => AsyncStorage.setItem(KEY, snapshot));
  await writes;
}

/** Nhạc nền theo giờ địa phương: 5–11 sáng, 12–17 chiều, còn lại tối (giống packages/state/src/deviceSettings.ts). */
export function trackForHour(hour: number): 'sang-lang' | 'chieu-dong' | 'trau-ve' {
  if (hour >= 5 && hour < 12) return 'sang-lang';
  if (hour >= 12 && hour < 18) return 'chieu-dong';
  return 'trau-ve';
}

export async function resetDeviceSettings(): Promise<void> {
  await ready;
  value = { ...defaults, uiLanguage: value.uiLanguage };
  emit('remote');
  const snapshot = JSON.stringify(value);
  writes = writes.catch(() => undefined).then(() => AsyncStorage.setItem(KEY, snapshot));
  await writes;
}
