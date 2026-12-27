import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { configureGateway } from '@vietlearning/api-client';

const mockNativeConfig: { versionCode?: unknown; versionName?: unknown; debugBuild?: unknown } = {
  versionCode: 42,
  versionName: '1.2.3',
  debugBuild: true,
};
let mockLang: 'vi' | 'en' = 'vi';
let mockPlatform: 'android' | 'ios' = 'android';

jest.mock('react-native', () => ({
  Animated: {
    Value: class {
      value: number;
      constructor(v: number) {
        this.value = v;
      }
      setValue(v: number) {
        this.value = v;
      }
    },
    View: 'AnimatedView',
    loop: () => ({ start: () => undefined, stop: () => undefined }),
    sequence: () => ({}),
    timing: () => ({}),
  },
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  Linking: { openURL: jest.fn(async () => undefined) },
  Modal: 'Modal',
  NativeModules: {
    get CuTitSecureStorage() {
      return mockNativeConfig;
    },
  },
  Platform: { get OS() { return mockPlatform; } },
  Pressable: 'Pressable',
  StyleSheet: { create: <T,>(styles: T): T => styles, hairlineWidth: 1 },
  Text: 'Text',
  View: 'View',
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => ({ uiLanguage: mockLang, reducedMotion: false }),
  useDeviceSettings: () => ({ uiLanguage: mockLang, reducedMotion: false }),
  useReduceMotion: () => false,
  updateDeviceSettings: jest.fn(async () => undefined),
}));

import { readServiceStatus } from '../src/shell/serviceStatus';
import { getAppBuild, getAppVersion, getNativeAppBuild } from '../src/update/appInfo';
import { isBusy } from '../src/update/busy';
import { ForcedUpdate } from '../src/update/ForcedUpdate';
import {
  createAppWebSocketCtor,
  installAppNetworkHeaders,
  isGatewayUrl,
} from '../src/update/networkHeaders';
import { safeHttpsUrl } from '../src/update/safeUrl';
import { createEngine, MIN_RECHECK_MS, SNOOZE_MS, type EngineDeps } from '../src/update/scheduler';
import type { RnAppVersionResponse } from '../src/update/schema';
import { createUpdateStorage } from '../src/update/storage';
import { updateMessages, updateRowMessages } from '../src/update/updateI18n';
import { ForcedOfflineBanner, UpdatePrompt } from '../src/update/UpdatePrompt';

const BUILD = 42;

function versionResp(over: Partial<RnAppVersionResponse> = {}): RnAppVersionResponse {
  return {
    channel: 'rn',
    latestBuild: BUILD,
    latestVersion: '1.2.3',
    minBuild: 0,
    status: 'up_to_date',
    notes: null,
    apkFile: null,
    downloadUrl: 'https://becutit.example/download',
    checkAfterSec: 21_600,
    ...over,
  };
}

function makeMemoryAdapter() {
  const map = new Map<string, string>();
  return {
    getItem: async (k: string) => map.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

function makeHarness(over: Partial<EngineDeps> = {}) {
  let nextResp: { status: number; body: unknown } = { status: 200, body: versionResp() };
  let throwErr: unknown = null;
  const fetchFn = jest.fn(async () => {
    if (throwErr) throw throwErr;
    return {
      ok: nextResp.status >= 200 && nextResp.status < 300,
      status: nextResp.status,
      json: async () => nextResp.body,
    } as Response;
  });
  const openUrl = jest.fn(async () => undefined);
  const pauseSync = jest.fn();
  const resumeSync = jest.fn();
  const onRequirementCleared = jest.fn();
  const audio = {
    busy: false,
    cbs: new Set<(b: boolean) => void>(),
    set(b: boolean) {
      this.busy = b;
      for (const cb of [...this.cbs]) cb(b);
    },
  };
  let nowMs = Date.parse('2026-12-27T09:00:00Z');
  let activeCb: (() => void) | undefined;
  const storage = createUpdateStorage(makeMemoryAdapter());
  const deps: EngineDeps = {
    build: BUILD,
    channel: 'rn',
    storage,
    now: () => nowMs,
    isOnline: () => true,
    baseUrl: () => 'https://gw.example',
    fetch: fetchFn as unknown as typeof fetch,
    openUrl,
    isAudioBusy: () => audio.busy,
    onAudioBusyChange: cb => {
      audio.cbs.add(cb);
      return () => {
        audio.cbs.delete(cb);
      };
    },
    onAppActive: cb => {
      activeCb = cb;
      return () => {
        activeCb = undefined;
      };
    },
    isAppActive: () => true,
    pauseSync,
    resumeSync,
    getPath: () => '/',
    onRequirementCleared,
    ...over,
  };
  return {
    deps,
    fetchFn,
    openUrl,
    pauseSync,
    resumeSync,
    onRequirementCleared,
    audio,
    storage,
    advance(ms: number) {
      nowMs += ms;
    },
    triggerActive() {
      activeCb?.();
    },
    setNext(status: number, body: unknown) {
      throwErr = null;
      nextResp = { status, body };
    },
    setNetworkError(err: unknown) {
      throwErr = err;
    },
  };
}

const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

const renderText = (tree: ReactTestRenderer): string =>
  JSON.stringify(tree.toJSON());

beforeEach(() => {
  mockLang = 'vi';
  mockPlatform = 'android';
  mockNativeConfig.versionCode = 42;
  mockNativeConfig.versionName = '1.2.3';
  jest.clearAllMocks();
});

describe('appInfo, safeHttpsUrl, busy', () => {
  it('đọc versionCode và versionName từ native', () => {
    expect(getAppBuild()).toBe(42);
    expect(getAppVersion()).toBe('1.2.3');
    mockNativeConfig.versionCode = 0;
    mockNativeConfig.versionName = '';
    expect(getAppBuild()).toBe(0);
    expect(getAppVersion()).toBe('0.0.0');
  });

  it('iOS đọc metadata thật nhưng không buộc tải APK Android', () => {
    mockPlatform = 'ios';
    mockNativeConfig.versionCode = '42';
    expect(getNativeAppBuild()).toBe(42);
    expect(getAppVersion()).toBe('1.2.3');
    expect(getAppBuild()).toBe(0);
  });

  it('safeHttpsUrl chỉ cho phép https hợp lệ không kèm userinfo', () => {
    expect(safeHttpsUrl('https://becutit.app/apk')).toBe('https://becutit.app/apk');
    expect(safeHttpsUrl('https://becutit.app:8443/apk?v=1')).toBe('https://becutit.app:8443/apk?v=1');
    expect(safeHttpsUrl('http://becutit.app/apk')).toBeNull();
    expect(safeHttpsUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpsUrl('intent://foo')).toBeNull();
    expect(safeHttpsUrl('https://user:pass@evil.example/apk')).toBeNull();
    expect(safeHttpsUrl('https://evil.example/bad url')).toBeNull();
    expect(safeHttpsUrl(null)).toBeNull();
  });

  it('nhận diện route bận khớp host-shell', () => {
    expect(isBusy('/bai-hoc/u1')).toBe(true);
    expect(isBusy('/kiem-tra/u1')).toBe(true);
    expect(isBusy('/on-tap')).toBe(true);
    expect(isBusy('/goi-thoai?video=1')).toBe(true);
    expect(isBusy('/goi/123')).toBe(true);
    expect(isBusy('/phat-am')).toBe(true);
    expect(isBusy('/')).toBe(false);
    expect(isBusy('/luyen-tap-chung')).toBe(false);
    expect(isBusy('/cai-dat')).toBe(false);
  });
});

describe('scheduler kênh rn', () => {
  it('gọi đúng endpoint channel=rn&build=<versionCode> kèm header x-app-channel/x-app-build', async () => {
    const h = makeHarness();
    const engine = createEngine(h.deps);
    const stop = engine.start();
    await flush();

    expect(h.fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = h.fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://gw.example/v1/app/version?channel=rn&build=42');
    expect(init.headers).toEqual({
      Accept: 'application/json',
      'x-app-channel': 'rn',
      'x-app-build': '42',
    });
    expect(engine.getView().soft).toBeNull();
    expect(engine.getView().forced).toBe(false);
    stop();
  });

  it('Gateway cũ trả 400 cho channel=rn: bỏ qua êm và serviceStatus vẫn chạy qua kênh web', async () => {
    const h = makeHarness();
    h.setNext(400, { error: 'invalid_query' });
    const engine = createEngine(h.deps);
    const stop = engine.start();
    await flush();

    const view = engine.getView();
    expect(view.forced).toBe(false);
    expect(view.forcedOffline).toBe(false);
    expect(view.soft).toBeNull();
    expect(view.error).toBeNull();

    // Tôn trọng cooldown 30 phút
    h.triggerActive();
    await flush();
    expect(h.fetchFn).toHaveBeenCalledTimes(1);

    // Kiểm tra thủ công trả unsupported (không báo lỗi mạng giả)
    h.advance(MIN_RECHECK_MS + 1);
    await expect(engine.checkNow()).resolves.toEqual({ kind: 'unsupported' });
    expect(engine.getView().error).toBeNull();
    stop();

    // serviceStatus vẫn hoạt động qua kênh web dự phòng
    const maintenance = {
      message: { vi: 'Bảo trì 21h', en: 'Maintenance at 9 PM' },
      startsAt: '2026-12-27T21:00:00+07:00',
      endsAt: '2026-12-27T22:00:00+07:00',
    };
    configureGateway({ baseUrl: 'https://gw.example', getToken: async () => '' });
    const spy = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ maintenance, aiPaused: true, checkAfterSec: 21_600 }),
    } as Response);
    const status = await readServiceStatus();
    expect(status.maintenance).toEqual(maintenance);
    expect(status.aiPaused).toBe(true);
    expect(spy).toHaveBeenCalledWith(
      'https://gw.example/v1/app/version?channel=web&build=0',
      expect.anything(),
    );
    spy.mockRestore();
  });

  it('nhắc mềm update_available, để sau 3 ngày, checkNow mở lại và mở downloadUrl', async () => {
    const h = makeHarness();
    h.setNext(
      200,
      versionResp({
        status: 'update_available',
        latestBuild: 45,
        latestVersion: '1.3.0',
        notes: { vi: 'Sửa lỗi nhỏ', en: 'Minor fixes' },
      }),
    );
    const engine = createEngine(h.deps);
    const stop = engine.start();
    await flush();

    expect(engine.getView().soft?.latestVersion).toBe('1.3.0');
    await engine.runSoft();
    expect(h.openUrl).toHaveBeenCalledWith('https://becutit.example/download');

    engine.snooze();
    expect(engine.getView().soft).toBeNull();
    h.advance(SNOOZE_MS - 1000);
    await engine.check();
    expect(engine.getView().soft).toBeNull();

    // Bấm kiểm tra tay xóa "Để sau"
    await expect(engine.checkNow()).resolves.toEqual({ kind: 'available', version: '1.3.0' });
    expect(engine.getView().soft?.latestVersion).toBe('1.3.0');
    stop();
  });

  it('downloadUrl thiếu hoặc http không an toàn báo apkNoLink; lỗi mở báo apkFailed', async () => {
    const h = makeHarness();
    h.setNext(
      200,
      versionResp({ status: 'update_available', latestBuild: 45, latestVersion: '1.3.0', downloadUrl: null }),
    );
    const engine = createEngine(h.deps);
    const stop = engine.start();
    await flush();

    await engine.runSoft();
    expect(h.openUrl).not.toHaveBeenCalled();
    expect(engine.getView().error).toBe('apkNoLink');

    h.setNext(
      200,
      versionResp({ status: 'update_available', latestBuild: 45, latestVersion: '1.3.0', downloadUrl: 'https://becutit.example/dl' }),
    );
    await engine.check({ force: true });
    h.openUrl.mockRejectedValueOnce(new Error('no-browser'));
    await engine.runSoft();
    expect(engine.getView().error).toBe('apkFailed');
    stop();
  });

  it('xử lý 426 app_update_required, tạm dừng đồng bộ, hoãn khi đang bận, gỡ khi server hết ép', async () => {
    const h = makeHarness();
    h.setNext(200, versionResp({ status: 'update_required', minBuild: 50, latestBuild: 50, latestVersion: '2.0.0' }));
    const engine = createEngine(h.deps);
    const stop = engine.start();
    await flush();

    expect(engine.getView().forced).toBe(true);
    expect(h.pauseSync).toHaveBeenCalledTimes(1);

    // Khi đang học bài học: không hiện màn chặn
    engine.setPath('/bai-hoc/u1');
    expect(engine.getView().forced).toBe(false);
    engine.setPath('/');
    expect(engine.getView().forced).toBe(true);

    // Khi đang dùng âm thanh: không hiện màn chặn
    h.audio.set(true);
    expect(engine.getView().forced).toBe(false);
    h.audio.set(false);
    expect(engine.getView().forced).toBe(true);

    // 426 + server hạ yêu cầu
    engine.forceRequired({ minBuild: 60, channel: 'rn' });
    h.setNext(200, versionResp({ status: 'up_to_date', minBuild: 0 }));
    await engine.check({ force: true });
    expect(engine.getView().forced).toBe(false);
    expect(h.pauseSync.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(h.resumeSync.mock.calls.length).toBe(h.pauseSync.mock.calls.length);
    expect(h.onRequirementCleared).toHaveBeenCalledTimes(1);
    stop();
  });

  it('mất mạng khi đang cần cập nhật: hiện dải forcedOffline, KHÔNG chặn', async () => {
    const h = makeHarness();
    h.setNetworkError(new TypeError('Network request failed'));
    const engine = createEngine(h.deps);
    const stop = engine.start();
    await flush();

    engine.forceRequired({ minBuild: 50, channel: 'rn' });
    await flush();
    expect(engine.getView().forced).toBe(false);
    expect(engine.getView().forcedOffline).toBe(true);
    stop();
  });

  it('build <= 0 thì tắt hoàn toàn', async () => {
    const h = makeHarness({ build: 0 });
    const engine = createEngine(h.deps);
    const stop = engine.start();
    await flush();
    expect(h.fetchFn).not.toHaveBeenCalled();
    await expect(engine.checkNow()).resolves.toEqual({ kind: 'failed' });
    stop();
  });
});

describe('networkHeaders và WebSocket', () => {
  it('isGatewayUrl khớp đúng origin http/https/ws/wss và chặn host lạ', () => {
    expect(isGatewayUrl('https://gw.example/v1/sync', 'https://gw.example')).toBe(true);
    expect(isGatewayUrl('wss://gw.example:443/ws', 'https://gw.example')).toBe(true);
    expect(isGatewayUrl('ws://10.0.2.2:4030/ws', 'http://10.0.2.2:4030/')).toBe(true);
    expect(isGatewayUrl('wss://generativelanguage.googleapis.com/ws', 'https://gw.example')).toBe(false);
    expect(isGatewayUrl('http://gw.example/v1/sync', 'https://gw.example')).toBe(false);
    expect(isGatewayUrl('https://evil@gw.example/v1/sync', 'https://gw.example')).toBe(false);
  });

  it('bọc fetch: gửi x-app-channel/x-app-build cho Gateway, không gửi host ngoài, bắt 426 kênh rn', async () => {
    const calls: { url: string; headers?: HeadersInit }[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : String(input);
      calls.push({ url, headers: init?.headers });
      if (url.includes('/v1/chat/turn')) {
        const body = { error: 'app_update_required', minBuild: 99, channel: 'rn' };
        return {
          ok: false,
          status: 426,
          clone: () => ({ json: async () => body }),
          json: async () => body,
        } as unknown as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
    }) as typeof fetch;

    const onUpdateRequired = jest.fn();
    const uninstall = installAppNetworkHeaders({
      getBaseUrl: () => 'https://gw.example',
      getBuild: () => 42,
      onUpdateRequired,
    });
    try {
      await fetch('https://gw.example/v1/chat/turn', {
        method: 'POST',
        headers: { Authorization: 'Bearer abc' },
      });
      await fetch('https://external.example/audio.mp3', { headers: { Accept: 'audio/*' } });
      await flush();

      expect(calls[0].headers).toEqual({
        Authorization: 'Bearer abc',
        'x-app-channel': 'rn',
        'x-app-build': '42',
      });
      expect(calls[1].headers).toEqual({ Accept: 'audio/*' });
      expect(onUpdateRequired).toHaveBeenCalledWith({ minBuild: 99, channel: 'rn' });
    } finally {
      uninstall();
      globalThis.fetch = originalFetch;
    }
  });

  it('WebSocket gửi header x-app-channel/x-app-build khi nối tới Gateway, không gửi ra ngoài', () => {
    const constructed: unknown[][] = [];
    class FakeWebSocket {
      constructor(...args: unknown[]) {
        constructed.push(args);
      }
    }
    const AppWs = createAppWebSocketCtor({
      getBaseUrl: () => 'https://gw.example',
      getBuild: () => 42,
      BaseWebSocket: FakeWebSocket as never,
    });
    new AppWs('wss://gw.example/ws');
    new AppWs('wss://generativelanguage.googleapis.com/ws');

    expect(constructed[0]).toEqual([
      'wss://gw.example/ws',
      undefined,
      { headers: { 'x-app-channel': 'rn', 'x-app-build': '42' } },
    ]);
    expect(constructed[1]).toEqual(['wss://generativelanguage.googleapis.com/ws']);
  });
});

describe('giao diện cập nhật (vi/en)', () => {
  it('ForcedUpdate: alert, không có nút Để sau, không đóng khi bấm back', () => {
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(<ForcedUpdate onUpdate={jest.fn()} errorKey="apkNoLink" />);
    });
    const out = renderText(tree);
    expect(out).toContain('Cần cập nhật để học tiếp');
    expect(out).toContain('Bản này đã cũ, máy chủ không còn hỗ trợ. Tiến độ của bạn vẫn được giữ an toàn.');
    expect(out).toContain('Cập nhật ngay');
    expect(out).toContain('Hãy tải bản mới từ trang giới thiệu Bé Cu Tít.');
    expect(out).not.toContain('Để sau');

    const modal = tree.root.findByType('Modal' as never);
    expect(() => modal.props.onRequestClose()).not.toThrow();
    const dialog = tree.root.findByProps({ testID: 'update-forced-dialog' });
    expect(dialog.props.accessibilityRole).toBe('alert');
    act(() => tree.unmount());
  });

  it('UpdatePrompt nhắc mềm vi và ghi chú thuần chữ không render HTML', () => {
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <UpdatePrompt
          kind="soft"
          version="1.5.2"
          notes={{ vi: '<b>x</b>', en: '<b>x</b>' }}
          onPrimary={jest.fn()}
          onLater={jest.fn()}
        />,
      );
    });
    const out = renderText(tree);
    expect(out).toContain('Có bản mới');
    expect(out).toContain('1.5.2');
    expect(out).toContain('<b>x</b>');
    expect(out).toContain('Để sau');
    expect(out).toContain('Cập nhật');
    act(() => tree.unmount());
  });

  it('chuỗi tiếng Anh khớp host-shell', () => {
    mockLang = 'en';
    expect(updateMessages.t('softTitle')).toBe('A new version is available');
    expect(updateMessages.t('forcedTitle')).toBe('Please update to keep learning');
    expect(updateMessages.t('forcedOffline')).toBe("Update needed when you're online · Downloaded lessons still work");
    expect(updateRowMessages.t('label')).toBe('Check for updates');
    expect(updateRowMessages.t('latest')).toBe('You have the latest version');

    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(<ForcedOfflineBanner topInset={12} />);
    });
    expect(renderText(tree)).toContain("Update needed when you're online · Downloaded lessons still work");
    act(() => tree.unmount());
  });
});
