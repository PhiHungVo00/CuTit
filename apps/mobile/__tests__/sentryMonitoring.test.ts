/* eslint-env jest */

const mockPlatform: {
  OS: 'android' | 'ios';
  Version: number | string;
  constants?: { Release?: string };
} = {
  OS: 'android',
  Version: 34,
  constants: { Release: '14' },
};

const mockNativeModules: {
  CuTitSecureStorage?: { versionName?: string; versionCode?: number };
} = {
  CuTitSecureStorage: { versionName: '1.2.3', versionCode: 1002003 },
};

jest.mock('react-native', () => ({
  Platform: mockPlatform,
  NativeModules: mockNativeModules,
}));

const FAKE_DSN = 'https://testkey123456@o999999.ingest.us.sentry.io/424242';
const EXPECTED_ENDPOINT =
  'https://o999999.ingest.us.sentry.io/api/424242/envelope/?sentry_key=testkey123456&sentry_version=7';

type MonitoringModule = typeof import('../src/monitoring');

describe('monitoring (Sentry envelope thuần)', () => {
  const globalAny = globalThis as {
    __DEV__?: boolean;
    fetch?: typeof fetch;
    ErrorUtils?: {
      getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
      setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
    };
    HermesInternal?: {
      enablePromiseRejectionTracker?: (options: {
        allRejections: boolean;
        onUnhandled: (id: number, error: unknown) => void;
        onHandled?: (id: number) => void;
      }) => void;
    };
  };

  const originalDev = globalAny.__DEV__;
  const originalFetch = globalAny.fetch;
  const originalErrorUtils = globalAny.ErrorUtils;
  const originalHermes = globalAny.HermesInternal;
  const originalDsn = process.env.CUTIT_SENTRY_DSN;

  let fetchMock: jest.Mock;

  function loadModule(): MonitoringModule {
    let mod: MonitoringModule;
    jest.isolateModules(() => {
      mod = require('../src/monitoring');
    });
    return mod!;
  }

  beforeEach(() => {
    mockPlatform.OS = 'android';
    mockPlatform.Version = 34;
    mockPlatform.constants = { Release: '14' };
    mockNativeModules.CuTitSecureStorage = {
      versionName: '1.2.3',
      versionCode: 1002003,
    };
    globalAny.__DEV__ = false;
    delete process.env.CUTIT_SENTRY_DSN;
    fetchMock = jest.fn(() => Promise.resolve({ ok: true }));
    globalAny.fetch = fetchMock as unknown as typeof fetch;
    globalAny.ErrorUtils = undefined;
    globalAny.HermesInternal = undefined;
  });

  afterEach(() => {
    globalAny.__DEV__ = originalDev;
    globalAny.fetch = originalFetch;
    globalAny.ErrorUtils = originalErrorUtils;
    globalAny.HermesInternal = originalHermes;
    if (originalDsn === undefined) {
      delete process.env.CUTIT_SENTRY_DSN;
    } else {
      process.env.CUTIT_SENTRY_DSN = originalDsn;
    }
  });

  test('parseSentryDsn chuyển DSN sang endpoint envelope v7 và từ chối DSN lỗi', () => {
    const { parseSentryDsn } = loadModule();
    expect(parseSentryDsn(FAKE_DSN)).toEqual({ endpoint: EXPECTED_ENDPOINT });
    expect(
      parseSentryDsn('https://abc123@sentry.example.com:8443/sub/77'),
    ).toEqual({
      endpoint:
        'https://sentry.example.com:8443/sub/api/77/envelope/?sentry_key=abc123&sentry_version=7',
    });
    expect(parseSentryDsn('')).toBeNull();
    expect(parseSentryDsn('http://key@o1.sentry.io/1')).toBeNull();
    expect(parseSentryDsn('https://bad-dsn')).toBeNull();
    expect(parseSentryDsn('https://key@bad..host/1')).toBeNull();
    expect(parseSentryDsn('https://key@host:99999/1')).toBeNull();
  });

  test('stripUrls thay mọi scheme URL yêu cầu bằng [url]', () => {
    const { stripUrls } = loadModule();
    const text = [
      'http://a.test/1?x=2',
      'https://b.test/users/abc',
      'ws://c.test/sock',
      'wss://d.test/live?t=9',
      'file:///data/user/0/app/a.txt',
      'content://media/external/images/1',
      'capacitor://localhost/chat',
    ].join(' ');
    expect(stripUrls(text)).toBe(
      '[url] [url] [url] [url] [url] [url] [url]',
    );
  });

  test('parseStackFrames phân tích Hermes và JSC, giữ tên tệp cuối và đảo khung cũ nhất lên đầu', () => {
    const { parseStackFrames } = loadModule();

    const hermesMsg = 'Boom for alice@example.com https://api.test/v1/u/123';
    const hermesStack = [
      `Error: ${hermesMsg}`,
      '    at innerFn (address at /data/user/0/vn.edu.uit.becutit/files/index.android.bundle:1:42000)',
      '    at async outerFn (/Users/dev/project/apps/mobile/src/screens/Chat.tsx:18:5)',
      '    at http://localhost:8081/index.bundle?platform=android:1:99',
    ].join('\n');
    expect(parseStackFrames(hermesStack, hermesMsg)).toEqual([
      { filename: 'index.bundle', lineno: 1, colno: 99 },
      { function: 'outerFn', filename: 'Chat.tsx', lineno: 18, colno: 5 },
      { function: 'innerFn', filename: 'index.android.bundle', lineno: 1, colno: 42000 },
    ]);

    const jscStack = [
      'TypeError: Cannot read',
      'render@/var/containers/Bundle/Application/BeCuTit.app/main.jsbundle:10:20',
      '@main.jsbundle:5:2',
      'global code@main.jsbundle:1:1',
    ].join('\n');
    expect(parseStackFrames(jscStack, 'Cannot read')).toEqual([
      { function: 'global code', filename: 'main.jsbundle', lineno: 1, colno: 1 },
      { filename: 'main.jsbundle', lineno: 5, colno: 2 },
      { function: 'render', filename: 'main.jsbundle', lineno: 10, colno: 20 },
    ]);
  });

  test('không có DSN thì không cài handler và không gọi fetch', () => {
    const setGlobalHandler = jest.fn();
    const enablePromiseRejectionTracker = jest.fn();
    globalAny.ErrorUtils = {
      getGlobalHandler: () => undefined,
      setGlobalHandler,
    };
    globalAny.HermesInternal = { enablePromiseRejectionTracker };

    const { installErrorMonitoring, reportError } = loadModule();
    expect(installErrorMonitoring()).toBe(false);
    reportError(new Error('Should not send'), 'screen');

    expect(setGlobalHandler).not.toHaveBeenCalled();
    expect(enablePromiseRejectionTracker).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('__DEV__ bật thì dù có DSN vẫn không cài handler và không gửi gì', () => {
    process.env.CUTIT_SENTRY_DSN = FAKE_DSN;
    globalAny.__DEV__ = true;
    const setGlobalHandler = jest.fn();
    globalAny.ErrorUtils = {
      getGlobalHandler: () => undefined,
      setGlobalHandler,
    };

    const { installErrorMonitoring, reportError } = loadModule();
    expect(installErrorMonitoring()).toBe(false);
    reportError(new Error('Dev error'), 'window');

    expect(setGlobalHandler).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('có DSN thì gửi envelope đúng định dạng, không chứa URL, email, mã người dùng hay đường dẫn máy', () => {
    process.env.CUTIT_SENTRY_DSN = FAKE_DSN;
    const { reportError } = loadModule();

    const err = new Error(
      'Failed loading https://api.example.com/v1/users/550e8400-e29b-41d4-a716-446655440000?token=secret for alice@example.com from file:///data/user/0/app/a.txt',
    ) as Error & { cause?: { code?: string; message?: string } };
    err.name = 'CustomError';
    err.cause = {
      code: 'ECONN',
      message: 'socket wss://ws.example.com/chat?sid=987654321 failed',
    };
    err.stack = [
      `CustomError: ${err.message}`,
      '    at send (/home/alice/CuTit/apps/mobile/src/chat/send.ts:44:9)',
      '    at root (/data/user/0/vn.edu.uit.becutit/files/index.android.bundle:1:1234)',
    ].join('\n');

    reportError(err, 'screen');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(EXPECTED_ENDPOINT);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'Content-Type': 'application/x-sentry-envelope',
    });

    const lines = (init.body as string).split('\n');
    expect(lines).toHaveLength(3);
    const envHeader = JSON.parse(lines[0]);
    const itemHeader = JSON.parse(lines[1]);
    const payload = JSON.parse(lines[2]);

    expect(envHeader.event_id).toMatch(/^[0-9a-f]{32}$/);
    expect(envHeader.sent_at).toBeTruthy();
    expect(envHeader.dsn).toBeUndefined();

    expect(itemHeader.type).toBe('event');
    expect(itemHeader.length).toBe(Buffer.byteLength(lines[2], 'utf8'));

    expect(payload.release).toBe('becutit-rn@1.2.3');
    expect(payload.environment).toBe('production');
    expect(payload.platform).toBe('javascript');
    expect(payload.tags).toEqual({
      source: 'android',
      app_version: '1.2.3',
      os: 'Android 14',
      where: 'screen',
      cause: 'ECONN socket [url] failed',
    });

    const serialized = init.body as string;
    expect(serialized).not.toMatch(/(?:https?|wss?|file|content|capacitor):\/\//i);
    expect(serialized).not.toContain('alice@example.com');
    expect(serialized).not.toContain('550e8400-e29b-41d4-a716-446655440000');
    expect(serialized).not.toContain('/home/alice/');
    expect(serialized).not.toContain('/data/user/0/');

    const frames = payload.exception.values[0].stacktrace.frames;
    expect(frames).toEqual([
      { function: 'root', filename: 'index.android.bundle', lineno: 1, colno: 1234 },
      { function: 'send', filename: 'send.ts', lineno: 44, colno: 9 },
    ]);
  });

  test('trên iOS đặt nhãn source=ios và os chỉ gồm số chính', () => {
    process.env.CUTIT_SENTRY_DSN = FAKE_DSN;
    mockPlatform.OS = 'ios';
    mockPlatform.Version = '18.4.1';
    mockPlatform.constants = undefined;

    const { reportError } = loadModule();
    reportError(new Error('iOS boom'), 'window');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body.split('\n')[2]);
    expect(payload.tags.source).toBe('ios');
    expect(payload.tags.os).toBe('iOS 18');
    expect(payload.tags.where).toBe('window');
  });

  test('chặn trùng và giữ trần tối đa 5 lỗi khác nhau mỗi lần mở app', () => {
    process.env.CUTIT_SENTRY_DSN = FAKE_DSN;
    const { reportError } = loadModule();

    // Lỗi giống nhau cùng call site, chỉ khác URL token thì bị gộp thành 1.
    const makeSameSiteError = (msg: string) => {
      const e = new Error(msg);
      e.stack = `Error: ${msg}\n    at load (index.android.bundle:1:100)`;
      return e;
    };
    reportError(makeSameSiteError('Unexpected error from https://a.test/1?t=aaa'), 'window');
    reportError(makeSameSiteError('Unexpected error from https://b.test/2?t=bbb'), 'window');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    for (let i = 2; i <= 7; i++) {
      reportError(new Error(`Unique failure #${i}`), 'window');
    }
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  test('bỏ qua các lỗi nhiễu mạng, hủy và từ chối quyền', () => {
    process.env.CUTIT_SENTRY_DSN = FAKE_DSN;
    const { reportError, isNoise } = loadModule();

    const makeNamed = (name: string) => {
      const e = new Error('ignored');
      e.name = name;
      return e;
    };

    const noisy: unknown[] = [
      makeNamed('AbortError'),
      makeNamed('NotAllowedError'),
      makeNamed('TimeoutError'),
      makeNamed('GatewayRequestError'),
      new TypeError('Network request failed'),
      null,
      undefined,
    ];

    for (const err of noisy) {
      expect(isNoise(err)).toBe(true);
      reportError(err, 'promise');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('ErrorUtils.setGlobalHandler luôn gọi tiếp handler cũ và không ném lỗi khi fetch hỏng', () => {
    process.env.CUTIT_SENTRY_DSN = FAKE_DSN;
    const previousHandler = jest.fn();
    let installedHandler: ((error: unknown, isFatal?: boolean) => void) | undefined;

    globalAny.ErrorUtils = {
      getGlobalHandler: () => previousHandler,
      setGlobalHandler: handler => {
        installedHandler = handler;
      },
    };
    fetchMock.mockImplementation(() => {
      throw new Error('fetch blew up');
    });

    const { installErrorMonitoring } = loadModule();
    expect(installErrorMonitoring()).toBe(true);
    expect(installedHandler).toBeDefined();

    const originalError = new Error('real crash');
    expect(() => installedHandler!(originalError, true)).not.toThrow();
    expect(previousHandler).toHaveBeenCalledTimes(1);
    expect(previousHandler).toHaveBeenCalledWith(originalError, true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('HermesInternal.enablePromiseRejectionTracker được cài khi có và bỏ qua an toàn khi thiếu', () => {
    process.env.CUTIT_SENTRY_DSN = FAKE_DSN;
    let trackerOptions:
      | {
          allRejections: boolean;
          onUnhandled: (id: number, error: unknown) => void;
          onHandled?: (id: number) => void;
        }
      | undefined;

    globalAny.HermesInternal = {
      enablePromiseRejectionTracker: options => {
        trackerOptions = options;
      },
    };

    const mod1 = loadModule();
    expect(mod1.installErrorMonitoring()).toBe(true);
    expect(trackerOptions).toBeDefined();
    expect(trackerOptions!.allRejections).toBe(false);

    trackerOptions!.onUnhandled(1, new Error('Unhandled promise boom'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body.split('\n')[2]);
    expect(payload.tags.where).toBe('promise');

    globalAny.HermesInternal = undefined;
    const mod2 = loadModule();
    expect(() => mod2.installErrorMonitoring()).not.toThrow();
  });
});
