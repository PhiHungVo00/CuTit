import { Platform } from 'react-native';
import {
  errorCause,
  errorKey,
  EventThrottle,
  safeEvent,
  type RawEvent,
} from '@vietlearning/shared/monitoring';
import { getAppVersion } from '../update/appInfo';
import { buildEnvelope, makeEventId, parseSentryDsn } from './dsn';
import { isNoise, parseStackFrames, stripUrls } from './sanitize';

export type ErrorPlace = 'window' | 'promise' | 'screen';
type ErrorLevel = 'error' | 'fatal';

interface ErrorUtilsLike {
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
}

interface HermesInternalLike {
  enablePromiseRejectionTracker?: (options: {
    allRejections: boolean;
    onUnhandled: (id: number, error: unknown) => void;
    onHandled?: (id: number) => void;
  }) => void;
}

interface NormalizedError {
  name: string;
  message: string;
  stack: string;
  cause: string | undefined;
}

const DAY_MS = 24 * 3600_000;
/** Mỗi lần mở app tối đa 5 lỗi khác nhau. */
const throttle = new EventThrottle(DAY_MS, 5);
let installed = false;

function readBuildDsn(): string {
  // Rspack DefinePlugin thay trực tiếp biểu thức này lúc dựng (mặc định chuỗi rỗng).
  const raw = process.env.CUTIT_SENTRY_DSN;
  return typeof raw === 'string' ? raw.trim() : '';
}

function isDevBuild(): boolean {
  return typeof __DEV__ !== 'undefined' && Boolean(__DEV__);
}

function extractMajor(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return undefined;
  }
  const match = /^(\d+)/.exec(String(value).trim());
  return match?.[1];
}

/** Chỉ trả "Android <số chính>" hoặc "iOS <số chính>". */
function formatOs(): string | undefined {
  if (Platform.OS === 'android') {
    const constants = (Platform as { constants?: { Release?: unknown } }).constants;
    const major = extractMajor(constants?.Release) ?? extractMajor(Platform.Version);
    return major ? `Android ${major}` : undefined;
  }
  if (Platform.OS === 'ios') {
    const major = extractMajor(Platform.Version);
    return major ? `iOS ${major}` : undefined;
  }
  return undefined;
}

function safeAppVersion(): string {
  try {
    return getAppVersion();
  } catch {
    return '0.0.0';
  }
}

function safeCause(err: unknown): string | undefined {
  const c = (err as { cause?: { code?: unknown; message?: unknown } } | null | undefined)?.cause;
  if (!c || typeof c !== 'object') {
    return undefined;
  }
  return errorCause({
    cause: {
      code: typeof c.code === 'string' ? stripUrls(c.code) : c.code,
      message: typeof c.message === 'string' ? stripUrls(c.message) : c.message,
    },
  });
}

function normalizeError(err: unknown): NormalizedError {
  if (err instanceof Error) {
    return {
      name: typeof err.name === 'string' && err.name ? err.name : 'Error',
      message: typeof err.message === 'string' ? err.message : '',
      stack: typeof err.stack === 'string' ? err.stack : '',
      cause: safeCause(err),
    };
  }
  if (typeof err === 'string') {
    return { name: 'Error', message: err, stack: '', cause: undefined };
  }
  return {
    name: 'Error',
    message: 'Lỗi không phải kiểu Error',
    stack: '',
    cause: safeCause(err),
  };
}

function throttleKey(err: unknown, info: NormalizedError, frames: ReturnType<typeof parseStackFrames>): string {
  const safeMsg = stripUrls(info.message);
  if (!(err instanceof Error)) {
    return safeMsg;
  }
  const keyErr = new Error(safeMsg);
  keyErr.name = stripUrls(info.name);
  const top = frames[frames.length - 1];
  const topLine = top
    ? `at ${top.function ?? 'anonymous'} (${top.filename ?? 'unknown'}:${top.lineno ?? 0}:${top.colno ?? 0})`
    : '';
  keyErr.stack = `${keyErr.name}: ${safeMsg}${topLine ? `\n    ${topLine}` : ''}`;
  if (info.cause) {
    (keyErr as { cause?: { message: string } }).cause = { message: info.cause };
  }
  return errorKey(keyErr);
}

/**
 * Báo một lỗi JS về Sentry qua `fetch` thuần theo giao thức envelope.
 * Không bao giờ ném lỗi ra ngoài.
 */
export function reportError(
  err: unknown,
  where: ErrorPlace,
  level: ErrorLevel = 'error',
): void {
  try {
    if (isDevBuild()) {
      return;
    }
    const parsedDsn = parseSentryDsn(readBuildDsn());
    if (!parsedDsn || isNoise(err)) {
      return;
    }

    const info = normalizeError(err);
    const frames = parseStackFrames(info.stack, info.message);
    const key = throttleKey(err, info, frames);
    if (!throttle.allow(key)) {
      return;
    }

    const appVersion = safeAppVersion();
    const source: 'android' | 'ios' = Platform.OS === 'ios' ? 'ios' : 'android';
    const os = formatOs();
    const rawEvent: RawEvent = {
      event_id: makeEventId(),
      timestamp: Math.floor(Date.now() / 1000),
      platform: 'javascript',
      level,
      release: `becutit-rn@${appVersion}`,
      environment: 'production',
      tags: {
        source,
        app_version: appVersion,
        where,
        ...(os ? { os } : {}),
        ...(info.cause ? { cause: info.cause } : {}),
      },
      exception: {
        values: [
          {
            type: stripUrls(info.name),
            value: stripUrls(info.message),
            ...(frames.length > 0 ? { stacktrace: { frames } } : {}),
          },
        ],
      },
    };

    const sanitized = safeEvent(rawEvent);
    const body = buildEnvelope(sanitized);
    const response = fetch(parsedDsn.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-sentry-envelope' },
      body,
      credentials: 'omit',
    });
    if (response && typeof response.catch === 'function') {
      response.catch(() => undefined);
    }
  } catch {
    // Hàm báo lỗi không bao giờ được ném lỗi.
  }
}

/**
 * Cài bộ bắt lỗi JavaScript toàn cục (ErrorUtils + promise rejection trên Hermes).
 * Không cài khi `__DEV__` bật hoặc không có DSN hợp lệ.
 */
export function installErrorMonitoring(): boolean {
  try {
    if (installed || isDevBuild()) {
      return false;
    }
    if (!parseSentryDsn(readBuildDsn())) {
      return false;
    }

    installed = true;
    const g = globalThis as {
      ErrorUtils?: ErrorUtilsLike;
      HermesInternal?: HermesInternalLike;
    };

    const errorUtils = g.ErrorUtils;
    if (errorUtils && typeof errorUtils.setGlobalHandler === 'function') {
      const previous =
        typeof errorUtils.getGlobalHandler === 'function'
          ? errorUtils.getGlobalHandler()
          : undefined;
      errorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
        reportError(error, 'window', isFatal ? 'fatal' : 'error');
        if (typeof previous === 'function') {
          previous(error, isFatal);
        }
      });
    }

    const hermes = g.HermesInternal;
    if (hermes && typeof hermes.enablePromiseRejectionTracker === 'function') {
      hermes.enablePromiseRejectionTracker({
        allRejections: false,
        onUnhandled: (_id: number, error: unknown) => {
          reportError(error, 'promise');
        },
        onHandled: () => undefined,
      });
    }

    return true;
  } catch {
    return false;
  }
}

export { parseSentryDsn, buildEnvelope, utf8ByteLength } from './dsn';
export { stripUrls, basenameFile, parseStackFrames, isNoise } from './sanitize';
