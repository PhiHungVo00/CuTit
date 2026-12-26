/**
 * Bản sao an toàn của lỗi DB (drizzle 0.44+ bọc lỗi driver trong DrizzleQueryError có
 * `message: "Failed query: ...\nparams: ..."` và các trường `params`, `parameters`, `args`, `detail`, `where`).
 * Không sửa đối tượng lỗi gốc.
 */

import { DrizzleQueryError } from 'drizzle-orm/errors';

const DB_FIELDS = ['code', 'constraint', 'table', 'schema', 'column', 'routine'] as const;
const SAFE_FIELDS = [
  ...DB_FIELDS,
  'statusCode',
  'status',
  'severity',
  'constraint_name',
  'dataType',
  'position'
] as const;

// SQLSTATE của PostgreSQL có 5 ký tự và chứa chữ số (vd. 22P02, HV00N). Loại mã hệ thống như EPIPE.
const SQLSTATE_RE = /^(?=[A-Z0-9]*[0-9])[A-Z0-9]{5}$/;
const PARAMS_TAIL_RE = /(?:\r?\n[ \t]*)?\bparams:(?!:)[\s\S]*$/i;
const PARAMS_IN_STACK_RE = /(?:\r?\n[ \t]*)?\bparams:(?!:)[\s\S]*?(?=\r?\n[ \t]*at[ \t]|$)/gi;
const INVALID_INPUT_RE = /(invalid input syntax for type [\w ]+:\s*)"[^"]*"/gi;

/** Bỏ phần `params:` (giá trị ràng buộc) và giá trị lỗi cú pháp đầu vào khỏi chuỗi thông báo lỗi DB. */
function redactDbMessage(message: string): string {
  return message
    .replace(PARAMS_TAIL_RE, '')
    .replace(INVALID_INPUT_RE, '$1"[redacted]"')
    .trimEnd();
}

function redactTextStack(stack: string, rawMessage: string, safeMessage: string): string {
  // Dùng hàm thay thế để placeholder SQL ($1, $2) không bị hiểu nhầm thành nhóm bắt regex
  const out = rawMessage && stack.includes(rawMessage) ? stack.replace(rawMessage, () => safeMessage) : stack;
  return out
    .replace(PARAMS_IN_STACK_RE, '')
    .replace(INVALID_INPUT_RE, '$1"[redacted]"');
}

function findDbError(err: unknown, seen = new WeakSet<object>()): { sqlState?: string } | undefined {
  if (!err || typeof err !== 'object' || seen.has(err)) return undefined;
  seen.add(err);
  const src = err as Record<string, unknown>;
  if (typeof src.code === 'string' && SQLSTATE_RE.test(src.code)) return { sqlState: src.code };

  const driverError = err instanceof DrizzleQueryError || src.name === 'DrizzleQueryError' ||
    (typeof src.severity === 'string' && src.severity !== '') ||
    (typeof src.routine === 'string' && src.routine !== '');
  // Lỗi HTTP nghiệp vụ vẫn giữ thông báo của nó, kể cả khi nguyên nhân là lỗi DB.
  if (!driverError && typeof src.statusCode === 'number' && typeof src.code === 'string') return undefined;

  let found = driverError ? {} : undefined;
  for (const child of [src.cause, ...(Array.isArray(src.errors) ? src.errors : [])]) {
    const nested = findDbError(child, seen);
    if (nested?.sqlState) return nested;
    found ??= nested;
  }
  return found;
}

function dbStackFrames(stack: string, message: string): string {
  // Bỏ cả thông báo nhiều dòng trước khi tìm khung stack V8.
  const start = message ? stack.indexOf(message) : -1;
  const lines = (start < 0 ? stack : stack.slice(start + message.length)).trimEnd().split(/\r?\n/);
  let firstFrame = lines.length;
  while (firstFrame > 0 && /^    at \S/.test(lines[firstFrame - 1])) firstFrame--;
  return lines.slice(firstFrame).join('\n');
}

function copySafeFields(src: Record<string, unknown>, dst: Record<string, unknown>, isDb: boolean): void {
  for (const key of isDb ? DB_FIELDS : SAFE_FIELDS) {
    const val = src[key];
    if (typeof val === 'string' || typeof val === 'number') dst[key] = val;
  }
  if (isDb && dst.constraint === undefined && typeof src.constraint_name === 'string') {
    dst.constraint = src.constraint_name;
  }
  if (typeof src.query === 'string') {
    const query = redactDbMessage(src.query);
    if (!isDb || /\$[1-9]\d*\b/.test(query)) dst.query = query;
  }
}

/** Tạo bản sao lỗi an toàn (giữ name, SQL placeholder, mã lỗi, tên constraint, khung stack; bỏ dữ liệu nhạy cảm). */
export function redactDbError(err: unknown, seen = new WeakMap<object, unknown>()): unknown {
  if (typeof err === 'string') return redactDbMessage(err);
  if (!err || typeof err !== 'object') return err;
  if (seen.has(err)) return seen.get(err);

  const src = err as Record<string, unknown>;
  const rawName = typeof src.name === 'string' ? src.name : 'Error';
  const rawMessage = typeof src.message === 'string' ? src.message : '';
  const rawStack = typeof src.stack === 'string' ? src.stack : undefined;
  const db = findDbError(err);
  const safeMessage = db
    ? db.sqlState ? `database error (${db.sqlState})` : 'database error'
    : redactDbMessage(rawMessage);
  const safeStack = db
    ? dbStackFrames(rawStack ?? '', rawMessage)
    : rawStack === undefined ? undefined : redactTextStack(rawStack, rawMessage, safeMessage);

  if (err instanceof Error) {
    const isAgg = typeof AggregateError === 'function' && err instanceof AggregateError;
    const base: Error = isAgg ? new AggregateError([], safeMessage) : new Error(safeMessage);
    const copy = base as unknown as Error & Record<string, unknown>;
    seen.set(err, copy);
    copy.name = rawName;
    if (safeStack !== undefined) copy.stack = safeStack;
    copySafeFields(src, copy, db !== undefined);
    if ('cause' in src && src.cause !== undefined) {
      Object.defineProperty(copy, 'cause', { value: redactDbError(src.cause, seen), configurable: true, writable: true, enumerable: false });
    }
    if (Array.isArray(src.errors)) {
      Object.defineProperty(copy, 'errors', {
        value: src.errors.map((item) => redactDbError(item, seen)),
        configurable: true,
        writable: true,
        enumerable: true
      });
    }
    return copy;
  }

  const copy: Record<string, unknown> = {};
  seen.set(err, copy);
  if (typeof src.name === 'string') copy.name = rawName;
  if (db || typeof src.message === 'string') copy.message = safeMessage;
  if (safeStack !== undefined) copy.stack = safeStack;
  copySafeFields(src, copy, db !== undefined);
  if ('cause' in src && src.cause !== undefined) copy.cause = redactDbError(src.cause, seen);
  if (Array.isArray(src.errors)) copy.errors = src.errors.map((item) => redactDbError(item, seen));
  return copy;
}

/** Chuyển lỗi đã lọc sang đối tượng phẳng để pino ghi JSON (bao gồm `cause` và `errors`). */
function toLogObject(err: unknown, seen = new WeakSet<object>()): unknown {
  if (!err || typeof err !== 'object') return err;
  if (seen.has(err)) return '[Circular]';
  seen.add(err);

  const src = err as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (err instanceof Error) {
    out.type = err.name;
    out.message = err.message;
    if (err.stack !== undefined) out.stack = err.stack;
  } else {
    if (typeof src.name === 'string') out.name = src.name;
    if (typeof src.message === 'string') out.message = src.message;
    if (typeof src.stack === 'string') out.stack = src.stack;
  }
  for (const key of SAFE_FIELDS) {
    if (src[key] !== undefined) out[key] = src[key];
  }
  if (src.query !== undefined) out.query = src.query;
  if (src.cause !== undefined) out.cause = toLogObject(src.cause, seen);
  if (Array.isArray(src.errors)) out.errors = src.errors.map((item) => toLogObject(item, seen));
  return out;
}

/** Serializer `err` cho pino (trả bản sao an toàn, không sửa lỗi gốc). */
export function serializeDbError(err: unknown): unknown {
  if (typeof err === 'string') return redactDbMessage(err);
  if (!err || typeof err !== 'object') return err;
  return toLogObject(redactDbError(err));
}

/** Lấy chuỗi thông báo an toàn từ lỗi (dùng cho console.error, SSE, log { err: message }). */
export function redactDbErrorText(err: unknown): string {
  const safe = redactDbError(err);
  if (safe instanceof Error) return safe.message;
  if (typeof safe === 'string') return safe;
  if (safe && typeof safe === 'object' && typeof (safe as { message?: unknown }).message === 'string') {
    return (safe as { message: string }).message;
  }
  return redactDbMessage(String(safe));
}

/** Lấy mã lỗi DB (SQLSTATE) đệ quy qua `cause` (drizzle 0.44+ bọc lỗi trong DrizzleQueryError). */
export function dbErrorCode(err: unknown, seen = new WeakSet<object>()): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  if (seen.has(err)) return undefined;
  seen.add(err);
  const e = err as { code?: unknown; cause?: unknown };
  if (typeof e.code === 'string' && e.code) return e.code;
  return e.cause ? dbErrorCode(e.cause, seen) : undefined;
}
