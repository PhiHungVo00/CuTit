/**
 * Lọc và phân tích lỗi phía app React Native trước khi đưa qua
 * `@vietlearning/shared/monitoring`.
 * Không phụ thuộc SDK ngoài hay module native.
 */

export interface SentryFrame {
  filename?: string;
  function?: string;
  lineno?: number;
  colno?: number;
}

const MAX_FRAMES = 50;
const MAX_FUNC = 120;
const MAX_FILE = 120;

const URL_PATTERN = /\b(?:https?|wss?|file|content|capacitor):\/\/[^\s"'<>)]*/gi;

const NOISE_NAMES = new Set([
  'AbortError',
  'NotAllowedError',
  'TimeoutError',
  'GatewayRequestError',
]);

const NOISE_MESSAGE =
  /Network request failed|Failed to fetch|Load failed|NetworkError|network error/i;

const AT_PARENS = /^\s*at\s+(?:async\s+)?(.+?)\s+\((.+)\)\s*$/;
const AT_BARE = /^\s*at\s+(?:async\s+)?(.+)\s*$/;
const JSC_FRAME = /^([^@]*?)@(.+)$/;

/** Thay mọi URL (http, https, ws, wss, file, content, capacitor) bằng "[url]". */
export function stripUrls(input: string): string {
  return input.replace(URL_PATTERN, '[url]');
}

/** Chỉ giữ tên tệp cuối của đường dẫn (vd. index.android.bundle, main.jsbundle). */
export function basenameFile(raw: string): string {
  const noQuery = raw.replace(/[?#].*$/s, '').replace(/\\/g, '/').trim();
  if (!noQuery || /[\r\n\u2028\u2029]/u.test(noQuery)) {
    return 'unknown';
  }
  const parts = noQuery.split('/').filter(Boolean);
  const last = parts[parts.length - 1] ?? '';
  if (!last || last.endsWith(':')) {
    return 'unknown';
  }
  return last.slice(0, MAX_FILE);
}

function splitLocation(rawLoc: string): SentryFrame | null {
  const loc = rawLoc.trim().replace(/^address at\s+/i, '');
  if (!loc) {
    return null;
  }
  if (loc === 'native' || loc === '[native code]') {
    return { filename: '[native]' };
  }
  const withCol = /^(.*?):(\d+):(\d+)$/.exec(loc);
  if (withCol) {
    return {
      filename: basenameFile(withCol[1]),
      lineno: Number(withCol[2]),
      colno: Number(withCol[3]),
    };
  }
  const withLine = /^(.*?):(\d+)$/.exec(loc);
  if (withLine && !withLine[1].endsWith('://')) {
    return {
      filename: basenameFile(withLine[1]),
      lineno: Number(withLine[2]),
    };
  }
  return { filename: basenameFile(loc) };
}

function cleanFunctionName(name: string): string | undefined {
  const cleaned = stripUrls(name).trim().slice(0, MAX_FUNC);
  return cleaned || undefined;
}

/**
 * Phân tích stack trace của Hermes/V8 và JSC thành danh sách frame theo chuẩn Sentry
 * (khung cũ nhất đứng đầu, khung mới nhất ở cuối).
 */
export function parseStackFrames(stack: string, message?: string): SentryFrame[] {
  if (!stack) {
    return [];
  }
  // Bỏ phần đầu chứa thông báo lỗi chưa lọc để tránh nhận nhầm email/URL là khung JSC.
  const msgIndex = message ? stack.indexOf(message) : -1;
  const body = msgIndex >= 0 ? stack.slice(msgIndex + message!.length) : stack;
  const lines = body.split(/\r?\n/);
  const parsed: SentryFrame[] = [];

  for (const line of lines) {
    if (!line.trim()) {
      continue;
    }

    const withParens = AT_PARENS.exec(line);
    if (withParens) {
      const loc = splitLocation(withParens[2]);
      if (loc) {
        const fn = cleanFunctionName(withParens[1]);
        parsed.push({ ...(fn ? { function: fn } : {}), ...loc });
      }
      continue;
    }

    const bare = AT_BARE.exec(line);
    if (bare) {
      const loc = splitLocation(bare[1]);
      if (loc && (loc.lineno !== undefined || loc.filename === '[native]')) {
        parsed.push(loc);
      }
      continue;
    }

    const jsc = JSC_FRAME.exec(line.trim());
    if (jsc) {
      const rawLoc = jsc[2].trim();
      if (/:\d+$/.test(rawLoc) || rawLoc === '[native code]') {
        const loc = splitLocation(rawLoc);
        if (loc) {
          const fn = cleanFunctionName(jsc[1]);
          parsed.push({ ...(fn ? { function: fn } : {}), ...loc });
        }
      }
    }
  }

  // JS stack có khung mới nhất ở đầu; Sentry yêu cầu khung cũ nhất đứng đầu.
  return parsed.reverse().slice(-MAX_FRAMES);
}

/** Bỏ qua lỗi nhiễu do mất mạng, hủy thao tác hoặc từ chối quyền. */
export function isNoise(err: unknown): boolean {
  if (err === null || err === undefined) {
    return true;
  }
  if (typeof err === 'string') {
    return NOISE_MESSAGE.test(err);
  }
  if (typeof err !== 'object') {
    return false;
  }
  const e = err as { name?: unknown; message?: unknown };
  const name = typeof e.name === 'string' ? e.name : '';
  const message = typeof e.message === 'string' ? e.message : '';
  return NOISE_NAMES.has(name) || NOISE_MESSAGE.test(message);
}
