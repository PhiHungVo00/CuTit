import { createStackParser, createTransport, SDK_VERSION, type Event } from '@sentry/core';
import { nodeStackLineParser, ServerRuntimeClient } from '@sentry/core/server';
import { errorKey, EventThrottle, safeEvent, scrubText, type RawEvent } from '@vietlearning/shared/monitoring';
import type { GatewayConfig } from '../../config.js';

/**
 * Báo lỗi máy chủ sang Sentry (kế hoạch SaaS S1.1). Không đặt SENTRY_DSN => mọi hàm là việc rỗng.
 *
 * Dùng thẳng lõi `@sentry/core` thay vì `@sentry/node`: không tự móc vào HTTP/DB, không OpenTelemetry (máy ảo chỉ có 1 GB RAM)
 * và không tự thu header, thân yêu cầu hay biến cục bộ. Mọi sự kiện còn được dựng lại bởi `safeEvent` trước khi gửi.
 */
export interface ErrorReporter {
  readonly enabled: boolean;
  capture(err: unknown, tags?: Record<string, string | number | undefined>): void;
  /** Cảnh báo vận hành (hạn mức). Cùng `fingerprint` => cùng một mục trên Sentry nên chỉ có một email. */
  alert(message: string, fingerprint: string[], tags?: Record<string, string | number | undefined>): void;
  flush(timeoutMs?: number): Promise<void>;
}

export const NO_REPORTER: ErrorReporter = { enabled: false, capture() {}, alert() {}, flush: async () => undefined };

/** Cùng một lỗi: một lần mỗi giờ. Cả máy chủ: 100 lỗi/ngày, chừa phần còn lại của 5.000 lỗi/tháng cho web và APK. */
const PER_ERROR_MS = 3600_000;
const PER_DAY = 100;
const SEND_TIMEOUT_MS = 5_000;

export function createErrorReporter(
  config: Pick<GatewayConfig, 'SENTRY_DSN' | 'SENTRY_ENVIRONMENT' | 'SENTRY_RELEASE'>,
  opts: { fetch?: typeof fetch; now?: () => number } = {}
): ErrorReporter {
  if (!config.SENTRY_DSN) return NO_REPORTER;
  const doFetch = opts.fetch ?? fetch;
  const throttle = new EventThrottle(PER_ERROR_MS, PER_DAY, opts.now);
  const client = new ServerRuntimeClient({
    dsn: config.SENTRY_DSN,
    environment: config.SENTRY_ENVIRONMENT,
    release: config.SENTRY_RELEASE,
    platform: 'node',
    integrations: [],
    stackParser: createStackParser(nodeStackLineParser()),
    sendClientReports: false,
    dataCollection: { userInfo: false },
    _metadata: { sdk: { name: 'sentry.javascript.node', version: SDK_VERSION, settings: { infer_ip: 'never' } } },
    transport: (o) =>
      createTransport(o, async (req) => {
        const res = await doFetch(o.url, {
          method: 'POST',
          body: req.body as BodyInit,
          headers: o.headers,
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS)
        });
        await res.arrayBuffer().catch(() => undefined); // giải phóng kết nối
        return {
          statusCode: res.status,
          headers: { 'x-sentry-rate-limits': res.headers.get('x-sentry-rate-limits'), 'retry-after': res.headers.get('retry-after') }
        };
      }),
    beforeSend: (event) => safeEvent(event as RawEvent) as typeof event
  });
  client.init();

  const clean = (tags: Record<string, string | number | undefined> = {}) =>
    ({ source: 'gateway', ...Object.fromEntries(Object.entries(tags).filter(([, v]) => v !== undefined)) }) as Record<string, string | number>;

  return {
    enabled: true,
    capture(err, tags) {
      // Báo lỗi không bao giờ được làm hỏng yêu cầu đang xử lý
      try {
        if (!throttle.allow(errorKey(err))) return;
        const error = err instanceof Error ? err : new Error(scrubText(err));
        client.captureException(error, { captureContext: { tags: clean(tags) } });
      } catch {
        /* bỏ qua */
      }
    },
    alert(message, fingerprint, tags) {
      try {
        const event: Event = { message, level: 'warning', fingerprint, tags: clean(tags) };
        client.captureEvent(event);
      } catch {
        /* bỏ qua */
      }
    },
    async flush(timeoutMs = 2000) {
      await Promise.resolve(client.flush(timeoutMs)).catch(() => undefined);
    }
  };
}

/** Mức cảnh báo trở lên của pino (warn = 40) */
const WARN_LEVEL = 40;
/** Đã được báo kèm đường dẫn ở setErrorHandler */
export const REQUEST_ERROR_MSG = 'gateway error';

/**
 * Hook pino: việc nền hỏng trong Gateway đều ghi `log.warn|error({ err }, '...')`, nên bắt ở một chỗ thay vì sửa từng nơi.
 * Chỉ lấy đối tượng lỗi và câu mô tả cố định, không gửi các trường khác của dòng log.
 */
export function reportLoggedErrors(reporter: ErrorReporter) {
  return function logMethod(this: unknown, args: unknown[], method: (...a: unknown[]) => void, level: number): void {
    const [obj, msg] = args;
    const err = obj instanceof Error ? obj : (obj as { err?: unknown } | null | undefined)?.err;
    if (level >= WARN_LEVEL && err instanceof Error && msg !== REQUEST_ERROR_MSG && !isExpected(err)) {
      reporter.capture(err, { where: typeof msg === 'string' ? msg : undefined, code: (err as { code?: string }).code });
    }
    method.apply(this, args);
  };
}

/** Lỗi có chủ đích của app (GatewayError, 4xx của Fastify…): có `statusCode` dưới 500, hoặc 5xx kèm `code` do ta đặt (vd. provider_unavailable) */
export function isExpected(err: unknown): boolean {
  const e = err as { statusCode?: number; code?: string } | null;
  if (typeof e?.statusCode !== 'number') return false;
  return e.statusCode < 500 || (e.statusCode > 500 && typeof e.code === 'string');
}
