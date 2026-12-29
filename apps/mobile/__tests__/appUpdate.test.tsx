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
let mockApkModule: unknown;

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
    get RnApkUpdate() { return mockApkModule; },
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
import { getNativeApkDriver, isProductionDevice, makeApkReceipt, type ApkDriver, type ApkStatus } from '../src/update/apk';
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
    downloadUrl: 'https://becutit.me/tai-apk',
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

const idleStatus = (): ApkStatus => ({ status: 'idle', downloadedBytes: 0, totalBytes: 0 });
function makeDriver() {
  return {
    getDeviceInfo: jest.fn(async () => ({ packageName: 'vn.edu.uit.becutit', releaseProfile: 'production', build: BUILD, version: '1.2.3', debugBuild: false, supported: true })),
    getStatus: jest.fn(async (_id: string): Promise<ApkStatus> => idleStatus()),
    startDownload: jest.fn(async (_receipt: Parameters<ApkDriver['startDownload']>[0], _metered: boolean): Promise<ApkStatus> => idleStatus()),
    cancel: jest.fn(async (_id: string): Promise<ApkStatus> => ({ status: 'cancelled', downloadedBytes: 0, totalBytes: 0 })),
    canInstall: jest.fn(async () => true),
    openInstallSettings: jest.fn(async () => undefined),
    confirmInstall: jest.fn(async (_input: Parameters<ApkDriver['confirmInstall']>[0]): Promise<ApkStatus> => ({ status: 'launched', downloadedBytes: 0, totalBytes: 0 })),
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
  const apk = makeDriver();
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
    apk,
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
    prepareInstall: async()=>({isCurrent:()=>true,verify:async()=>true}),
    ...over,
  };
  return {
    deps,
    apk,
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
  mockApkModule = undefined;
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
    expect(h.openUrl).toHaveBeenCalledWith('https://becutit.me/tai-apk');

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
      versionResp({ status: 'update_available', latestBuild: 45, latestVersion: '1.3.0', downloadUrl: 'https://becutit.me/tai-apk' }),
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
    await flush();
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
    await expect(engine.checkNow()).resolves.toEqual({ kind: 'unsupported' });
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

const APK_BUILD = 2_001_004;
const APK_VERSION = '2.1.4';
const APK_SIZE = 10_000_000;
const APK_SHA = 'a'.repeat(64);
const APK_URL = `https://github.com/PhiHungVo00/CuTit/releases/download/rn-v${APK_VERSION}/becutit-rn-${APK_VERSION}.apk`;
const releaseResponse = (over: Partial<RnAppVersionResponse> = {}) => versionResp({
  latestBuild: APK_BUILD, latestVersion: APK_VERSION, minBuild: 0, status: 'update_available',
  apkFile: { url: APK_URL, sha256: APK_SHA, sizeBytes: APK_SIZE }, ...over,
});
const reported = (status: ApkStatus['status'], bytes = 0, ticket?: string): ApkStatus => ({ status, downloadedBytes: bytes, totalBytes: APK_SIZE, ...(ticket ? { ticket } : {}) });

function requireCard<T extends 'ready' | 'allow' | 'metered' | 'failed'>(engine: ReturnType<typeof createEngine>, kind: T) {
  const card = engine.getView().card;
  if (card?.kind !== kind) throw new Error(`expected ${kind} instead of ${card?.kind}`);
  return card as Extract<NonNullable<typeof card>, { kind: T }>;
}

describe('RN updater: production receipt, explicit native verified install', () => {
  it('detects the actual complete native adapter only on Android; no fake bridge on iOS or absent/missing methods', () => {
    expect(getNativeApkDriver()).toBeNull();
    mockApkModule = { getDeviceInfo: jest.fn() };
    expect(getNativeApkDriver()).toBeNull();
    const actual = makeDriver();
    mockApkModule = actual;
    expect(getNativeApkDriver()).toBe(actual);
    mockPlatform = 'ios';
    expect(getNativeApkDriver()).toBeNull();
  });

  it.each([
    { releaseProfile: 'debug', debugBuild: true },
    { releaseProfile: 'migration-fixture', packageName: 'vn.edu.uit.becutit.migrationfixture' },
    { releaseProfile: 'unsupported', packageName: 'vn.edu.uit.becutit.rn.physicalqa' },
    { supported: false },
    { build: BUILD + 1 },
    { packageName: 'vn.edu.uit.becutit.rn' },
  ])('rejects unsupported installed identity before version requests, downloads or fallback links: %j', async over => {
    const h = makeHarness();
    h.apk.getDeviceInfo.mockResolvedValue({ ...(await h.apk.getDeviceInfo()), ...over });
    h.setNext(200, releaseResponse());
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      await flush();
      await expect(engine.checkNow()).resolves.toEqual({ kind: 'unsupported' });
      engine.forceRequired({ minBuild: APK_BUILD, channel: 'rn' });
      await engine.runSoft();
      await flush();
      expect(h.fetchFn).not.toHaveBeenCalled();
      expect(h.apk.startDownload).not.toHaveBeenCalled();
      expect(h.apk.confirmInstall).not.toHaveBeenCalled();
      expect(h.openUrl).not.toHaveBeenCalled();
      expect(engine.getView().forced).toBe(false);
      expect(engine.getView().card).toBeNull();
    } finally { stop(); }
  });

  it('absent native bridge: no requests, no page or installation', async () => {
    const h = makeHarness({ apk: null });
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      await expect(engine.checkNow()).resolves.toEqual({ kind: 'unsupported' });
      await engine.runForced();
      expect(h.fetchFn).not.toHaveBeenCalled();
      expect(h.openUrl).not.toHaveBeenCalled();
      expect(h.apk.startDownload).not.toHaveBeenCalled();
    } finally { stop(); }
  });

  it.each([
    releaseResponse({ channel: 'apk' }),
    releaseResponse({ minBuild: APK_BUILD + 1 }),
    releaseResponse({ status: 'up_to_date' }),
  ])('incoherent/cross-channel response cannot appear as latest or authorize update: %j', async response => {
    const h = makeHarness();
    h.setNext(200, response);
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      await expect(engine.checkNow()).resolves.toEqual({ kind: 'failed' });
      await engine.runSoft();
      expect(engine.getView().response).toBeNull();
      expect(h.apk.startDownload).not.toHaveBeenCalled();
      expect(h.openUrl).not.toHaveBeenCalled();
    } finally { stop(); }
  });

  it.each([
    { url: APK_URL.replace('/rn-v', '/v') }, { url: `${APK_URL}?x=1` },
    { url: APK_URL.replace('github.com', 'evil.example') }, { url: APK_URL.replace('PhiHungVo00', 'Other') },
    { sha256: 'b'.repeat(63) }, { sizeBytes: 200_000_001 },
  ])('rejects non-receipt URL/hash/size without native download or silent browser fallback: %j', async fields => {
    const h = makeHarness();
    const response = releaseResponse({ apkFile: { ...releaseResponse().apkFile!, ...fields } });
    h.setNext(200, response);
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      expect(makeApkReceipt(response, BUILD, 'r')).toBeNull();
      await engine.checkNow();
      await engine.runSoft();
      expect(h.apk.startDownload).not.toHaveBeenCalled();
      expect(h.openUrl).not.toHaveBeenCalled();
    } finally { stop(); }
  });

  it('matches the Gateway exact 2-billion build ceiling; rejects a canonical APK beyond it', async () => {
    const atLimit = (build: number, version: string) => releaseResponse({ latestBuild: build, latestVersion: version,
      apkFile: { ...releaseResponse().apkFile!, url: `https://github.com/PhiHungVo00/CuTit/releases/download/rn-v${version}/becutit-rn-${version}.apk` } });
    expect(makeApkReceipt(atLimit(2_000_000_000, '2000.0.0'), BUILD, 'r')?.build).toBe(2_000_000_000);
    expect(makeApkReceipt(atLimit(2_000_000_001, '2000.0.1'), BUILD, 'r')).toBeNull();
    const device = await makeDriver().getDeviceInfo();
    expect(isProductionDevice({ ...device, build: 2_000_000_000 }, 2_000_000_000)).toBe(true);
    expect(isProductionDevice({ ...device, build: 2_000_000_001 }, 2_000_000_001)).toBe(false);
  });

  it('requires canonical version/build and exact RN asset; null paired receipt opens only first-party landing on tap', async () => {
    expect(makeApkReceipt(releaseResponse({ latestBuild: APK_BUILD + 1 }), BUILD, 'r')).toBeNull();
    expect(makeApkReceipt(releaseResponse({ latestVersion: '02.1.4' }), BUILD, 'r')).toBeNull();
    const h = makeHarness();
    h.setNext(200, releaseResponse({ apkFile: null }));
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      await engine.checkNow();
      expect(h.openUrl).not.toHaveBeenCalled();
      await engine.runSoft();
      expect(h.openUrl).toHaveBeenCalledWith('https://becutit.me/tai-apk');
      expect(h.apk.startDownload).not.toHaveBeenCalled();
      h.setNext(200, releaseResponse({ apkFile: null, downloadUrl: 'https://evil.example/download' }));
      await engine.runSoft();
      expect(h.openUrl).toHaveBeenCalledTimes(1);
      expect(engine.getView().error).toBe('apkNoLink');
    } finally { stop(); }
  });

  it('actual native byte progress only, 99% until verified; explicit install is separate and launched is not installed', async () => {
    jest.useFakeTimers();
    const h = makeHarness();
    h.setNext(200, releaseResponse());
    h.apk.startDownload.mockResolvedValue(reported('downloading', APK_SIZE / 4));
    h.apk.getStatus.mockResolvedValueOnce(reported('downloading', APK_SIZE)).mockResolvedValue(reported('verified', APK_SIZE, 'ticket-1'));
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      await engine.checkNow();
      expect(h.apk.startDownload).not.toHaveBeenCalled();
      await engine.runSoft();
      const [receipt, allowMetered] = h.apk.startDownload.mock.calls[0];
      expect(receipt).toEqual({ requestId: expect.any(String), url: APK_URL, sha256: APK_SHA, sizeBytes: APK_SIZE, build: APK_BUILD, version: APK_VERSION });
      expect(allowMetered).toBe(false);
      expect(engine.getView().progress).toBe(25);
      await jest.advanceTimersByTimeAsync(500);
      expect(engine.getView().progress).toBe(99);
      expect(engine.getView().card).toBeNull();
      await jest.advanceTimersByTimeAsync(500);
      expect(engine.getView().progress).toBeNull();
      const ready = requireCard(engine, 'ready');
      expect(h.apk.confirmInstall).not.toHaveBeenCalled();
      await engine.runSoft();
      expect(h.apk.confirmInstall).not.toHaveBeenCalled();
      await ready.install();
      expect(h.apk.confirmInstall).toHaveBeenCalledWith({ ticket: 'ticket-1', requestId: receipt.requestId, sha256: APK_SHA, build: APK_BUILD });
      await expect(engine.checkNow()).resolves.toEqual({ kind: 'available', version: APK_VERSION });
      expect(engine.getView().card).toBeNull();
    } finally { stop(); jest.useRealTimers(); }
  });

  it('metered opt-in applies once only to the same verified manifest; Wi-Fi deferral never enables cellular', async () => {
    const h = makeHarness();
    h.setNext(200, releaseResponse());
    h.apk.startDownload.mockResolvedValueOnce(reported('metered')).mockResolvedValue(reported('verified', APK_SIZE, 'ticket-2'));
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      await engine.checkNow();
      await engine.runSoft();
      const card = requireCard(engine, 'metered');
      expect(card.sizeMb).toBe(10);
      expect(h.apk.startDownload.mock.calls[0][1]).toBe(false);
      await card.downloadNow();
      expect(h.apk.startDownload.mock.calls[1][1]).toBe(true);
      expect(h.apk.startDownload.mock.calls[1][0].requestId).not.toBe(h.apk.startDownload.mock.calls[0][0].requestId);
      expect(requireCard(engine, 'ready').version).toBe(APK_VERSION);
      await card.downloadNow();
      expect(h.apk.startDownload).toHaveBeenCalledTimes(2);
    } finally { stop(); }

    const deferred = makeHarness();
    deferred.setNext(200, releaseResponse());
    deferred.apk.startDownload.mockResolvedValue(reported('metered'));
    const next = createEngine(deferred.deps);
    const off = next.start();
    try {
      await next.checkNow(); await next.runSoft();
      requireCard(next, 'metered').waitWifi();
      expect(deferred.apk.startDownload).toHaveBeenCalledTimes(1);
      expect(next.getView().card).toBeNull();
      expect(deferred.apk.startDownload.mock.calls[0][1]).toBe(false);
    } finally { off(); }
  });

  it('new manifest bytes/hash revoke old metered or verified receipt; stale/offline action never launches', async () => {
    const h = makeHarness();
    h.setNext(200, releaseResponse());
    h.apk.startDownload.mockResolvedValue(reported('metered'));
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      await engine.checkNow(); await engine.runSoft();
      const metered = requireCard(engine, 'metered');
      h.setNext(200, releaseResponse({ apkFile: { ...releaseResponse().apkFile!, sha256: 'b'.repeat(64) } }));
      await metered.downloadNow();
      expect(h.apk.startDownload).toHaveBeenCalledTimes(1);
      expect(h.apk.confirmInstall).not.toHaveBeenCalled();
      expect(requireCard(engine, 'failed').kind).toBe('failed');

      h.apk.startDownload.mockResolvedValue(reported('verified', APK_SIZE, 'ticket-3'));
      await engine.runSoft();
      const ready = requireCard(engine, 'ready');
      h.apk.getStatus.mockResolvedValue(reported('verified', APK_SIZE, 'ticket-3'));
      h.setNetworkError(new TypeError('offline'));
      await ready.install();
      expect(h.apk.confirmInstall).not.toHaveBeenCalled();
      expect(requireCard(engine, 'failed').kind).toBe('failed');
      expect(h.apk.cancel).toHaveBeenCalled();
    } finally { stop(); }
  });

  it('permission Settings roundtrip never auto-installs; user taps install again after real allowed state', async () => {
    const h = makeHarness();
    h.setNext(200, releaseResponse());
    h.apk.canInstall.mockResolvedValue(false);
    h.apk.startDownload.mockResolvedValue(reported('verified', APK_SIZE, 'ticket-4'));
    h.apk.getStatus.mockResolvedValue(reported('verified', APK_SIZE, 'ticket-4'));
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      await engine.checkNow(); await engine.runSoft();
      await requireCard(engine, 'allow').openSettings();
      expect(h.apk.openInstallSettings).toHaveBeenCalledTimes(1);
      expect(h.apk.confirmInstall).not.toHaveBeenCalled();
      h.triggerActive(); await flush();
      expect(requireCard(engine, 'allow').kind).toBe('allow');
      h.apk.canInstall.mockResolvedValue(true);
      h.triggerActive(); await flush();
      const ready = requireCard(engine, 'ready');
      expect(h.apk.confirmInstall).not.toHaveBeenCalled();
      await ready.install();
      expect(h.apk.confirmInstall).toHaveBeenCalledTimes(1);
    } finally { stop(); }
  });

  it.each([reported('verified', APK_SIZE - 1, 'ticket-5'), reported('verified', APK_SIZE), reported('failed')])('invalid/native failure is never ready or installable: %j', async status => {
    const h = makeHarness();
    h.setNext(200, releaseResponse());
    h.apk.startDownload.mockResolvedValue(status);
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      await engine.checkNow(); await engine.runSoft();
      expect(requireCard(engine, 'failed').kind).toBe('failed');
      expect(h.apk.confirmInstall).not.toHaveBeenCalled();
      expect(h.openUrl).not.toHaveBeenCalled();
    } finally { stop(); }
  });

  it('rechecks native verified ticket before install; process restart/cached stale ticket cannot launch', async () => {
    const h = makeHarness();
    h.setNext(200, releaseResponse());
    h.apk.startDownload.mockResolvedValue(reported('verified', APK_SIZE, 'ticket-6'));
    h.apk.getStatus.mockResolvedValue(idleStatus());
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      await engine.checkNow(); await engine.runSoft();
      await requireCard(engine, 'ready').install();
      expect(h.apk.confirmInstall).not.toHaveBeenCalled();
      expect(requireCard(engine, 'failed').kind).toBe('failed');
    } finally { stop(); }
  });

  it('foreign 426 never forces RN; coherent same-channel response required to clear real 426', async () => {
    const h = makeHarness();
    h.setNext(200, releaseResponse());
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      await engine.checkNow();
      engine.forceRequired({ minBuild: APK_BUILD, channel: 'apk' });
      await flush();
      expect(engine.getView().forced).toBe(false);
      h.setNext(200, releaseResponse({ channel: 'apk' }));
      engine.forceRequired({ minBuild: APK_BUILD, channel: 'rn' });
      await flush();
      expect(engine.getView().forced).toBe(true);
      expect(h.onRequirementCleared).not.toHaveBeenCalled();
    } finally { stop(); }
  });
});


describe('RN updater forced UI and lifecycle', () => {
  it('shows explicit forced metered choice and separate install action without Later', () => {
    const downloadNow = jest.fn(async () => undefined);
    const waitWifi = jest.fn();
    const install = jest.fn(async () => undefined);
    const onUpdate = jest.fn();
    let tree!: ReactTestRenderer;
    act(() => { tree = create(<ForcedUpdate onUpdate={onUpdate} card={{ kind: 'metered', sizeMb: 10, downloadNow, waitWifi }} />); });
    expect(renderText(tree)).toContain('Tải ngay');
    expect(renderText(tree)).toContain('Đợi Wi-Fi');
    expect(renderText(tree)).not.toContain('Để sau');
    act(() => { tree.root.findAllByProps({ testID: 'update-forced-btn' })[0].props.run(); });
    expect(downloadNow).toHaveBeenCalledTimes(1);
    expect(onUpdate).not.toHaveBeenCalled();
    act(() => { tree.update(<ForcedUpdate onUpdate={onUpdate} card={{ kind: 'ready', version: APK_VERSION, install }} />); });
    expect(renderText(tree)).toContain('Đã tải xong bản mới 2.1.4');
    expect(renderText(tree)).toContain('Cài đặt');
    expect(renderText(tree)).not.toContain('Để sau');
    act(() => { tree.root.findAllByProps({ testID: 'update-forced-btn' })[0].props.run(); });
    expect(install).toHaveBeenCalledTimes(1);
    expect(onUpdate).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('stopping while a native transfer is in flight cancels it and never publishes late ready/launch', async () => {
    const h = makeHarness();
    h.setNext(200, releaseResponse());
    let finish!: (s: ApkStatus) => void;
    h.apk.startDownload.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const engine = createEngine(h.deps);
    const stop = engine.start();
    await engine.checkNow();
    const updating = engine.runSoft();
    await flush();
    expect(h.apk.startDownload).toHaveBeenCalledTimes(1);
    stop();
    finish(reported('verified', APK_SIZE, 'late-ticket'));
    await updating;
    await flush();
    expect(h.apk.cancel).toHaveBeenCalledTimes(1);
    expect(engine.getView().card).toBeNull();
    expect(h.apk.confirmInstall).not.toHaveBeenCalled();
    const calls = h.fetchFn.mock.calls.length;
    await engine.checkNow();
    expect(h.fetchFn).toHaveBeenCalledTimes(calls);
  });

  it('a pre-426 check cannot clear a new real requirement; only a later matching authoritative check can', async () => {
    const h = makeHarness();
    h.setNext(200, releaseResponse());
    const engine = createEngine(h.deps);
    const stop = engine.start();
    try {
      await engine.checkNow();
      let finish!: (r: Response) => void;
      h.fetchFn.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      const oldCheck = engine.check({ force: true });
      await flush();
      h.setNext(200, releaseResponse({ channel: 'apk' }));
      engine.forceRequired({ minBuild: APK_BUILD, channel: 'rn' });
      await flush();
      expect(engine.getView().forced).toBe(true);
      finish({ ok: true, status: 200, json: async () => releaseResponse() } as Response);
      await oldCheck;
      await flush();
      expect(engine.getView().forced).toBe(true);
      expect(h.onRequirementCleared).not.toHaveBeenCalled();
      h.setNext(200, releaseResponse());
      await engine.check({ force: true });
      expect(engine.getView().forced).toBe(false);
      expect(h.onRequirementCleared).toHaveBeenCalledTimes(1);
    } finally { stop(); }
  });
});


it('OS installer handoff is never cancelled on cleanup, and native cancellation on return is shown honestly', async () => {
  const h = makeHarness();
  h.setNext(200, releaseResponse());
  h.apk.startDownload.mockResolvedValue(reported('verified', APK_SIZE, 'os-ticket'));
  h.apk.getStatus.mockResolvedValue(reported('verified', APK_SIZE, 'os-ticket'));
  const engine = createEngine(h.deps);
  const stop = engine.start();
  try {
    await engine.checkNow(); await engine.runSoft();
    await requireCard(engine, 'ready').install();
    expect(h.apk.confirmInstall).toHaveBeenCalledTimes(1);
    h.apk.getStatus.mockResolvedValue(reported('launched', APK_SIZE));
    h.triggerActive(); await flush();
    await engine.runSoft();
    expect(h.apk.confirmInstall).toHaveBeenCalledTimes(1);
    expect(h.apk.startDownload).toHaveBeenCalledTimes(1);
    expect(engine.getView().soft).toBeNull();
    h.apk.getStatus.mockResolvedValue(reported('cancelled'));
    h.triggerActive(); await flush();
    expect(requireCard(engine, 'failed').kind).toBe('failed');
    expect(h.apk.confirmInstall).toHaveBeenCalledTimes(1);
    expect(h.apk.cancel).not.toHaveBeenCalled();
  } finally { stop(); }

  const race = makeHarness();
  race.setNext(200, releaseResponse());
  race.apk.startDownload.mockResolvedValue(reported('verified', APK_SIZE, 'race-ticket'));
  race.apk.getStatus.mockResolvedValue(reported('verified', APK_SIZE, 'race-ticket'));
  let launched!: (s: ApkStatus) => void;
  race.apk.confirmInstall.mockImplementation(() => new Promise(resolve => { launched = resolve; }));
  const next = createEngine(race.deps);
  const off = next.start();
  await next.checkNow(); await next.runSoft();
  const installing = requireCard(next, 'ready').install();
  // Await the additional proof/receipt/readback boundaries without weakening
  // the one-call / no-native-cancel assertions.
  try {
    for(let i=0;i<10&&!race.apk.confirmInstall.mock.calls.length;i++)await flush();
    expect(race.apk.confirmInstall).toHaveBeenCalledTimes(1);
    off();
    launched(reported('launched', APK_SIZE));
    await installing;await flush();
    expect(race.apk.cancel).not.toHaveBeenCalled();
    expect(next.getView().card).toBeNull();
  }finally{off();launched?.(reported('launched',APK_SIZE));await installing;}
});

// Durable pre-install proof must be current again after asynchronous receipt/permission checks.
type UpdateProof={isCurrent():boolean;verify():Promise<boolean>};
type DurablePreInstall = { prepareInstall: () => Promise<UpdateProof|null> };
function withInstallBarrier(prepareInstall: DurablePreInstall['prepareInstall']) {
  // Extra dependency intentionally supplied as a proposed boundary without changing EngineDeps/product.
  const h = makeHarness();
  Object.assign(h.deps, { prepareInstall });
  h.setNext(200, releaseResponse());
  h.apk.startDownload.mockResolvedValue(reported('verified', APK_SIZE, 'durable-install-ticket'));
  h.apk.getStatus.mockResolvedValue(reported('verified', APK_SIZE, 'durable-install-ticket'));
  const engine=createEngine(h.deps);
  return {h,engine};
}
describe('RN pre-install durable storage guard',()=>{
  it('waits for owner-bound learning/outbox write readback before any native OS handoff',async()=>{
    let durable!:(ready:UpdateProof|null)=>void;
    const prepare=jest.fn(()=>new Promise<UpdateProof|null>(resolve=>{durable=resolve;}));
    const {h,engine}=withInstallBarrier(prepare),off=engine.start();
    try{
      await engine.checkNow();await engine.runSoft();
      const task=requireCard(engine,'ready').install();
      await flush();
      // Handoff cannot run while durable storage preparation is pending.
      try{expect(prepare).toHaveBeenCalledTimes(1);expect(h.apk.confirmInstall).not.toHaveBeenCalled();}
      finally{durable?.({isCurrent:()=>true,verify:async()=>true});await task;}
      expect(h.apk.confirmInstall).toHaveBeenCalledTimes(1);
    }finally{off();}
  });
  it('storage failure or owner transition prevents install even with fully verified artifact',async()=>{
    const prepare=jest.fn(async()=>null);
    const {h,engine}=withInstallBarrier(prepare),off=engine.start();
    try{
      await engine.checkNow();await engine.runSoft();await requireCard(engine,'ready').install();
      expect(prepare).toHaveBeenCalledTimes(1);expect(h.apk.confirmInstall).not.toHaveBeenCalled();
      expect(requireCard(engine,'failed').openPage).toBeNull();
    }finally{off();}
  });
  it('offline bounded flush ends after 3 s only if local learning and exact outbox bytes are durable',async()=>{
    jest.useFakeTimers();
    // Synthetic boundary models durable local writes succeeded; network flush is unavailable.
    // The future production hook must enforce the bounded network step with actual durable readback.
    const prepare=jest.fn(()=>new Promise<UpdateProof>(resolve=>setTimeout(()=>resolve({isCurrent:()=>true,verify:async()=>true}),3000)));
    const {h,engine}=withInstallBarrier(prepare),off=engine.start();
    try{
      await engine.checkNow();await engine.runSoft();
      const task=requireCard(engine,'ready').install();
      await jest.advanceTimersByTimeAsync(2999);
      try{expect(prepare).toHaveBeenCalledTimes(1);expect(h.apk.confirmInstall).not.toHaveBeenCalled();}
      finally{await jest.advanceTimersByTimeAsync(1);await task;}
      expect(h.apk.confirmInstall).toHaveBeenCalledTimes(1);
    }finally{off();jest.useRealTimers();}
  });
});

it('native direct install refuses missing or invalidated local proof with no external bypass',async()=>{
 for(const hook of [undefined,async()=>({isCurrent:()=>false,verify:async()=>true}),async()=>({isCurrent:()=>true,verify:async()=>false})]){
   const h=makeHarness({prepareInstall:hook}),engine=createEngine(h.deps),off=engine.start();
   h.setNext(200,releaseResponse());h.apk.startDownload.mockResolvedValue(reported('verified',APK_SIZE,'fence'));h.apk.getStatus.mockResolvedValue(reported('verified',APK_SIZE,'fence'));
   try{await engine.checkNow();await engine.runSoft();await requireCard(engine,'ready').install();
    expect(h.apk.confirmInstall).not.toHaveBeenCalled();expect(requireCard(engine,'failed').openPage).toBeNull();
   }finally{off();}
 }
});

test('changed manifest during local durability barrier does not hand off the stale verified ticket',async()=>{
 const h=makeHarness(),proof={isCurrent:()=>true,verify:async()=>true};
 h.setNext(200,releaseResponse());
 h.apk.startDownload.mockResolvedValue(reported('verified',APK_SIZE,'stale'));
 h.apk.getStatus.mockResolvedValue(reported('verified',APK_SIZE,'stale'));
 h.deps.prepareInstall=async()=>{h.setNext(200,releaseResponse({apkFile:null}));return proof;};
 const engine=createEngine(h.deps),off=engine.start();
 try{await engine.checkNow();await engine.runSoft();await requireCard(engine,'ready').install();
  expect(h.apk.confirmInstall).not.toHaveBeenCalled();
  // The existing manifest refresh invalidates/cancels the old transfer itself;
  // no stale ready card and no automatic browser handoff.
  await flush();expect(engine.getView().card?.kind).not.toBe('ready');
  expect(h.openUrl).not.toHaveBeenCalled();expect(h.apk.cancel).toHaveBeenCalledTimes(1);
 }finally{off();}
});
