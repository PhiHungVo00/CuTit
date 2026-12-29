import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createStackParser, createTransport, SDK_VERSION, type Event } from '@sentry/core';
import { nodeStackLineParser, ServerRuntimeClient } from '@sentry/core/server';
import { errorCause, errorKey, EventThrottle, safeEvent, scrubText, type RawEvent, type ThrottleState } from '@vietlearning/shared/monitoring';
import { dbErrorCode, redactDbError } from '../../lib/dbErrorRedact.js';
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
  /** Cảnh báo vận hành (hạn mức). Cùng `fingerprint` => cùng một mục trên Sentry nên chỉ có một email. Trả `false` khi Sentry chưa nhận, để nơi gọi thử lại. */
  alert(message: string, fingerprint: string[], tags?: Record<string, string | number | undefined>): Promise<boolean>;
  flush(timeoutMs?: number): Promise<void>;
}

export const NO_REPORTER: ErrorReporter = { enabled: false, capture() {}, alert: async () => true, flush: async () => undefined };

/** Cùng một lỗi: một lần mỗi giờ. Cả máy chủ: 100 lỗi/ngày, chừa phần còn lại của 5.000 lỗi/tháng cho web và APK. */
const PER_ERROR_MS = 3600_000;
const PER_DAY = 100;
const SEND_TIMEOUT_MS = 5_000;
/** Lỗi làm tiến trình dừng: systemd chạy lại ngay, nên phải nhớ đã gửi hay chưa qua các lần khởi động */
const FATAL = new Set(['uncaughtException', 'startup', 'listen']);

export function createErrorReporter(
  config: Pick<GatewayConfig, 'SENTRY_DSN' | 'SENTRY_ENVIRONMENT' | 'SENTRY_RELEASE'> & Partial<Pick<GatewayConfig, 'BLOB_DIR'>>,
  opts: { fetch?: typeof fetch; now?: () => number } = {}
): ErrorReporter {
  if (!config.SENTRY_DSN) return NO_REPORTER;
  const doFetch = opts.fetch ?? fetch;
  const throttle = new EventThrottle(PER_ERROR_MS, PER_DAY, opts.now);
  // Cạnh thư mục tệp (ổ ghi được duy nhất của dịch vụ); không ghi được thì dùng thư mục tạm
  const saved = config.BLOB_DIR ? [join(dirname(config.BLOB_DIR), 'sentry-state.json'), join(tmpdir(), 'becutit-sentry-state.json')] : [];
  for (const f of saved) {
    const s = readState(f);
    if (s) throttle.restore(s);
  }
  const persist = (): boolean => saved.length === 0 || saved.some((f) => writeState(f, throttle.snapshot()));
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
  const waiting = new Map<string, (ok: boolean) => void>();
  client.on('afterSendEvent', (event, res) => {
    const code = (res as { statusCode?: number } | undefined)?.statusCode ?? 0;
    waiting.get(event.event_id ?? '')?.(code >= 200 && code < 300);
  });

  const clean = (tags: Record<string, string | number | undefined> = {}) =>
    ({ source: 'gateway', ...Object.fromEntries(Object.entries(tags).filter(([, v]) => v !== undefined)) }) as Record<string, string | number>;

  return {
    enabled: true,
    capture(err, tags) {
      // Báo lỗi không bao giờ được làm hỏng yêu cầu đang xử lý
      try {
        const safe = redactDbError(err);
        // Việc nền: hai việc khác nhau cùng hỏng vì mạng là hai lỗi. Yêu cầu của người dùng thì gộp, kẻo một lần mất DB chiếm hết trần ngày
        const key = `${tags?.method ? '' : (tags?.where ?? '')}|${errorKey(safe)}`;
        if (!throttle.allow(hash(key))) return;
        if (!persist() && FATAL.has(String(tags?.where))) return;
        const error = safe instanceof Error ? safe : new Error(scrubText(safe));
        client.captureException(error, { captureContext: { tags: clean({ cause: errorCause(safe), ...tags }) } });
      } catch {
        /* bỏ qua */
      }
    },
    async alert(message, fingerprint, tags) {
      const key = hash(`alert|${fingerprint.join('|')}`);
      if (!throttle.allow(key, { capped: false })) return true; // vừa gửi xong, kể cả trước khi khởi động lại
      const ok = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), 2 * SEND_TIMEOUT_MS);
        timer.unref();
        const id = randomUUID().replaceAll('-', '');
        const done = (v: boolean) => {
          clearTimeout(timer);
          waiting.delete(id);
          resolve(v);
        };
        waiting.set(id, done);
        try {
          const event: Event = { event_id: id, message, level: 'warning', fingerprint, tags: clean(tags) };
          client.captureEvent(event, { event_id: id });
        } catch {
          done(false);
        }
      });
      if (!ok) throttle.forget(key);
      persist();
      return ok;
    },
    async flush(timeoutMs = 2000) {
      await Promise.resolve(client.flush(timeoutMs)).catch(() => undefined);
    }
  };
}

/** Tệp trạng thái chỉ chứa mã băm và giờ gửi, không chứa nội dung lỗi */
const hash = (key: string): string => createHash('sha256').update(key).digest('hex').slice(0, 24);

function readState(file: string): ThrottleState | null {
  try {
    const s = JSON.parse(readFileSync(file, 'utf8')) as ThrottleState;
    return Array.isArray(s.seen) && s.seen.every((e) => Array.isArray(e) && typeof e[1] === 'number') && typeof s.windowStart === 'number' && typeof s.sent === 'number' ? s : null;
  } catch {
    return null; // lần đầu, hoặc tệp hỏng
  }
}

function writeState(file: string, s: ThrottleState): boolean {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(s), { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

/** Mã lỗi ngắn (`EAUTH`, `ECONNREFUSED`): dùng khi không ghi cả đối tượng lỗi vì nó có thể chứa địa chỉ email */
export function errCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && /^[A-Za-z][A-Za-z0-9_]{1,40}$/.test(code) ? code : undefined;
}

/** Mức cảnh báo trở lên của pino (warn = 40) */
const WARN_LEVEL = 40;
/** Đã được báo kèm đường dẫn ở setErrorHandler */
export const REQUEST_ERROR_MSG = 'gateway error';
/** Đã được báo ở index.ts */
export const LISTEN_ERROR_MSG = 'gateway listen failed';

/**
 * Hook pino: việc nền hỏng trong Gateway đều ghi `log.warn|error({ err }, '...')`, nên bắt ở một chỗ thay vì sửa từng nơi.
 * Nơi cố ý không ghi đối tượng lỗi (thư: có địa chỉ người nhận) thì thêm `report: true`, chỉ câu mô tả và `code` được gửi.
 * Chỉ lấy đối tượng lỗi và câu mô tả cố định, không gửi các trường khác của dòng log.
 */
export function reportLoggedErrors(reporter: ErrorReporter) {
  return function logMethod(this: unknown, args: unknown[], method: (...a: unknown[]) => void, level: number): void {
    const [obj, msg] = args;
    const err = obj instanceof Error ? obj : (obj as { err?: unknown } | null | undefined)?.err;
    if (level >= WARN_LEVEL && msg !== REQUEST_ERROR_MSG && msg !== LISTEN_ERROR_MSG) {
      if (err instanceof Error) {
        if (!isExpected(err)) reporter.capture(err, { where: typeof msg === 'string' ? msg : undefined, code: dbErrorCode(err) });
      } else if (typeof msg === 'string' && (obj as { report?: unknown } | null | undefined)?.report === true) {
        reporter.capture(new Error(msg), { where: msg, code: errCode(obj) });
      }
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
