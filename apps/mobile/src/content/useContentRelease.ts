import AsyncStorage from '@react-native-async-storage/async-storage';
import { gatewayBaseUrl } from '@vietlearning/api-client';
import { isAudioBusy, onAudioBusyChange } from '@vietlearning/shared/audio/focus';
import { useLayoutEffect, useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { bundledVersion, contentRevision, createIdleContentApply, subscribeContent } from './source';
import { createContentSync } from './sync';

const busyRoutes = new Set([
  'bai-hoc', 'kiem-tra', 'on-tap', 'luyen-tap', 'ghep-cau', 'nhap-vai',
  'phong-thanh', 'phat-am', 'goi-thoai', 'goi',
]);
const minGap = 30 * 60_000;
const period = 6 * 3_600_000;

export function useContentRelease(route: string | null, modalBusy: boolean) {
  useSyncExternalStore(subscribeContent, contentRevision);
  const busy = modalBusy || busyRoutes.has(route?.split('?')[0].split('/')[1] ?? '');
  const routeBusy = useRef(busy);
  const flush = useRef<() => void>(undefined);

  useLayoutEffect(() => {
    routeBusy.current = busy;
    flush.current?.();
  }, [busy]);

  useEffect(() => {
    let baseUrl: string;
    try {
      baseUrl = gatewayBaseUrl();
    } catch {
      return;
    }
    let active = true;
    let appState = AppState.currentState;
    let lastCheck = -Infinity;
    const idle = createIdleContentApply(() => routeBusy.current || isAudioBusy() ||
      (appState != null && appState !== 'active'));
    flush.current = idle.flush;

    const check = createContentSync({
      baseUrl, storage: AsyncStorage, fetch: (url, init) => fetch(url, init), bundledVersion,
      onRelease: release => { if (active) idle.offer(release); },
    });
    const refresh = () => {
      const now = Date.now();
      if (now - lastCheck < minGap) return;
      lastCheck = now;
      void check();
    };
    refresh();
    const app = AppState.addEventListener('change', next => {
      appState = next;
      if (next === 'active') {
        idle.flush();
        refresh();
      }
    });
    const audio = onAudioBusyChange(idle.flush);
    const timer = setInterval(() => { if (appState === 'active') refresh(); }, period);
    return () => {
      active = false;
      flush.current = undefined;
      clearInterval(timer);
      audio();
      app.remove();
    };
  }, []);
}
