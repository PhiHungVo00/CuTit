import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

const KEY = 'cutit_rn_device_settings';
const defaults = { listening: true, speaking: true, haptics: false };
let value = defaults;
const listeners = new Set<(next: typeof defaults) => void>();
const ready = AsyncStorage.getItem(KEY).then(raw => {
  if (raw) value = { ...defaults, ...JSON.parse(raw) };
}).catch(() => undefined);
let writes: Promise<unknown> = Promise.resolve();

export function useDeviceSettings() {
  const [settings, setSettings] = useState(value);
  useEffect(() => {
    listeners.add(setSettings);
    void ready.then(() => { if (listeners.has(setSettings)) setSettings(value); });
    return () => { listeners.delete(setSettings); };
  }, []);
  return settings;
}

export async function updateDeviceSettings(patch: Partial<typeof defaults>) {
  await ready;
  value = { ...value, ...patch };
  for (const listener of listeners) listener(value);
  const snapshot = JSON.stringify(value);
  writes = writes.catch(() => undefined).then(() => AsyncStorage.setItem(KEY, snapshot));
  await writes;
}
