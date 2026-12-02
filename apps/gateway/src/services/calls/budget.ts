import { and, eq, sql } from 'drizzle-orm';
import { CALL_LIMITS } from '@vietlearning/contracts/api';
import { schema, type DbProvider } from '../../db/client.js';

/**
 * Ngân sách TURN (spec 7.3): cộng `relay_seconds` × băng thông ước tính theo THÁNG (UTC); 70% → cảnh báo (log + `warnings`);
 * 100% → ngừng cấp TURN (chỉ còn STUN) để KHÔNG phát sinh hóa đơn. Thêm hạn `turnRelayHoursPerUserPerDay` giờ relay/ngày/người.
 * Chỉ tính người ĐÃ vào cuộc gọi (`joined_at`). Băng thông ước tính (gồm overhead): thoại ≈ 0,0125 MB/s, video ≈ 0,125 MB/s.
 */
export const RELAY_MB_PER_SEC = { voice: 0.0125, video: 0.125 } as const;
const MB_PER_GB = 1000;
const WARN_PCT = 70;
const CACHE_MS = 60_000;

export interface BudgetWarning {
  pct: number;
  month: string;
}

export class TurnBudget {
  readonly warnings: BudgetWarning[] = [];
  private readonly warned = new Set<string>();
  private cached: { at: number; month: string; pct: number } | null = null;

  constructor(
    private readonly db: DbProvider,
    private readonly monthlyGb: number,
    private readonly now: () => Date,
    private readonly log: { warn: (o: object, msg: string) => void }
  ) {}

  /**
   * Lượt tham gia thuộc kỳ [start, …) nếu còn kéo dài tới kỳ đó: chưa rời thì coi như kết thúc tối đa `staleCallHours` sau lúc vào
   * (cuộc gọi mở quá hạn bị đóng). Cuộc gọi qua nửa đêm/ranh giới tháng tính trọn vào kỳ mới (thận trọng về tiền).
   */
  private overlaps(start: Date) {
    const p = schema.callParticipants;
    return sql`${p.joinedAt} is not null and coalesce(${p.leftAt}, ${p.joinedAt} + interval '${sql.raw(String(CALL_LIMITS.staleCallHours))} hours') >= ${start.toISOString()}::timestamptz`;
  }

  private monthStart(): Date {
    const n = this.now();
    return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), 1));
  }

  /** Phần trăm ngân sách tháng đã dùng (có thể > 100). Nhớ kết quả 60 giây: câu truy vấn cộng cả tháng, không chạy ở mọi lần cấp ICE. */
  async usedPct(): Promise<number> {
    const at = this.now().getTime();
    const month = this.monthStart().toISOString();
    if (this.cached && this.cached.month === month && at - this.cached.at >= 0 && at - this.cached.at < CACHE_MS) return this.cached.pct;
    const pct = await this.computePct();
    this.cached = { at, month, pct };
    return pct;
  }

  private async computePct(): Promise<number> {
    const d = await this.db.get();
    const { callParticipants: p, calls: c } = schema;
    const [r] = await d
      .select({
        mb: sql<number>`coalesce(sum(${p.relaySeconds} * (case when ${c.kind} = 'video' then ${sql.raw(String(RELAY_MB_PER_SEC.video))} else ${sql.raw(String(RELAY_MB_PER_SEC.voice))} end)), 0)::float8`
      })
      .from(p)
      .innerJoin(c, eq(c.id, p.callId))
      .where(this.overlaps(this.monthStart()));
    return (Number(r?.mb ?? 0) / (this.monthlyGb * MB_PER_GB)) * 100;
  }

  /** Người này đã dùng quá hạn relay trong ngày (UTC)? */
  async userOverDailyCap(userId: string): Promise<boolean> {
    const d = await this.db.get();
    const n = this.now();
    const dayStart = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
    const { callParticipants: p } = schema;
    const [r] = await d
      .select({ s: sql<number>`coalesce(sum(${p.relaySeconds}), 0)::int` })
      .from(p)
      .where(and(eq(p.userId, userId), this.overlaps(dayStart)));
    return Number(r?.s ?? 0) >= CALL_LIMITS.turnRelayHoursPerUserPerDay * 3600;
  }

  /**
   * Có được cấp TURN cho người này lúc này không? Ghi cảnh báo 70%/100% (mỗi mốc một lần mỗi tháng).
   * Lỗi đọc DB → coi như KHÔNG được cấp (an toàn về tiền).
   */
  async allowRelay(userId: string): Promise<boolean> {
    try {
      const pct = await this.usedPct();
      this.noteThresholds(pct);
      if (pct >= 100) return false;
      return !(await this.userOverDailyCap(userId));
    } catch (err) {
      this.log.warn({ reason: err instanceof Error ? err.name : "error" }, "turn budget check failed");
      return false;
    }
  }

  private noteThresholds(pct: number): void {
    const month = this.monthStart().toISOString().slice(0, 7);
    for (const mark of [100, WARN_PCT]) {
      const key = `${month}:${mark}`;
      if (pct >= mark && !this.warned.has(key)) {
        this.warned.add(key);
        this.warnings.push({ pct: Math.round(pct), month });
        this.log.warn({ pct: Math.round(pct), month }, mark >= 100 ? 'TURN budget exhausted: relay disabled' : 'TURN budget at 70%');
        if (mark === 100) this.warned.add(`${month}:${WARN_PCT}`);
      }
    }
    // 70% bị bỏ qua khi nhảy thẳng qua 100%: vẫn có cảnh báo pct ≥ 100
  }
}
