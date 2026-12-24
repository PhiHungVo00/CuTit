import { BrowserClient, defaultStackParser, makeFetchTransport } from '@sentry/browser';
import { errorCause, errorKey, EventThrottle, safeEvent, type RawEvent } from '@vietlearning/shared/monitoring';
import { getPlatform, isNativeApp } from '../native/platform';
import { detectChannel } from '../update/channel';
import type { ErrorPlace } from './reportError';

/**
 * Gửi lỗi của web và APK sang Sentry (chunk lười, xem reportError.ts). Không bật tích hợp nào của SDK: không vết thao tác,
 * không địa chỉ trang, không phiên, không ghi màn hình. `safeEvent` dựng lại sự kiện, chỉ còn loại lỗi, thông báo đã lọc và stack.
 */

/** Mỗi lần mở app: tối đa 5 lỗi khác nhau, để một máy hỏng không dùng hết hạn mức chung */
const throttle = new EventThrottle(24 * 3600_000, 5);

/** Mất mạng, người dùng hủy hoặc từ chối quyền, trình duyệt tự báo: không phải lỗi của app */
const NOISE = /ResizeObserver loop|Failed to fetch|Load failed|NetworkError|network error|Importing a module script failed|dynamically imported module|Unable to preload CSS|play\(\) request was interrupted/i;
const NOISE_NAMES = new Set(['AbortError', 'NotAllowedError', 'TimeoutError', 'GatewayRequestError']);

export function isNoise(err: unknown): boolean {
  // Mã của trang khác hoặc tiện ích trình duyệt: `error` rỗng, không có gì để tìm
  if (err === null || err === undefined) return true;
  const e = err as { name?: string; message?: string };
  return NOISE_NAMES.has(e.name ?? '') || NOISE.test(e.message ?? '');
}

/** "Android 14", "Chrome 131": chỉ số chính, không có tên máy */
export function coarseAgent(ua: string): { os: string; browser: string } {
  const pick = (re: RegExp, name: string) => {
    const m = re.exec(ua);
    return m ? `${name} ${m[1]}` : null;
  };
  return {
    os: pick(/Android (\d+)/, 'Android') ?? pick(/(?:iPhone )?OS (\d+)_\d+/, 'iOS') ?? (/Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'khác'),
    browser: pick(/Edg\/(\d+)/, 'Edge') ?? pick(/Firefox\/(\d+)/, 'Firefox') ?? pick(/Chrome\/(\d+)/, 'Chrome') ?? pick(/Version\/(\d+).*Safari/, 'Safari') ?? 'khác'
  };
}

let client: BrowserClient | undefined;

function start(): BrowserClient {
  const c = new BrowserClient({
    dsn: import.meta.env.VITE_SENTRY_DSN,
    release: `becutit-app@${import.meta.env.VITE_APP_VERSION}`,
    environment: 'production',
    transport: makeFetchTransport,
    stackParser: defaultStackParser,
    integrations: [],
    sendClientReports: false,
    enhanceFetchErrorMessages: false,
    dataCollection: { userInfo: false }, // không để Sentry suy ra IP từ kết nối
    beforeSend: (event) => safeEvent(event as RawEvent) as typeof event
  });
  c.init();
  return c;
}

export function send(err: unknown, where: ErrorPlace): void {
  if (isNoise(err) || !throttle.allow(errorKey(err))) return;
  client ??= start();
  const error = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Lỗi không phải kiểu Error');
  client.captureException(error, {
    captureContext: {
      tags: { source: isNativeApp ? getPlatform() : 'web', channel: detectChannel(), app_version: import.meta.env.VITE_APP_VERSION, where, cause: errorCause(error), ...coarseAgent(navigator.userAgent) }
    }
  });
}
