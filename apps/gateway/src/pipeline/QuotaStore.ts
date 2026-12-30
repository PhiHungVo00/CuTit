/**
 * Kho đếm hạn mức AI theo NGÀY GIỜ VIỆT NAM (UTC+7; đổi ngày lúc 00:00 giờ Việt Nam = 17:00 UTC).
 * - DbQuotaStore (mặc định, GĐ3): lưu bảng `ai_usage` => không reset khi khởi động lại / nhiều instance dùng chung DB.
 * - InMemoryQuotaStore: test và principal ẩn danh `anon:<ip>` (không có dòng users để tham chiếu).
 * - GlobalQuotaStore: trần dùng chung CẢ APP (bảng `ai_global_usage`), chống đốt hết hạn mức miễn phí của nhà cung cấp.
 */
export type Capability = 'stt' | 'tts' | 'llm' | 'vision' | 'turn' | 'live' | 'live_session';

export const CAPABILITIES: readonly Capability[] = ['stt', 'tts', 'llm', 'vision', 'turn', 'live', 'live_session'];

export interface QuotaStore {
  /**
   * Cộng `units` NẾU used + units ≤ limit (nguyên tử); trả kết quả và tổng sau thao tác.
   * `day` (khóa ngày `quotaDay`) do nơi gọi chốt một lần cho cả request; vắng = ngày hiện tại.
   */
  tryConsume(principalId: string, capability: Capability, units: number, limit: number, day?: string): Promise<{ ok: boolean; used: number }>;
  /** Cộng không điều kiện (bù chênh lệch token thật sau khi gọi AI). */
  add(principalId: string, capability: Capability, units: number): Promise<void>;
  /**
   * Hoàn trả `units` (AI lỗi => không trừ lượt) vào ĐÚNG ngày đã trừ (`day`, vắng = hôm nay). Không xuống dưới 0.
   * Request vắt qua 00:00 giờ VN: lượt của ngày cũ được hoàn vào ngày cũ, không tặng thêm lượt cho ngày mới.
   */
  refund(principalId: string, capability: Capability, units: number, day?: string): Promise<void>;
  get(principalId: string, capability: Capability, day?: string): Promise<number>;
  /** Đã dùng hôm nay theo mọi năng lực (một truy vấn) — để tính `remaining` */
  getAll(principalId: string): Promise<Record<Capability, number>>;
}

/** Trần dùng chung toàn app (không theo người dùng) */
export interface GlobalQuotaStore {
  tryConsume(capability: Capability, units: number, limit: number, day?: string): Promise<{ ok: boolean; used: number }>;
  refund(capability: Capability, units: number, day?: string): Promise<void>;
  /** Cộng không điều kiện (token thật vượt ước lượng): trần chung phải khớp mức nhà cung cấp tính */
  add(capability: Capability, units: number): Promise<void>;
  get(capability: Capability, day?: string): Promise<number>;
}

export type Clock = () => Date;

const VN_OFFSET_MS = 7 * 3600 * 1000;

/**
 * 'YYYY-MM-DD' theo giờ Việt Nam (UTC+7, không có giờ mùa hè). Đây là KHÓA NGÀY của mọi bộ đếm.
 * Chuyển đổi: trước đây khóa là ngày UTC. Khóa cũ và mới trùng nhau trong 00:00–17:00 UTC (đếm tiếp bình thường);
 * từ 17:00 UTC khóa mới nhảy sang ngày kế => người đã dùng trong khung 17:00–24:00 UTC của ngày triển khai được đếm lại
 * từ 0 MỘT lần (tối đa một ngày hạn mức; không mất lượt, không cộng nhầm).
 */
export const quotaDay = (now = new Date()): string => new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);

/** 00:00 giờ Việt Nam kế tiếp (lúc hạn mức mới bắt đầu), dạng ISO UTC */
export function quotaResetAt(now = new Date()): string {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate() + 1) - VN_OFFSET_MS).toISOString();
}

/** Giữ thêm ngày liền trước để hoàn lượt vắt qua nửa đêm. */
class DailyCounters<Key> {
  private readonly days = new Map<string, Map<Key, number>>();

  constructor(private readonly clock: Clock) {}

  get(day?: string): Map<Key, number> {
    const now = this.clock();
    const today = quotaDay(now);
    const yesterday = quotaDay(new Date(now.getTime() - 86_400_000));
    for (const stored of this.days.keys()) {
      if (stored < yesterday) this.days.delete(stored);
    }
    const key = day ?? today;
    let counters = this.days.get(key);
    if (!counters) {
      counters = new Map();
      if (key >= yesterday && key <= today) this.days.set(key, counters);
    }
    return counters;
  }
}

export class InMemoryQuotaStore implements QuotaStore {
  private readonly counters: DailyCounters<string>;

  constructor(clock: Clock = () => new Date()) {
    this.counters = new DailyCounters(clock);
  }

  async tryConsume(id: string, cap: Capability, units: number, limit: number, day?: string): Promise<{ ok: boolean; used: number }> {
    const counters = this.counters.get(day);
    const k = `${id}:${cap}`;
    const used = counters.get(k) ?? 0;
    if (used + units > limit) return { ok: false, used };
    counters.set(k, used + units);
    return { ok: true, used: used + units };
  }

  async add(id: string, cap: Capability, units: number): Promise<void> {
    const counters = this.counters.get();
    const k = `${id}:${cap}`;
    counters.set(k, (counters.get(k) ?? 0) + units);
  }

  async refund(id: string, cap: Capability, units: number, day?: string): Promise<void> {
    const counters = this.counters.get(day);
    const k = `${id}:${cap}`;
    if (counters.has(k)) counters.set(k, Math.max(0, (counters.get(k) ?? 0) - units));
  }

  async get(id: string, cap: Capability, day?: string): Promise<number> {
    return this.counters.get(day).get(`${id}:${cap}`) ?? 0;
  }

  async getAll(id: string): Promise<Record<Capability, number>> {
    const out = {} as Record<Capability, number>;
    for (const c of CAPABILITIES) out[c] = await this.get(id, c);
    return out;
  }
}

export class InMemoryGlobalQuotaStore implements GlobalQuotaStore {
  private readonly counters: DailyCounters<Capability>;

  constructor(clock: Clock = () => new Date()) {
    this.counters = new DailyCounters(clock);
  }

  async tryConsume(cap: Capability, units: number, limit: number, day?: string): Promise<{ ok: boolean; used: number }> {
    const counters = this.counters.get(day);
    const used = counters.get(cap) ?? 0;
    if (used + units > limit) return { ok: false, used };
    counters.set(cap, used + units);
    return { ok: true, used: used + units };
  }

  async refund(cap: Capability, units: number, day?: string): Promise<void> {
    const counters = this.counters.get(day);
    if (counters.has(cap)) counters.set(cap, Math.max(0, (counters.get(cap) ?? 0) - units));
  }

  async add(cap: Capability, units: number): Promise<void> {
    const counters = this.counters.get();
    counters.set(cap, (counters.get(cap) ?? 0) + units);
  }

  async get(cap: Capability, day?: string): Promise<number> {
    return this.counters.get(day).get(cap) ?? 0;
  }
}
