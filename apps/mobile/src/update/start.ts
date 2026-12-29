import AsyncStorage from '@react-native-async-storage/async-storage';
import { gatewayBaseUrl } from '@vietlearning/api-client/config';
import { isAudioBusy, onAudioBusyChange } from '@vietlearning/shared/audio/focus';
import { AppState, Linking } from 'react-native';
import { pauseSync, resumeSync, prepareLocalUpdate } from '../sync/syncEngine';
import { APP_CHANNEL, getAppBuild } from './appInfo';
import { getNativeApkDriver } from './apk';
import { clearPendingUpdateRequired, notifyUpdateRequired, onUpdateRequired } from './bridge';
import { createAppWebSocketCtor } from './networkHeaders';
import { createEngine } from './scheduler';
import { createUpdateStorage } from './storage';

let currentPath = '/';
const storage = createUpdateStorage(AsyncStorage);

export const engine = createEngine({
  build: getAppBuild(),
  channel: APP_CHANNEL,
  apk: getNativeApkDriver(),
  storage,
  now: () => Date.now(),
  isOnline: () => true,
  baseUrl: gatewayBaseUrl,
  fetch: (input, init) => fetch(input, init),
  openUrl: async url => {
    await Linking.openURL(url);
  },
  isAudioBusy,
  onAudioBusyChange,
  isAppActive: () => AppState.currentState == null || AppState.currentState === 'active',
  onAppActive: cb => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') cb();
    });
    return () => sub.remove();
  },
  pauseSync: () => pauseSync('update-required'),
  resumeSync: () => resumeSync(),
  getPath: () => currentPath,
  onRequirementCleared: clearPendingUpdateRequired,
  prepareInstall: prepareLocalUpdate,
});

export const AppGatewayWebSocket = createAppWebSocketCtor({
  getBaseUrl: gatewayBaseUrl,
  getBuild: getAppBuild,
});

let started = false;
let stopEngine: (() => void) | undefined;
let offBridge: (() => void) | undefined;

export function startUpdates(): () => void {
  if (started) {
    return () => {
      started = false;
      offBridge?.();
      stopEngine?.();
      offBridge = undefined;
      stopEngine = undefined;
    };
  }
  started = true;
  offBridge = onUpdateRequired(info => {
    engine.forceRequired(info);
  });
  stopEngine = engine.start();
  return () => {
    started = false;
    offBridge?.();
    stopEngine?.();
    offBridge = undefined;
    stopEngine = undefined;
  };
}

export function setUpdatePath(path: string): void {
  currentPath = path;
  engine.setPath(path);
}

export { notifyUpdateRequired };
