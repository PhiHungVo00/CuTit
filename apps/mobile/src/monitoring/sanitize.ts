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
/** Chỉ nhận tên hàm JS hợp lệ (kể cả `global code` của JSC và `?anon_N_` của Hermes). */
const SAFE_FUNC_NAME =
  /^(?:global code|\?anon_\d+_[A-Za-z0-9_$]*|(?:(?:new|get|set|bound)\s+)?[A-Za-z_$#<][A-Za-z0-9_$<>#.]*)$/;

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

function cleanFunctionName(name: string, message?: string): string | undefined {
  const trimmed = name.trim().slice(0, MAX_FUNC);
  if (!trimmed || !SAFE_FUNC_NAME.test(trimmed)) {
    return undefined;
  }
  const msg = message?.trim();
  if (msg && trimmed.toLowerCase() === msg.toLowerCase()) {
    return undefined;
  }
  return trimmed;
}

/**
 * Phân tích stack trace của Hermes/V8 và JSC thành danh sách frame theo chuẩn Sentry
 * (khung cũ nhất đứng đầu, khung mới nhất ở cuối).
 * Chỉ giữ tên hàm JS hợp lệ để không lọt nội dung từ `message`.
 */
export function parseStackFrames(stack: string, message?: string): SentryFrame[] {
  if (!stack) {
    return [];
  }
  // Bỏ phần đầu chứa thông báo lỗi chưa lọc để tránh nhận nhầm email/URL/chữ tự do là khung.
  const normStack = stack.replace(/\r\n/g, '\n');
  const normMessage = message ? message.replace(/\r\n/g, '\n') : '';
  const msgIndex = normMessage ? normStack.indexOf(normMessage) : -1;
  const body = msgIndex >= 0 ? normStack.slice(msgIndex + normMessage.length) : normStack;
  const lines = body.split('\n');
  const parsed: SentryFrame[] = [];

  for (const line of lines) {
    if (!line.trim()) {
      continue;
    }

    const withParens = AT_PARENS.exec(line);
    if (withParens) {
      const fn = cleanFunctionName(withParens[1], normMessage);
      if (!fn) {
        continue;
      }
      const loc = splitLocation(withParens[2]);
      if (loc) {
        parsed.push({ function: fn, ...loc });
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
        const rawFn = jsc[1].trim();
        const fn = rawFn ? cleanFunctionName(rawFn, normMessage) : undefined;
        if (rawFn && !fn) {
          continue;
        }
        const loc = splitLocation(rawLoc);
        if (loc) {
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
