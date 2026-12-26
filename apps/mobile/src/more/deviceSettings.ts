import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

const KEY = 'cutit_rn_device_settings';
type DeviceSettings = {
  listening: boolean;
  speaking: boolean;
  haptics: boolean;
  reducedMotion: boolean;
  voiceConsent: boolean;
  persona: 'be_cu_tit' | 'co_giao';
  correctionLevel: 'gentle' | 'strict' | 'off';
};
const defaults: DeviceSettings = {
  listening: true, speaking: true, haptics: false, reducedMotion: false, voiceConsent: false,
  persona: 'be_cu_tit', correctionLevel: 'gentle',
};
let value = defaults;
let loaded = false;
const listeners = new Set<() => void>();
const ready = AsyncStorage.getItem(KEY).then(raw => {
  if (raw) value = { ...defaults, ...JSON.parse(raw) };
}).catch(() => undefined).then(() => {
  loaded = true;
  for (const listener of listeners) listener();
});
let writes: Promise<unknown> = Promise.resolve();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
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
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setSystem(value); }).catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystem);
    return () => { active = false; subscription.remove(); };
  }, []);
  return reducedMotion || system;
}

export async function updateDeviceSettings(patch: Partial<typeof defaults>) {
  await ready;
  value = { ...value, ...patch };
  for (const listener of listeners) listener();
  const snapshot = JSON.stringify(value);
  writes = writes.catch(() => undefined).then(() => AsyncStorage.setItem(KEY, snapshot));
  await writes;
}
