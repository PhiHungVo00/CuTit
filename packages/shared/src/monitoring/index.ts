/**
 * Lọc báo lỗi trước khi gửi sang Sentry, dùng chung cho Gateway, web và APK.
 *
 * Nguyên tắc: KHÔNG xóa bớt từ sự kiện của SDK mà DỰNG LẠI sự kiện mới, chỉ chép các trường trong danh sách cho phép.
 * SDK bản sau có thu thêm gì thì cũng không tự lọt ra ngoài. Không bao giờ có: người dùng, IP, header, thân yêu cầu,
 * vết thao tác (breadcrumbs), biến cục bộ, dòng mã nguồn, tên máy. Chữ tự do (thông báo lỗi) đi qua `scrubText`.
 *
 * Mô-đun này chỉ được nạp qua subpath `@vietlearning/shared/monitoring` (không re-export ở index.ts) để không vào gói đầu.
 */

const MAX_TEXT = 300;
const MAX_FRAMES = 50;

/** Tên trong ngoặc kép chỉ được giữ khi đứng sau các từ này (thông báo của Postgres), còn lại coi như dữ liệu */
const DB_NAME = /\b(column|relation|constraint|table|index|function|schema) "([a-z_][a-z0-9_]{0,62})"/g;
/** `reading 'abc'` / `setting 'abc'` của V8: tên thuộc tính trong mã, cần để tìm lỗi */
const JS_PROP = /\((reading|setting) '([A-Za-z_$][\w$]{0,40})'\)/g;

/** Thông báo của Capacitor khi app thiếu plugin: tên plugin nằm trong mã */
const CAP_PLUGIN = /^"[A-Za-z]{1,40}" plugin is not implemented/;

/** Tệp của bản dựng (`ChatRoute-abc1234.js`): cần để tìm lỗi */
const ASSET = /^[\w.-]{1,60}\.(?:m?js|css|html|json|svg|webp|png|mp3|wasm)$/;

function isId(seg: string): boolean {
  if (/[@%]/.test(seg) || seg.length > 60 || /^\d{4,}$/.test(seg) || /^[0-9a-f-]{16,}$/i.test(seg)) return true;
  if (ASSET.test(seg)) return false;
  // Mã ngẫu nhiên: dài và có chữ số, hoặc rất dài
  return seg.length >= 32 || (seg.length >= 20 && /\d/.test(seg)) || (seg.length >= 10 && IP.test(seg));
}

const IP = /^(?:\d{1,3}\.){3}\d{1,3}$/;
/** Máy chủ trong URL: bỏ tài khoản, che IP */
function scrubHost(host: string): string {
  const h = host.replace(/^.*@/, '');
  if (h.startsWith('[')) return '[ip]';
  const [name, port] = h.split(':');
  return IP.test(name) ? `[ip]${port ? `:${port}` : ''}` : h;
}

/** Đường dẫn: bỏ query, fragment và các đoạn giống mã định danh hoặc token */
export function scrubPath(path: string): string {
  return path
    .replace(/[?#].*$/s, '')
    .split('/')
    .map((seg) => (isId(seg) ? ':id' : seg))
    .join('/');
}

/** Che phần có thể là dữ liệu người dùng trong thông báo lỗi. Thà mất chi tiết còn hơn lộ. */
export function scrubText(input: unknown): string {
  // Cắt sớm để biểu thức chính quy không chạy trên chuỗi rất dài
  let s = String(input ?? '').slice(0, 4000);
  // Drizzle bản mới ghi cả tham số câu lệnh vào thông báo; JSON của Zod chứa giá trị nhận được
  s = s.replace(/\bparams:[\s\S]*$/i, 'params: […]');
  if (/^\s*[[{]/.test(s)) return '[dữ liệu có cấu trúc]';

  const kept: string[] = [];
  const keep = (text: string) => `\u0000${kept.push(text) - 1}\u0000`;
  s = s.replace(/\u0000/g, '');
  s = s.replace(DB_NAME, (m) => keep(m)).replace(JS_PROP, (m) => keep(m)).replace(CAP_PLUGIN, (m) => keep(m));
  // Kỳ hạn mức (2026-12-23), không phải số điện thoại; ngày sinh thì vẫn bị che
  s = s.replace(/\b202[6-9]-\d\d-\d\d\b/g, (m) => keep(m));
  // Địa chỉ web: giữ máy chủ và đường dẫn đã lọc
  s = s.replace(/\b(https?|wss?|capacitor):\/\/([^\s/?#"'<>)]+)([^\s"'<>)]*)/gi, (_m, proto: string, host: string, path: string) =>
    keep(`${proto}://${scrubHost(host)}${scrubPath(path)}`)
  );
  s = s
    .replace(/\b(?:postgres(?:ql)?|redis|mysql):\/\/\S+/gi, '[url]')
    .replace(/"[^"]*("|$)/g, '"[…]"')
    .replace(/“[^”]*(”|$)/g, '“[…]”')
    .replace(/«[^»]*(»|$)/g, '«[…]»')
    .replace(/`[^`]*(`|$)/g, '`[…]`')
    .replace(/(^|[\s(:=,])'[^']*('|$)/g, "$1'[…]'")
    .replace(/[^\s@,;:<>()]+@[^\s@,;:<>()]+\.[^\s@,;:<>()]+/g, '[email]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [mã]')
    .replace(/\b[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}\b/g, '[mã]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[ip]')
    .replace(/(?<![\w:])(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{0,4}(?![\w:])/gi, '[ip]')
    .replace(/\b(?=[\w-]*\d)[\w-]{20,}\b/g, '[mã]')
    .replace(/\+?\d(?:[ .-]?\d){6,}/g, '[số]')
    .replace(/\u0000(\d+)\u0000/g, (_m, i: string) => kept[Number(i)] ?? '');
  return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s;
}

/** Tên tệp trong stack: bỏ query và phần thư mục riêng của máy (`/home/ten-nguoi-dung/...`) */
function scrubFile(file: string): string {
  const clean = file.replace(/[?#].*$/s, '').replace(/\\/g, '/');
  // Tên tệp trong stack phải nằm trên một dòng; không giữ nội dung lạ sau xuống dòng.
  if (/[\r\n\u2028\u2029]/u.test(clean)) return '[file]';
  const parts = clean.split('/');
  const inner = parts.findIndex((part, i) => i < parts.length - 1 && (part === 'apps' || part === 'packages' || part === 'node_modules'));
  if (inner >= 0) return parts.slice(inner).join('/');
  return /^(https?|capacitor):\/\//.test(clean) || clean.startsWith('node:') ? clean : parts.slice(-2).join('/');
}

interface Frame {
  filename?: string;
  function?: string;
  module?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
}

interface ExceptionValue {
  type?: string;
  value?: string;
  stacktrace?: { frames?: Frame[] };
}

/** Phần của sự kiện Sentry mà bộ lọc đọc (kiểu tối thiểu, không phụ thuộc SDK) */
export interface RawEvent {
  event_id?: string;
  timestamp?: number;
  platform?: string;
  level?: string;
  release?: string;
  dist?: string;
  environment?: string;
  message?: string;
  transaction?: string;
  fingerprint?: string[];
  tags?: Record<string, unknown>;
  exception?: { values?: ExceptionValue[] };
}

/** Nhãn được phép gửi. Giá trị đều do mã của ta đặt, vẫn đi qua `scrubText` (trừ `metric`). */
export const SAFE_TAGS = [
  'source', 'channel', 'app_version', 'os', 'browser', 'where', 'code', 'cause', 'status', 'method', 'metric', 'mark', 'used_pct', 'period'
] as const;

/** Mã hạn mức do ta đặt (`groq_whisper-large-v3-turbo`): bộ lọc sẽ tưởng là mã bí mật */
const OWN_ID = /^[a-z]+_[\w./:-]{1,80}$/;

function safeFrame(f: Frame): Frame {
  return {
    ...(f.filename !== undefined && { filename: scrubFile(f.filename) }),
    ...(f.function !== undefined && { function: f.function.slice(0, 120) }),
    ...(f.lineno !== undefined && { lineno: f.lineno }),
    ...(f.colno !== undefined && { colno: f.colno }),
    ...(f.in_app !== undefined && { in_app: f.in_app })
  };
}

export function safeEvent(e: RawEvent): RawEvent {
  const tags: Record<string, string> = {};
  for (const k of SAFE_TAGS) if (e.tags?.[k] !== undefined && e.tags[k] !== null) tags[k] = (OWN_ID.test(String(e.tags[k])) && k === 'metric' ? String(e.tags[k]) : scrubText(e.tags[k])).slice(0, 100);
  const values = e.exception?.values?.slice(-5).map((v) => ({
    type: scrubText(v.type ?? 'Error').slice(0, 80),
    value: scrubText(v.value),
    ...(v.stacktrace?.frames && { stacktrace: { frames: v.stacktrace.frames.slice(-MAX_FRAMES).map(safeFrame) } })
  }));
  return {
    ...(e.event_id && { event_id: e.event_id }),
    ...(e.timestamp && { timestamp: e.timestamp }),
    ...(e.platform && { platform: e.platform }),
    ...(e.level && { level: e.level }),
    ...(e.release && { release: e.release }),
    ...(e.dist && { dist: e.dist }),
    ...(e.environment && { environment: e.environment }),
    ...(e.message && { message: scrubText(e.message) }),
    ...(e.transaction && { transaction: scrubPath(e.transaction).slice(0, 120) }),
    ...(e.fingerprint && { fingerprint: e.fingerprint.map((f) => (f === '{{ default }}' || OWN_ID.test(f) ? f : scrubText(f).slice(0, 100))) }),
    tags,
    ...(values?.length && { exception: { values } })
  };
}

export interface ThrottleState {
  seen: [string, number][];
  windowStart: number;
  sent: number;
}

/**
 * Chặn gửi dồn: cùng một lỗi chỉ gửi một lần mỗi `perKeyMs`, cả tiến trình tối đa `perDay` sự kiện mỗi 24 giờ
 * (gói miễn phí của Sentry có 5.000 lỗi mỗi tháng).
 */
export class EventThrottle {
  private readonly seen = new Map<string, number>();
  private windowStart = Number.NEGATIVE_INFINITY;
  private sent = 0;

  constructor(
    private readonly perKeyMs: number,
    private readonly perDay: number,
    private readonly now: () => number = Date.now
  ) {}

  /** `capped: false`: không tính vào trần ngày (cảnh báo hạn mức không bị lỗi thường chiếm chỗ) */
  allow(key: string, { capped = true } = {}): boolean {
    const t = this.now();
    if (t - this.windowStart >= 24 * 3600_000) {
      this.windowStart = t;
      this.sent = 0;
    }
    const last = this.seen.get(key);
    if ((last !== undefined && t - last < this.perKeyMs) || (capped && this.sent >= this.perDay)) return false;
    if (this.seen.size >= 500) this.seen.clear();
    this.seen.set(key, t);
    if (capped) this.sent++;
    return true;
  }

  /** Gửi không tới nơi: cho gửi lại */
  forget(key: string): void {
    this.seen.delete(key);
  }

  /** Lưu qua các lần khởi động lại, để tiến trình sập liên tục không gửi lại từ đầu */
  snapshot(): ThrottleState {
    return { seen: [...this.seen], windowStart: this.windowStart, sent: this.sent };
  }

  restore(s: ThrottleState): void {
    const t = this.now();
    // Bỏ mốc ở tương lai (đồng hồ máy từng chạy sai), nếu không lỗi đó bị chặn mãi
    for (const [k, at] of s.seen) if (at <= t && t - at < this.perKeyMs) this.seen.set(k, at);
    if (s.windowStart <= t && t - s.windowStart < 24 * 3600_000) {
      this.windowStart = s.windowStart;
      this.sent = s.sent;
    }
  }
}

/** Nguyên nhân bên dưới (`fetch failed` chỉ nói rõ lý do ở `cause`): mã lỗi và thông báo đã lọc */
export function errorCause(err: unknown): string | undefined {
  const c = (err as { cause?: { code?: unknown; message?: unknown } } | null | undefined)?.cause;
  if (!c || typeof c !== 'object') return undefined;
  const text = [c.code, c.message].filter((x) => typeof x === 'string' && x).join(' ');
  return text ? scrubText(text).slice(0, 100) : undefined;
}

/** Khóa gộp: loại lỗi + thông báo đã lọc + nguyên nhân + khung trên cùng của stack */
export function errorKey(err: unknown): string {
  if (!(err instanceof Error)) return scrubText(err);
  // Dòng đầu của stack là thông báo CHƯA lọc: cắt bỏ trước khi tìm khung (thông báo có thể nhiều dòng hoặc chứa "@")
  const stack = err.stack ?? '';
  const at = err.message ? stack.indexOf(err.message) : -1;
  const frames = (at < 0 ? stack : stack.slice(at + err.message.length)).split('\n');
  const top = frames.find((l) => /^\s*at \S|^[^\s@]*@\S+:\d+:\d+$/.test(l))?.trim() ?? '';
  return `${err.name}|${scrubText(err.message)}|${errorCause(err) ?? ''}|${top}`;
}
