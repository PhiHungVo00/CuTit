import AsyncStorage from '@react-native-async-storage/async-storage';
import { GatewayRequestError } from '@vietlearning/api-client';
import {
  isOnlineNow,
  reportNetworkOutcome,
  setOnlineStatus,
  useOnlineStatus,
} from '../src/shell/networkStatus';
import {
  captureScreenError,
  consumePendingScreenError,
  getPendingScreenError,
  recentRoutes,
  recordRoute,
} from '../src/shell/routeTrail';
import {
  getDeviceSettings,
  resetDeviceSettings,
  updateDeviceSettings,
} from '../src/more/deviceSettings';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => {
    mockStore.set(k, v);
  }),
  removeItem: jest.fn(async (k: string) => {
    mockStore.delete(k);
  }),
}));

jest.mock('react-native', () => ({
  AccessibilityInfo: {
    isReduceMotionEnabled: async () => false,
    addEventListener: () => ({ remove: () => undefined }),
  },
}));

describe('hoso parity logic', () => {
  test('routeTrail keeps at most 5 distinct consecutive paths', () => {
    recordRoute('/a?x=1');
    recordRoute('/a?x=2');
    recordRoute('/b');
    recordRoute('/c');
    recordRoute('/d');
    recordRoute('/e');
    recordRoute('/f');
    expect(recentRoutes('/fallback')).toEqual(['/b', '/c', '/d', '/e', '/f']);
  });

  test('routeTrail captures and consumes pending screen error info', () => {
    const err = new TypeError('boom');
    err.stack = 'TypeError: boom\n    at MyScreen (app.js:12:34)\n    at Root (app.js:1:1)';
    captureScreenError(err);
    expect(getPendingScreenError()).toEqual({
      name: 'TypeError',
      firstFrame: 'at MyScreen (app.js:12:34)',
    });
    expect(consumePendingScreenError()?.name).toBe('TypeError');
    expect(getPendingScreenError()).toBeUndefined();
  });

  test('networkStatus reacts to offline GatewayRequestError and recovery', () => {
    expect(typeof useOnlineStatus).toBe('function');
    setOnlineStatus(true);
    expect(isOnlineNow()).toBe(true);
    reportNetworkOutcome(new GatewayRequestError('offline', 'lost'));
    expect(isOnlineNow()).toBe(false);
    reportNetworkOutcome(undefined);
    expect(isOnlineNow()).toBe(true);
  });

  test('deviceSettings persists liveConsentAsked and liveVideoConsentAsked after revoke', async () => {
    await resetDeviceSettings();
    expect(getDeviceSettings().liveConsentAsked).toBe(false);
    expect(getDeviceSettings().liveVideoConsentAsked).toBe(false);

    await updateDeviceSettings({ liveConsent: true });
    expect(getDeviceSettings().liveConsent).toBe(true);
    expect(getDeviceSettings().liveConsentAsked).toBe(true);

    await updateDeviceSettings({ liveConsent: false });
    expect(getDeviceSettings().liveConsent).toBe(false);
    expect(getDeviceSettings().liveConsentAsked).toBe(true);

    const saved = JSON.parse(String(mockStore.get('cutit_rn_device_settings') ?? '{}'));
    expect(saved.liveConsentAsked).toBe(true);
    expect(AsyncStorage.setItem).toHaveBeenCalled();
  });
});
