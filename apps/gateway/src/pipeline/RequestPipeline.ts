import type { FastifyReply, FastifyRequest } from 'fastify';
import type { GatewayConfig } from '../config.js';
import { quotaDay, quotaResetAt, type Capability, type Clock, type GlobalQuotaStore, type QuotaStore } from './QuotaStore.js';
import type { Remaining } from '@vietlearning/contracts';
import type { AdminRuntimeLimitKey } from '@vietlearning/contracts/api';
import { and, eq, isNull } from 'drizzle-orm';
import { ipRateLimitKey } from '../lib/clientIp.js';
import { schema, type DbProvider } from '../db/client.js';
import { AuditLog } from '../services/audit/audit.js';
import { accessSession, cachedLiveFamily } from '../services/auth/accessSession.js';
import type { RuntimeSettings } from '../services/admin/runtimeSettings.js';

/** Nhớ “user còn tồn tại” trong thời gian ngắn để không truy vấn DB ở mọi request */
const USER_CACHE_MS = 60_000;

/**
 * GoF Chain of Responsibility Pattern (15)
 * Chuỗi kiểm tra tuần tự cho mỗi request: Xác thực -> Hạn mức (Quota).
 * Mỗi mắt xích có thể dừng chuỗi bằng cách gửi phản hồi lỗi.
 */

export interface Principal {
  /** sub của JWT, hoặc "anon:<ip>" khi dev cho phép khách ẩn danh */
  id: string;
  anonymous: boolean;
  /** họ refresh token của access token (claim `fam`) */
  family?: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal;
  }
}

export class GatewayError extends Error {
  constructor(public statusCode: number, public code: string, message?: string, public details?: Record<string, unknown>) {
    super(message ?? code);
  }
}

/** Route dữ liệu người học cần tài khoản thật (không chấp nhận principal ẩn danh `anon:<ip>`) */
export function requireUserId(request: FastifyRequest): string {
  const p = request.principal;
  if (!p || p.anonymous) throw new GatewayError(401, 'unauthorized', 'Cần tài khoản (POST /v1/auth/guest)');
  return p.id;
}

/**
 * Lỗi này có nghĩa là đã gọi tới nhà cung cấp AI chưa? Hết chuỗi: theo `providerCalls`; lỗi AI khác (mã `llm_*`, vd. nội dung
 * bị chặn, JSON sai): coi là đã gọi; lỗi khác (kiểm tra đầu vào…): chưa gọi.
 */
function providerWasCalled(cause: unknown): boolean {
  if (!cause || typeof cause !== 'object') return false;
  const calls = (cause as { providerCalls?: unknown }).providerCalls;
  if (typeof calls === 'number') return calls > 0;
  return typeof (cause as { code?: unknown }).code === 'string' && (cause as { code: string }).code.startsWith('llm_');
}

/**
 * Lỗi do chính yêu cầu của người dùng mà nhà cung cấp đã xử lý (và tính phí): KHÔNG hoàn lượt.
 * `llm_blocked` = bộ lọc an toàn từ chối nội dung; `llm_rejected` = mọi nguồn trả 4xx cho dữ liệu gửi lên (ảnh/âm thanh hỏng).
 */
const NO_REFUND = new Set(['llm_blocked', 'llm_rejected']);

/** API còn mở cho tài khoản đang chờ xóa hoặc bị khóa: khôi phục, "Xóa ngay", tải dữ liệu của mình */
const CLOSED_ALLOWED = new Set(['POST /v1/me/restore', 'DELETE /v1/me', 'GET /v1/me/export']);

const GLOBAL_LIMIT_KEYS: Partial<Record<Capability, AdminRuntimeLimitKey>> = {
  turn: 'GLOBAL_MAX_TURNS_PER_DAY',
  llm: 'GLOBAL_MAX_LLM_TOKENS_PER_DAY',
  stt: 'GLOBAL_MAX_STT_SECONDS_PER_DAY',
  vision: 'GLOBAL_MAX_VISION_PER_DAY',
  live: 'GLOBAL_MAX_LIVE_SECONDS_PER_DAY',
  live_session: 'GLOBAL_MAX_LIVE_SECONDS_PER_DAY'
};

const USER_LIMIT_KEYS: Partial<Record<Capability, AdminRuntimeLimitKey>> = {
  turn: 'MAX_CHAT_TURNS_PER_DAY',
  llm: 'MAX_LLM_TOKENS_PER_DAY',
  stt: 'MAX_STT_SECONDS_PER_DAY',
  tts: 'MAX_TTS_CHARS_PER_DAY',
  vision: 'MAX_VISION_PER_DAY',
  live: 'LIVE_MAX_SECONDS_PER_DAY',
  live_session: 'LIVE_MAX_SESSIONS_PER_DAY'
};

export class RequestPipeline {
  private readonly limits: Record<Capability, number>;
  /** Trần chung bằng 0 chặn Live. Các năng lực cũ vẫn dùng 0 cho hạn mức không giới hạn. */
  private readonly globalLimits: Partial<Record<Capability, number>>;

  private knownUsers = new Map<string, number>();

  constructor(private config: GatewayConfig, private quota: QuotaStore, private db: DbProvider, private audit?: AuditLog, private globalQuota?: GlobalQuotaStore, private clock: Clock = () => new Date(), private settings?: RuntimeSettings) {
    this.limits = {
      tts: config.MAX_TTS_CHARS_PER_DAY,
      stt: config.MAX_STT_SECONDS_PER_DAY,
      llm: config.MAX_LLM_TOKENS_PER_DAY,
      vision: config.MAX_VISION_PER_DAY,
      turn: config.MAX_CHAT_TURNS_PER_DAY,
      live: config.LIVE_MAX_SECONDS_PER_DAY,
      live_session: config.LIVE_MAX_SESSIONS_PER_DAY
    };
    this.globalLimits = {
      turn: config.GLOBAL_MAX_TURNS_PER_DAY,
      llm: config.GLOBAL_MAX_LLM_TOKENS_PER_DAY,
      stt: config.GLOBAL_MAX_STT_SECONDS_PER_DAY,
      vision: config.GLOBAL_MAX_VISION_PER_DAY,
      live: config.GLOBAL_MAX_LIVE_SECONDS_PER_DAY,
      live_session: Math.ceil(config.GLOBAL_MAX_LIVE_SECONDS_PER_DAY / 30)
    };
  }

  /** Mắt xích 1: xác thực. Gắn vào hook onRequest cho mọi route trừ healthz. */
  authenticate = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const hasBearer = request.headers.authorization?.startsWith('Bearer ') ?? false;

    if (hasBearer && this.config.JWT_SECRET) {
      let session: NonNullable<ReturnType<typeof accessSession>>;
      try {
        const payload = await request.jwtVerify<{ sub?: unknown; typ?: unknown; fam?: unknown }>();
        const parsed = accessSession(payload);
        if (!parsed) throw new Error('not an access token');
        session = parsed;
      } catch (err) {
        // Token có gửi nhưng sai/hết hạn: luôn từ chối, kể cả ở dev.
        // Token SAI (không phải chỉ hết hạn — chuyện thường, client tự làm mới) lặp nhiều lần từ một IP => audit (gộp)
        if ((err as { code?: string }).code !== 'FST_JWT_AUTHORIZATION_TOKEN_EXPIRED') {
          this.audit?.noteAuthFailure(AuditLog.context(request), 'invalid_token');
        }
        reply.status(401).send({ error: 'invalid_token' });
        return;
      }
      const { userId: sub, family } = session;
      // Tài khoản đã xóa (DELETE /v1/me) => access token còn hạn cũng không dùng được nữa
      const state = await this.userState(sub);
      if (state === 'gone') {
        reply.status(401).send({ error: 'account_deleted' });
        return;
      }
      // Đang chờ xóa (30 ngày) hoặc bị chủ app khóa: đóng mọi API, trừ các quyền với dữ liệu của chính mình
      if (state !== 'active' && !CLOSED_ALLOWED.has(`${request.method} ${request.url.split('?')[0]}`)) {
        reply.status(403).send({ error: state === 'locked' ? 'account_locked' : 'account_pending_deletion' });
        return;
      }
      if (state === 'active' && !(await cachedLiveFamily(await this.db.get(), session, this.clock()))) {
        reply.status(401).send({ error: 'invalid_token' });
        return;
      }
      request.principal = { id: sub, anonymous: false, family };
      return;
    }

    if (this.config.AUTH_REQUIRED) {
      reply.status(401).send({ error: 'unauthorized', message: 'Thiếu Bearer token' });
      return;
    }

    request.principal = { id: `anon:${ipRateLimitKey(request)}`, anonymous: true };
  };

  /** Giờ của pipeline (đồng hồ tiêm được) — route dùng chung để test mốc thời gian không chờ thật */
  now(): Date {
    return this.clock();
  }

  /** active = dùng bình thường; locked = chủ app khóa; pending = chờ xóa còn hạn (khôi phục được); gone = không còn / quá hạn xóa. Chỉ nhớ `active`. */
  private async userState(id: string): Promise<'active' | 'locked' | 'pending' | 'gone'> {
    const until = this.knownUsers.get(id);
    if (until && until > Date.now()) return 'active';
    const db = await this.db.get();
    const [row] = await db
      .select({ id: schema.users.id, deleteAt: schema.users.deleteAt, lockedAt: schema.users.lockedAt })
      .from(schema.users)
      .where(and(eq(schema.users.id, id), isNull(schema.users.deletedAt)));
    if (!row) return 'gone';
    if (row.deleteAt && row.deleteAt.getTime() <= this.clock().getTime()) return 'gone';
    if (row.lockedAt) return 'locked';
    if (row.deleteAt) return 'pending';
    if (this.knownUsers.size > 50_000) this.knownUsers.clear();
    this.knownUsers.set(id, Date.now() + USER_CACHE_MS);
    return 'active';
  }

  /** Gọi sau khi xóa hoặc khóa tài khoản để token cũ bị từ chối ngay (một instance; nhiều instance: trễ ≤ 60 s) */
  forgetUser(id: string): void {
    this.knownUsers.delete(id);
    this.guestUsers.delete(id);
  }

  /** Dự án 3: nhớ "là khách?" ngắn hạn (nâng cấp gọi forgetUser => hạn mức tài khoản áp dụng ngay) */
  private guestUsers = new Map<string, { guest: boolean; until: number }>();

  private async isGuest(id: string): Promise<boolean> {
    const hit = this.guestUsers.get(id);
    if (hit && hit.until > Date.now()) return hit.guest;
    const db = await this.db.get();
    const [row] = await db.select({ isGuest: schema.users.isGuest }).from(schema.users).where(eq(schema.users.id, id));
    const guest = row?.isGuest ?? false;
    if (this.guestUsers.size > 50_000) this.guestUsers.clear();
    this.guestUsers.set(id, { guest, until: Date.now() + USER_CACHE_MS });
    return guest;
  }

  /**
   * Hạn mức của người gửi request: khách = GUEST_QUOTA_FACTOR × hạn mức tài khoản (spec dự án 3 mục 6, khuyến khích đăng
   * nhập; mỗi khách mới là một hạn mức mới). Principal ẩn danh `anon:<ip>` (chỉ dev/test) giữ hạn mức đầy đủ như cũ.
   */
  async limitFor(request: FastifyRequest, capability: Capability): Promise<number> {
    const effective = (await this.settings?.read())?.effective;
    const key = USER_LIMIT_KEYS[capability];
    const base = (key && effective?.[key]) ?? this.limits[capability];
    const factor = effective?.GUEST_QUOTA_FACTOR ?? this.config.GUEST_QUOTA_FACTOR;
    const p = request.principal;
    if (!p || p.anonymous || factor >= 1) return base;
    return (await this.isGuest(p.id)) ? Math.floor(base * factor) : base;
  }

  /**
   * Mắt xích 2: trừ hạn mức theo năng lực (nguyên tử, lưu DB). Gọi trong handler trước khi gọi Provider trả phí.
   * Hết hạn mức người dùng => 429 { error: 'quota_exceeded', capability, resetAt }.
   * Hết TRẦN DÙNG CHUNG cả app => cùng mã, thêm scope: 'global' (phần đã trừ của người dùng được hoàn lại).
   * Trả tổng đã dùng hôm nay của người dùng.
   * `providerCall: false` = trả lời mẫu/giả lập không gọi nhà cung cấp ⇒ chỉ trừ hạn mức người dùng, KHÔNG trừ trần chung
   * (trần chung bảo vệ hạn mức của nhà cung cấp; trừ cho trả lời mẫu làm một người đốt hết trần của cả app).
   */
  private async globalCapFor(capability: Capability): Promise<{ limit: number; capped: boolean } | null> {
    const key = GLOBAL_LIMIT_KEYS[capability];
    if (!this.globalQuota || !key) return null;
    const settings = await this.settings?.read();
    const configured = settings?.effective[key];
    const limit = configured === undefined
      ? this.globalLimits[capability] ?? 0
      : capability === 'live_session' ? Math.ceil(configured / 30) : configured;
    // Env 0 keeps its legacy unlimited meaning for older capabilities. An explicit 0 blocks provider calls.
    const capped = limit > 0 || capability === 'live' || settings?.overrides[key] !== undefined;
    return { limit, capped };
  }

  async consume(request: FastifyRequest, capability: Capability, units: number, opts: { providerCall?: boolean } = {}): Promise<number> {
    return (await this.chargeWithCap(request, capability, units, quotaDay(this.clock()), opts.providerCall ?? true)).used;
  }

  /** Trừ người dùng rồi trần chung, cùng một khóa ngày `day`; trần chung từ chối HOẶC lỗi => hoàn phần của người dùng */
  private async chargeWithCap(
    request: FastifyRequest,
    capability: Capability,
    units: number,
    day: string,
    providerCall = true
  ): Promise<{ used: number; globalCapped: boolean }> {
    const id = this.principalId(request);
    const r = await this.quota.tryConsume(id, capability, units, await this.limitFor(request, capability), day);
    if (!r.ok) {
      throw new GatewayError(429, 'quota_exceeded', `Đã hết hạn mức ${capability} hôm nay`, { capability, resetAt: quotaResetAt(this.clock()) });
    }
    const globalCap = providerCall ? await this.globalCapFor(capability) : null;
    if (globalCap?.capped && this.globalQuota) {
      let g: { ok: boolean };
      try {
        g = await this.globalQuota.tryConsume(capability, units, globalCap.limit, day);
      } catch (err) {
        await this.refundWithGlobal(id, capability, units, false, day);
        throw err;
      }
      if (!g.ok) {
        await this.refundWithGlobal(id, capability, units, false, day);
        throw new GatewayError(429, 'quota_exceeded', 'Cu Tít hôm nay đã học rất nhiều, mai quay lại nhé', { capability, resetAt: quotaResetAt(this.clock()), scope: 'global' });
      }
      return { used: r.used, globalCapped: true };
    }
    return { used: r.used, globalCapped: false };
  }

  /**
   * Hoàn trả hạn mức đã trừ vào đúng ngày `day` đã trừ (vắng = hôm nay). Không ném lỗi. Trần DÙNG CHUNG chỉ hoàn khi
   * `includeGlobal`: trần này bảo vệ hạn mức của nhà cung cấp nên lần gọi đã chạm nhà cung cấp (kể cả khi lỗi/JSON sai)
   * vẫn được tính; chỉ hoàn khi chưa gọi nhà cung cấp nào.
   */
  async refund(request: FastifyRequest, capability: Capability, units: number, includeGlobal = true, day?: string): Promise<void> {
    await this.refundFor(this.principalId(request), capability, units, includeGlobal, day);
  }

  private async refundWithGlobal(userId: string, capability: Capability, units: number, refundGlobal: boolean, day?: string): Promise<void> {
    if (units <= 0) return;
    const refunds = [Promise.resolve().then(() => this.quota.refund(userId, capability, units, day))];
    if (refundGlobal && this.globalQuota) {
      refunds.push(Promise.resolve().then(() => this.globalQuota!.refund(capability, units, day)));
    }
    await Promise.allSettled(refunds);
  }

  async refundFor(userId: string, capability: Capability, units: number, includeGlobal: boolean, day?: string): Promise<void> {
    if (units <= 0) return;
    const globalCap = includeGlobal && this.globalQuota ? await this.globalCapFor(capability).catch(() => null) : null;
    await this.refundWithGlobal(userId, capability, units, Boolean(globalCap?.capped), day);
  }

  /**
   * Trừ nhiều khoản cùng lúc (cùng một khóa ngày); khoản sau thất bại thì hoàn các khoản trước. Trả `hold.refund(cause)`
   * (chạy một lần): AI lỗi / hết chuỗi dự phòng => hoàn => KHÔNG trừ lượt của người dùng.
   * Ngoại lệ `llm_blocked`: nội dung NGƯỜI DÙNG gửi bị bộ lọc an toàn từ chối — lỗi do người gửi, nhà cung cấp đã tính phí
   * và lặp lại được tùy ý => KHÔNG hoàn (nếu hoàn, một người đốt được hết trần chung của cả app mà không tốn lượt nào).
   */
  async reserve(request: FastifyRequest, charges: [Capability, number][], day = quotaDay(this.clock())): Promise<{ refund: (cause?: unknown) => Promise<void> }> {
    const id = this.principalId(request);
    const done: [Capability, number, boolean][] = [];
    try {
      for (const [cap, units] of charges) {
        const { globalCapped } = await this.chargeWithCap(request, cap, units, day);
        done.push([cap, units, globalCapped]);
      }
    } catch (err) {
      await Promise.all(done.map(([c, u, gc]) => this.refundWithGlobal(id, c, u, gc, day)));
      throw err;
    }
    let refunded = false;
    return {
      refund: async (cause?: unknown) => {
        if (refunded) return;
        refunded = true;
        if (NO_REFUND.has(String((cause as { code?: unknown } | undefined)?.code))) return;
        const includeGlobal = !providerWasCalled(cause);
        await Promise.all(done.map(([c, u, gc]) => this.refundWithGlobal(id, c, u, includeGlobal && gc, day)));
      }
    };
  }

  /** reserve + chạy `fn`; `fn` ném lỗi => hoàn lại rồi ném tiếp */
  async run<T>(request: FastifyRequest, charges: [Capability, number][], fn: () => Promise<T>): Promise<T> {
    const hold = await this.reserve(request, charges);
    try {
      return await fn();
    } catch (err) {
      await hold.refund(err);
      throw err;
    }
  }

  /**
   * Hạn mức còn lại hôm nay (đính vào kết quả mọi route AI để giao diện hiện "Còn N lượt"). Không ném lỗi: đọc DB hỏng
   * SAU khi AI đã trả lời (đã tốn phí) thì bỏ `remaining` (trường tùy chọn), không biến kết quả thành 500.
   */
  async remaining(request: FastifyRequest): Promise<Remaining | undefined> {
    try {
      const used = await this.quota.getAll(this.principalId(request));
      const caps: Capability[] = ['turn', 'llm', 'stt', 'vision'];
      const limits = Object.fromEntries(await Promise.all(caps.map(async (c) => [c, await this.limitFor(request, c)] as const))) as Record<Capability, number>;
      const left = (cap: Capability) => Math.max(0, limits[cap] - used[cap]);
      return { turns: left('turn'), llmTokens: left('llm'), sttSeconds: left('stt'), visionImages: left('vision') };
    } catch {
      return undefined;
    }
  }

  /**
   * Cộng phần chênh lệch sau khi biết chi phí thật (không chặn, không ném lỗi hạn mức). Cộng cả vào trần chung: trần token
   * chung phải theo token THẬT nhà cung cấp tính (prompt gia sư ≈ 3 000 token/lượt, ước lượng chỉ vài trăm).
   */
  async addUsage(request: FastifyRequest, capability: Capability, units: number): Promise<void> {
    if (units <= 0) return;
    await this.quota.add(this.principalId(request), capability, units);
    const globalCap = this.globalQuota ? await this.globalCapFor(capability).catch(() => null) : null;
    if (globalCap?.capped && this.globalQuota) await this.globalQuota.add(capability, units).catch(() => undefined);
  }

  limit(capability: Capability): number {
    return this.limits[capability];
  }

  async used(request: FastifyRequest, capability: Capability, day?: string): Promise<number> {
    return this.quota.get(this.principalId(request), capability, day);
  }

  private principalId(request: FastifyRequest): string {
    const principal = request.principal;
    if (!principal) throw new GatewayError(401, 'unauthorized');
    return principal.id;
  }
}
