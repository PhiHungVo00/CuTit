import { statfs } from 'node:fs/promises';
import { gte, sql } from 'drizzle-orm';
import type { GatewayConfig } from '../../config.js';
import { schema, type DbProvider } from '../../db/client.js';
import { quotaDay, type Clock, type GlobalQuotaStore } from '../../pipeline/QuotaStore.js';
import type { ErrorReporter } from './errorReporter.js';

/**
 * Theo dõi hạn mức (kế hoạch SaaS S1.2): Neon, AI, thư, đĩa. Chạm QUOTA_ALERT_PCT (mặc định 80%) hoặc 100% thì ghi log và
 * báo sang Sentry, Sentry gửi email cho chủ dự án.
 *
 * Phải KHÔNG giữ Neon thức:
 *  - phần đọc DB gộp trong MỘT truy vấn và chỉ chạy cùng lượt dọn hằng giờ vốn đã mở DB (app.ts → hourlyPurge);
 *  - giờ tính toán và lưu lượng của Neon đọc qua API quản lý của họ, không mở kết nối tới DB;
 *  - đĩa đọc bằng statfs.
 */
export interface Reading {
  /** Mã ổn định, vào fingerprint */
  metric: string;
  label: string;
  used: number;
  limit: number;
  /** Kỳ của hạn mức (ngày hoặc tháng): sang kỳ mới thì cảnh báo lại */
  period: string;
}

export type QuotaWatchConfig = Pick<
  GatewayConfig,
  | 'QUOTA_ALERT_PCT' | 'NEON_API_KEY' | 'NEON_PROJECT_ID' | 'NEON_CU_HOURS_LIMIT' | 'NEON_TRANSFER_GB_LIMIT' | 'DB_SIZE_LIMIT_MB' | 'MAIL_DAILY_CAP'
  | 'MAIL_PROVIDER' | 'GLOBAL_MAX_TURNS_PER_DAY' | 'GLOBAL_MAX_LLM_TOKENS_PER_DAY' | 'GLOBAL_MAX_STT_SECONDS_PER_DAY' | 'GLOBAL_MAX_VISION_PER_DAY'
> & { /** thư mục nằm trên các ổ cần theo dõi */ diskPaths: string[] };

interface Log {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

export interface QuotaWatchDeps {
  config: QuotaWatchConfig;
  db: DbProvider;
  reporter: ErrorReporter;
  log: Log;
  now: Clock;
  fetch?: typeof fetch;
  statfs?: (path: string) => Promise<{ blocks: number; bavail: number; bsize: number; type?: number }>;
}

const GB = 1e9;
/** Gửi hỏng thì thử lại ở lượt kiểm giờ sau (hụt vài phút để không lỡ lượt) */
const RETRY_MS = 55 * 60_000;

/** Bộ đếm mỗi ngày trong `ai_global_usage` */
const DAILY_LABEL: Record<string, string> = { turn: 'lượt AI mỗi ngày', llm: 'token AI mỗi ngày', stt: 'giây nghe AI mỗi ngày', vision: 'ảnh AI mỗi ngày', mail: 'thư mỗi ngày' };

export const watchedDisks = (c: Pick<GatewayConfig, 'BLOB_DIR' | 'TTS_AUDIO_DIR'>): string[] => [c.BLOB_DIR, c.TTS_AUDIO_DIR, process.cwd()];

export class QuotaWatch {
  /** Mốc đã báo → lúc được báo lại (vô hạn = Sentry đã nhận) */
  private readonly alerted = new Map<string, number>();

  constructor(private readonly deps: QuotaWatchDeps) {}

  /** Ghi nhận một số đo. Mỗi mốc của mỗi kỳ chỉ báo một lần; khởi động lại có thể gửi lại nhưng Sentry gộp cùng mục, không thêm email. */
  note(r: Reading): void {
    if (!(r.limit > 0) || !Number.isFinite(r.used)) return;
    const pct = (r.used / r.limit) * 100;
    const mark = pct >= 100 ? 100 : pct >= this.deps.config.QUOTA_ALERT_PCT ? this.deps.config.QUOTA_ALERT_PCT : null;
    if (mark === null) return;
    const key = `${r.metric}:${r.period}:${mark}`;
    const t = this.deps.now().getTime();
    if ((this.alerted.get(key) ?? 0) > t) return;
    if (this.alerted.size > 500) this.alerted.clear();
    this.alerted.set(key, Number.POSITIVE_INFINITY);
    const usedPct = Math.floor(pct);
    this.deps.log.warn({ metric: r.metric, usedPct, period: r.period }, 'quota threshold reached');
    void this.deps.reporter.alert(`Hạn mức ${r.label} ${mark === 100 ? 'đã hết' : `đã qua ${mark}%`} (kỳ ${r.period})`, ['quota', r.metric, r.period, String(mark)], {
      metric: r.metric,
      mark,
      used_pct: usedPct,
      period: r.period
    }).then((ok) => {
      if (!ok) this.alerted.set(key, t + RETRY_MS);
    });
  }

  /**
   * Bọc trần dùng chung của AI: một lượt bị từ chối nghĩa là người dùng đã bị chặn, dù tổng đã dùng thường dừng NGAY DƯỚI 100%
   * (lượt vượt trần không được cộng) nên lượt kiểm hằng giờ không thấy mốc 100%.
   */
  watchStore(store: GlobalQuotaStore): GlobalQuotaStore {
    return {
      tryConsume: async (capability, units, limit, day) => {
        const r = await store.tryConsume(capability, units, limit, day);
        if (!r.ok) this.note({ metric: `daily_${capability}`, label: DAILY_LABEL[capability] ?? capability, used: limit, limit, period: day ?? quotaDay(this.deps.now()) });
        return r;
      },
      refund: (...a) => store.refund(...a),
      add: (...a) => store.add(...a),
      get: (...a) => store.get(...a)
    };
  }

  /**
   * Bọc `fetch` của các nhà cung cấp AI để đọc hạn mức THẬT mà Groq trả trong header của mỗi câu trả lời: số yêu cầu mỗi ngày
   * của từng model (console.groq.com/docs/rate-limits). Trần GLOBAL_MAX_* do ta đặt có thể cao hơn mức này.
   * Gemini không trả số còn lại nên không đọc được ở đây. Không gọi thêm yêu cầu nào.
   */
  watchFetch(base: typeof fetch = (...a) => fetch(...a)): typeof fetch {
    return async (input, init) => {
      const res = await base(input, init);
      try {
        const limit = Number(res.headers.get('x-ratelimit-limit-requests') ?? NaN);
        const left = Number(res.headers.get('x-ratelimit-remaining-requests') ?? NaN);
        if (limit > 0 && left >= 0 && new URL(String(input)).hostname === 'api.groq.com') {
          const model = modelOf(init?.body);
          this.note({ metric: `groq_${model}`, label: `Groq mỗi ngày (${model.replace(/[-_/:]+/g, ' ')})`, used: limit - left, limit, period: quotaDay(this.deps.now()) });
        }
      } catch {
        /* đo hạn mức không được làm hỏng câu trả lời AI */
      }
      return res;
    };
  }

  /** Mỗi nguồn hỏng riêng không làm mất số đo của nguồn khác */
  async check(): Promise<Reading[]> {
    const results = await Promise.allSettled([this.database(), this.neon(), this.disks()]);
    const readings: Reading[] = [];
    for (const r of results) {
      if (r.status === 'fulfilled') readings.push(...r.value);
      else this.deps.log.warn({ err: r.reason }, 'quota check failed');
    }
    for (const r of readings) this.note(r);
    this.deps.log.info({ quota: Object.fromEntries(readings.map((r) => [`${r.metric}@${r.period}`, Math.round((r.used / r.limit) * 100)])) }, 'quota checked (%)');
    return readings;
  }

  /** AI + thư (hôm nay và hôm qua, để không lỡ phần dùng sau lượt kiểm cuối ngày) và cỡ DB, trong một truy vấn */
  private async database(): Promise<Reading[]> {
    const c = this.deps.config;
    const now = this.deps.now();
    const since = quotaDay(new Date(now.getTime() - 24 * 3600_000));
    const t = schema.aiGlobalUsage;
    const d = await this.deps.db.get();
    // Cỡ DB là hàng gốc, bộ đếm nối trái: hôm nào không có lượt AI hay thư thì vẫn đo được cỡ DB
    const s = d.select({ size: sql<string>`pg_database_size(current_database())`.as('size') }).from(sql`(select 1) one`).as('s');
    const rows = await d.select({ size: s.size, day: t.usageDay, capability: t.capability, units: t.units }).from(s).leftJoin(t, gte(t.usageDay, since));
    const limits: Record<string, number> = {
      turn: c.GLOBAL_MAX_TURNS_PER_DAY,
      llm: c.GLOBAL_MAX_LLM_TOKENS_PER_DAY,
      stt: c.GLOBAL_MAX_STT_SECONDS_PER_DAY,
      vision: c.GLOBAL_MAX_VISION_PER_DAY,
      mail: c.MAIL_PROVIDER === 'none' ? 0 : c.MAIL_DAILY_CAP
    };
    const out: Reading[] = [];
    for (const r of rows) {
      const limit = limits[r.capability ?? ''] ?? 0;
      if (limit > 0) out.push({ metric: `daily_${r.capability}`, label: DAILY_LABEL[r.capability!], used: Number(r.units), limit, period: String(r.day) });
    }
    if (c.DB_SIZE_LIMIT_MB > 0 && rows.length) {
      out.push({ metric: 'db_size', label: 'dung lượng cơ sở dữ liệu', used: Number(rows[0].size), limit: c.DB_SIZE_LIMIT_MB * 1e6, period: month(now) });
    }
    return out;
  }

  private async neon(): Promise<Reading[]> {
    const c = this.deps.config;
    if (!c.NEON_API_KEY || !c.NEON_PROJECT_ID) return [];
    const res = await (this.deps.fetch ?? fetch)(`https://console.neon.tech/api/v2/projects/${c.NEON_PROJECT_ID}`, {
      headers: { authorization: `Bearer ${c.NEON_API_KEY}`, accept: 'application/json' },
      signal: AbortSignal.timeout(10_000)
    });
    if (!res.ok) throw new Error(`Neon API trả mã ${res.status}`);
    const p = ((await res.json()) as { project?: { compute_time_seconds?: number; data_transfer_bytes?: number; consumption_period_end?: string } }).project;
    if (typeof p?.compute_time_seconds !== 'number') throw new Error('Neon API thiếu compute_time_seconds');
    const period = p.consumption_period_end?.slice(0, 10) ?? month(this.deps.now());
    return [
      { metric: 'neon_compute', label: 'giờ chạy Neon mỗi tháng', used: p.compute_time_seconds, limit: c.NEON_CU_HOURS_LIMIT * 3600, period },
      { metric: 'neon_transfer', label: 'lưu lượng Neon mỗi tháng', used: p.data_transfer_bytes ?? 0, limit: c.NEON_TRANSFER_GB_LIMIT * GB, period }
    ];
  }

  private async disks(): Promise<Reading[]> {
    const read = this.deps.statfs ?? statfs;
    const period = month(this.deps.now());
    let worst: Reading | undefined;
    for (const path of new Set(this.deps.config.diskPaths)) {
      const s = await read(path).catch(() => null); // thư mục chưa được tạo
      if (!s || !(s.blocks > 0)) continue;
      const r = { metric: 'disk', label: 'ổ đĩa máy chủ', used: (s.blocks - s.bavail) * s.bsize, limit: s.blocks * s.bsize, period };
      if (!worst || r.used / r.limit > worst.used / worst.limit) worst = r;
    }
    return worst ? [worst] : [];
  }
}

const month = (d: Date): string => quotaDay(d).slice(0, 7);

/** Tên model trong thân yêu cầu kiểu OpenAI (JSON có `model` ở đầu, hoặc form) */
function modelOf(body: unknown): string {
  const raw = body instanceof FormData ? body.get('model') : typeof body === 'string' ? /"model":"([^"]+)"/.exec(body.slice(0, 200))?.[1] : null;
  return typeof raw === 'string' && /^[\w./:-]{1,60}$/.test(raw) ? raw : 'khac';
}
