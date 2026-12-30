import { useEffect, useState } from 'react';
import { NativeEventEmitter, NativeModules } from 'react-native';

export const RECORD_LEVEL_EVENT = 'pcmRecordLevel';

export function rmsToLevel(rms: unknown): number | null {
  if (typeof rms !== 'number' || !Number.isFinite(rms)) return null;
  return Math.min(1, Math.max(0, rms * 6));
}

export function useRecordLevel(recording: boolean): number {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (!recording) {
      setLevel(0);
      return;
    }
    const native = NativeModules.CuTitRecord as
      | { addListener?(name: string): void; removeListeners?(n: number): void }
      | undefined;
    if (!native?.addListener || !native?.removeListeners) return;
    const emitter = new NativeEventEmitter(native as never);
    const sub = emitter.addListener(RECORD_LEVEL_EVENT, (event: { rms?: number } | undefined) => {
      const next = rmsToLevel(event?.rms);
      if (next !== null) setLevel(next);
    });
    return () => {
      sub.remove();
      setLevel(0);
    };
  }, [recording]);

  return recording ? level : 0;
}
