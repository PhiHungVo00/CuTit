import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import {
  AnnouncementTargetPathSchema,
  BROADCAST_LIMITS,
  type BroadcastDeleteResult,
  type BroadcastDraftCreate,
  type BroadcastDraftUpdate,
  type BroadcastItem,
  type BroadcastLocaleFilter,
  type BroadcastPreviewResponse,
  type BroadcastStats
} from '@vietlearning/contracts/api/broadcasts';
import { schema, type Db, type DbProvider } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { buildAnnouncementPayload, type PushLocale } from './payload.js';
import type { PushLog, PushProvider } from './PushProvider.js';
import { disableTokens } from './tokens.js';

const { pushBroadcasts: broadcasts, pushBroadcastDeliveries: deliveries, pushTokens, users } = schema;
type BroadcastRow = typeof broadcasts.$inferSelect;

const MAX_DELIVERY_ATTEMPTS = 3;
// Phải lớn hơn thời gian xấu nhất của một lô FCM (~250 giây với 500 token, concurrency 20, timeout 10s).
const LEASE_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

/** Khóa ghi chung khi xác nhận gửi/hẹn giờ chiến dịch (chống 2 request đồng thời lách hạn mức 24 giờ). */
async function lockBroadcastConfirm(tx: Db): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(434, 2)`);
}

export interface BroadcastPolicyDeps {
  minAppBuild: number;
  providerReady: boolean;
  pushEnabled: () => Promise<boolean>;
  broadcastEnabled: () => Promise<boolean>;
  maxPerDay: () => Promise<number>;
}

export interface BroadcastDispatchDeps {
  db: DbProvider;
  provider: PushProvider | null;
  minAppBuild: number;
  pushEnabled: () => Promise<boolean>;
  broadcastEnabled: () => Promise<boolean>;
  log: PushLog;
  now?: () => Date;
  batchSize?: number;
}

function toItem(row: BroadcastRow): BroadcastItem {
  return {
    id: row.id,
    status: row.status,
    titleVi: row.titleVi,
    bodyVi: row.bodyVi,
    titleEn: row.titleEn,
    bodyEn: row.bodyEn,
    targetPath: AnnouncementTargetPathSchema.parse(row.targetPath),
    localeFilter: row.localeFilter,
    scheduledAt: row.scheduledAt ? row.scheduledAt.toISOString() : null,
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    hiddenAt: row.hiddenAt ? row.hiddenAt.toISOString() : null,
    previewedAt: row.previewedAt ? row.previewedAt.toISOString() : null,
    targetCount: row.targetCount,
    sentCount: row.sentCount,
    failedCount: row.failedCount,
    invalidTokenCount: row.invalidTokenCount,
    skippedCount: row.skippedCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

function eligibleTokenWhere(minAppBuild: number, localeFilter: BroadcastLocaleFilter): SQL {
  return and(
    eq(pushTokens.announcementsOptIn, true),
    isNotNull(pushTokens.announcementsConsentId),
    isNull(pushTokens.disabledAt),
    gte(pushTokens.appBuild, minAppBuild),
    eq(users.isGuest, false),
    isNull(users.deletedAt),
    isNull(users.deleteAt),
    isNull(users.lockedAt),
    localeFilter === 'all' ? undefined : eq(pushTokens.locale, localeFilter)
  )!;
}

/** Đếm số thiết bị đủ điều kiện nhận thông báo hàng loạt (chỉ số gộp vi/en). */
export async function countAnnouncementAudience(
  db: Db,
  minAppBuild: number,
  localeFilter: BroadcastLocaleFilter = 'all'
): Promise<{ total: number; vi: number; en: number }> {
  const [row] = await db
    .select({
      total: count(),
      vi: sql<number>`count(*) filter (where ${pushTokens.locale} = 'vi')::int`,
      en: sql<number>`count(*) filter (where ${pushTokens.locale} = 'en')::int`
    })
    .from(pushTokens)
    .innerJoin(users, eq(users.id, pushTokens.userId))
    .where(eligibleTokenWhere(minAppBuild, localeFilter));
  return { total: row?.total ?? 0, vi: row?.vi ?? 0, en: row?.en ?? 0 };
}

/** Điều kiện chiến dịch được tính vào hạn mức 24 giờ và khoảng cách tối thiểu giữa hai lần gửi. */
function quotaBroadcastWhere(): SQL {
  return or(
    inArray(broadcasts.status, ['scheduled', 'sending', 'sent']),
    and(
      inArray(broadcasts.status, ['cancelled', 'failed']),
      or(isNotNull(broadcasts.startedAt), sql`${broadcasts.sentCount} > 0`)
    )
  )!;
}

/** Tham số thời gian cho `sql` thô: postgres-js không nhận `Date` không gắn với cột (PGlite thì nhận). */
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

async function countSentLast24h(db: Db, now: Date): Promise<number> {
  const since = new Date(now.getTime() - DAY_MS);
  const [row] = await db
    .select({ n: count() })
    .from(broadcasts)
    .where(
      and(
        quotaBroadcastWhere(),
        gte(sql`coalesce(${broadcasts.sentAt}, ${broadcasts.startedAt}, ${broadcasts.scheduledAt}, ${broadcasts.confirmedAt})`, ts(since))
      )
    );
  return row?.n ?? 0;
}

async function hasBroadcastWithinInterval(db: Db, candidateAt: Date, intervalMs: number): Promise<boolean> {
  const from = new Date(candidateAt.getTime() - intervalMs);
  const to = new Date(candidateAt.getTime() + intervalMs);
  const effAt = sql`coalesce(${broadcasts.sentAt}, ${broadcasts.startedAt}, ${broadcasts.scheduledAt}, ${broadcasts.confirmedAt})`;
  const [row] = await db
    .select({ id: broadcasts.id })
    .from(broadcasts)
    .where(and(quotaBroadcastWhere(), gte(effAt, ts(from)), lte(effAt, ts(to))))
    .limit(1);
  return Boolean(row);
}

export async function getBroadcastStats(db: Db, policy: BroadcastPolicyDeps, now: Date): Promise<BroadcastStats> {
  const [optedInDevices, sentLast24h, pushEnabled, broadcastEnabled, maxPerDay, lastRow] = await Promise.all([
    countAnnouncementAudience(db, policy.minAppBuild, 'all'),
    countSentLast24h(db, now),
    policy.pushEnabled(),
    policy.broadcastEnabled(),
    policy.maxPerDay(),
    db
      .select({ sentAt: broadcasts.sentAt })
      .from(broadcasts)
      .where(and(eq(broadcasts.status, 'sent'), isNotNull(broadcasts.sentAt)))
      .orderBy(desc(broadcasts.sentAt))
      .limit(1)
  ]);
  return {
    providerReady: policy.providerReady,
    pushEnabled,
    broadcastEnabled,
    minAppBuild: policy.minAppBuild,
    optedInDevices,
    sentLast24h,
    maxPerDay,
    lastSentAt: lastRow[0]?.sentAt ? lastRow[0].sentAt.toISOString() : null
  };
}

export async function listBroadcasts(db: Db, policy: BroadcastPolicyDeps, now: Date): Promise<{ items: BroadcastItem[]; stats: BroadcastStats }> {
  const [rows, stats] = await Promise.all([
    db.select().from(broadcasts).orderBy(desc(broadcasts.createdAt)).limit(50),
    getBroadcastStats(db, policy, now)
  ]);
  return { items: rows.map(toItem), stats };
}

export async function createBroadcastDraft(db: Db, actorId: string, input: BroadcastDraftCreate, now: Date): Promise<BroadcastItem> {
  const [row] = await db
    .insert(broadcasts)
    .values({
      status: 'draft',
      titleVi: input.titleVi,
      bodyVi: input.bodyVi,
      titleEn: input.titleEn,
      bodyEn: input.bodyEn,
      targetPath: input.targetPath,
      localeFilter: input.localeFilter,
      createdBy: actorId,
      createdAt: now,
      updatedAt: now
    })
    .returning();
  return toItem(row!);
}

export async function updateBroadcastDraft(db: Db, id: string, input: BroadcastDraftUpdate, now: Date): Promise<BroadcastItem> {
  const [existing] = await db.select().from(broadcasts).where(eq(broadcasts.id, id)).for('update');
  if (!existing) throw new GatewayError(404, 'broadcast_not_found');
  if (existing.status !== 'draft') throw new GatewayError(409, 'broadcast_invalid_state');
  const [row] = await db
    .update(broadcasts)
    .set({
      ...(input.titleVi !== undefined ? { titleVi: input.titleVi } : {}),
      ...(input.bodyVi !== undefined ? { bodyVi: input.bodyVi } : {}),
      ...(input.titleEn !== undefined ? { titleEn: input.titleEn } : {}),
      ...(input.bodyEn !== undefined ? { bodyEn: input.bodyEn } : {}),
      ...(input.targetPath !== undefined ? { targetPath: input.targetPath } : {}),
      ...(input.localeFilter !== undefined ? { localeFilter: input.localeFilter } : {}),
      // Sửa nội dung ⇒ buộc xem trước lại trước khi xác nhận gửi
      previewedAt: null,
      updatedAt: now
    })
    .where(eq(broadcasts.id, id))
    .returning();
  return toItem(row!);
}

export async function previewBroadcast(db: Db, id: string, minAppBuild: number, now: Date): Promise<BroadcastPreviewResponse> {
  const [existing] = await db.select().from(broadcasts).where(eq(broadcasts.id, id)).for('update');
  if (!existing) throw new GatewayError(404, 'broadcast_not_found');
  let row = existing;
  if (existing.status === 'draft') {
    const [updated] = await db
      .update(broadcasts)
      .set({ previewedAt: now, updatedAt: now })
      .where(eq(broadcasts.id, id))
      .returning();
    row = updated!;
  }
  const audience = await countAnnouncementAudience(db, minAppBuild, row.localeFilter);
  const path = AnnouncementTargetPathSchema.parse(row.targetPath);
  return {
    broadcast: toItem(row),
    audienceEstimate: audience.total,
    byLocale: { vi: audience.vi, en: audience.en },
    preview: {
      vi: { title: row.titleVi, body: row.bodyVi, path },
      en: { title: row.titleEn, body: row.bodyEn, path }
    }
  };
}

/** Đặt lịch hoặc gửi ngay trong cùng giao dịch kiểm TOTP (route gọi sau khi xác nhận chủ app + TOTP). */
export async function confirmBroadcastTx(
  tx: Db,
  id: string,
  actorId: string,
  input: { mode: 'now' | 'schedule'; scheduledAt?: string; expectedCount: number },
  policy: BroadcastPolicyDeps,
  now: Date
): Promise<BroadcastItem> {
  await lockBroadcastConfirm(tx);
  const [existing] = await tx.select().from(broadcasts).where(eq(broadcasts.id, id)).for('update');
  if (!existing) throw new GatewayError(404, 'broadcast_not_found');
  if (existing.status !== 'draft') throw new GatewayError(409, 'broadcast_invalid_state');
  if (!existing.previewedAt) throw new GatewayError(409, 'broadcast_preview_required');
  if (!policy.providerReady || !(await policy.pushEnabled()) || !(await policy.broadcastEnabled())) {
    throw new GatewayError(503, 'provider_unavailable', 'Thông báo đẩy hàng loạt chưa sẵn sàng hoặc đang tắt');
  }
  const maxPerDay = await policy.maxPerDay();
  const sentLast24h = await countSentLast24h(tx, now);
  if (sentLast24h >= maxPerDay) {
    throw new GatewayError(429, 'rate_limited', 'Đã đạt giới hạn số lần gửi trong 24 giờ');
  }
  let scheduledAt = now;
  if (input.mode === 'schedule') {
    const parsed = new Date(input.scheduledAt ?? '');
    const delta = parsed.getTime() - now.getTime();
    if (Number.isNaN(parsed.getTime()) || delta < BROADCAST_LIMITS.minScheduleAheadMs || delta > BROADCAST_LIMITS.maxScheduleAheadMs) {
      throw new GatewayError(400, 'invalid_schedule', 'Thời gian hẹn gửi phải cách hiện tại từ 2 phút đến 30 ngày');
    }
    scheduledAt = parsed;
  }
  if (await hasBroadcastWithinInterval(tx, scheduledAt, BROADCAST_LIMITS.minIntervalMs)) {
    throw new GatewayError(429, 'rate_limited', 'Cần chờ ít nhất 4 giờ giữa hai lần gửi thông báo hàng loạt');
  }
  const audience = await countAnnouncementAudience(tx, policy.minAppBuild, existing.localeFilter);
  if (audience.total !== input.expectedCount) {
    throw new GatewayError(409, 'audience_changed', 'Số thiết bị nhận đã thay đổi, hãy xem trước lại', {
      audienceEstimate: audience.total
    });
  }
  const [updated] = await tx
    .update(broadcasts)
    .set({
      status: 'scheduled',
      scheduledAt,
      confirmedAt: now,
      confirmedBy: actorId,
      targetCount: audience.total,
      updatedAt: now
    })
    .where(eq(broadcasts.id, id))
    .returning();
  return toItem(updated!);
}

export async function cancelBroadcast(db: Db, id: string, now: Date): Promise<BroadcastItem> {
  const [existing] = await db.select().from(broadcasts).where(eq(broadcasts.id, id)).for('update');
  if (!existing) throw new GatewayError(404, 'broadcast_not_found');
  if (existing.status !== 'draft' && existing.status !== 'scheduled' && existing.status !== 'sending') {
    throw new GatewayError(409, 'broadcast_invalid_state');
  }
  const [updated] = await db
    .update(broadcasts)
    .set({ status: 'cancelled', cancelledAt: now, leaseToken: null, leaseUntil: null, updatedAt: now })
    .where(eq(broadcasts.id, id))
    .returning();
  return toItem(updated!);
}

/** Xóa cứng chiến dịch đang ở trạng thái nháp và chưa từng xác nhận gửi. */
export async function deleteBroadcastDraft(
  db: Db,
  id: string
): Promise<{ result: BroadcastDeleteResult; meta: { localeFilter: BroadcastLocaleFilter; targetPath: string } }> {
  const [existing] = await db.select().from(broadcasts).where(eq(broadcasts.id, id)).for('update');
  if (!existing) throw new GatewayError(404, 'broadcast_not_found');
  if (
    existing.status !== 'draft' ||
    existing.confirmedAt !== null ||
    existing.startedAt !== null ||
    existing.sentAt !== null
  ) {
    throw new GatewayError(409, 'broadcast_invalid_state');
  }
  await db.delete(broadcasts).where(eq(broadcasts.id, id));
  return {
    result: { id, deleted: true },
    meta: { localeFilter: existing.localeFilter, targetPath: existing.targetPath }
  };
}

export async function setBroadcastHidden(db: Db, id: string, hidden: boolean, now: Date): Promise<BroadcastItem> {
  const [existing] = await db.select().from(broadcasts).where(eq(broadcasts.id, id)).for('update');
  if (!existing) throw new GatewayError(404, 'broadcast_not_found');
  if (existing.status !== 'sent') throw new GatewayError(409, 'broadcast_invalid_state');
  const hiddenAt = hidden ? (existing.hiddenAt ?? now) : null;
  const [updated] = await db
    .update(broadcasts)
    .set({ hiddenAt, updatedAt: now })
    .where(eq(broadcasts.id, id))
    .returning();
  return toItem(updated!);
}

async function syncBroadcastCounters(
  db: Db,
  broadcastId: string,
  leaseToken: string,
  now: Date
): Promise<{ sent: number; failed: number; invalid: number; skipped: number; queued: number; sending: number } | null> {
  const [agg] = await db
    .select({
      total: count(),
      queued: sql<number>`count(*) filter (where ${deliveries.status} = 'queued')::int`,
      sending: sql<number>`count(*) filter (where ${deliveries.status} = 'sending')::int`,
      sent: sql<number>`count(*) filter (where ${deliveries.status} = 'sent')::int`,
      failed: sql<number>`count(*) filter (where ${deliveries.status} = 'failed')::int`,
      invalid: sql<number>`count(*) filter (where ${deliveries.status} = 'invalid')::int`,
      skipped: sql<number>`count(*) filter (where ${deliveries.status} = 'skipped')::int`
    })
    .from(deliveries)
    .where(eq(deliveries.broadcastId, broadcastId));
  const counts = {
    total: agg?.total ?? 0,
    queued: agg?.queued ?? 0,
    sending: agg?.sending ?? 0,
    sent: agg?.sent ?? 0,
    failed: agg?.failed ?? 0,
    invalid: agg?.invalid ?? 0,
    skipped: agg?.skipped ?? 0
  };
  const [updated] = await db
    .update(broadcasts)
    .set({
      targetCount: counts.total,
      sentCount: counts.sent,
      failedCount: counts.failed,
      invalidTokenCount: counts.invalid,
      skippedCount: counts.skipped,
      updatedAt: now
    })
    .where(and(eq(broadcasts.id, broadcastId), eq(broadcasts.status, 'sending'), eq(broadcasts.leaseToken, leaseToken)))
    .returning({ id: broadcasts.id });
  return updated ? counts : null;
}

/**
 * Chạy một chiến dịch theo cách idempotent và chịu lỗi khởi động lại / nhiều instance Gateway:
 * - Gói nhận quyền `scheduled -> sending` + chụp sổ `push_broadcast_deliveries` + `snapshot_done = true` trong MỘT giao dịch.
 * - Dùng `lease_token` / `lease_until` làm fencing token cho cả chiến dịch lẫn từng lô `deliveries`.
 * - Chiếm lô bằng `UPDATE ... FOR UPDATE SKIP LOCKED` trước khi gọi provider, gia hạn lease theo lô.
 * - Mọi lần ghi kết quả kiểm lại `lease_token` còn khớp để worker cũ trả về muộn không ghi đè.
 */
export async function dispatchBroadcast(
  broadcastId: string,
  deps: BroadcastDispatchDeps,
  opts: { recoverSending?: boolean } = {}
): Promise<void> {
  const nowFn = deps.now ?? (() => new Date());
  const batchSize = Math.max(1, Math.min(BROADCAST_LIMITS.batchSize, deps.batchSize ?? BROADCAST_LIMITS.batchSize));
  const db = await deps.db.get();
  const startNow = nowFn();

  if (!deps.provider || !(await deps.pushEnabled()) || !(await deps.broadcastEnabled())) return;

  const leaseToken = randomUUID();
  const leaseUntil = new Date(startNow.getTime() + LEASE_MS);

  // 1 + 2. Giành quyền xử lý và chụp danh sách người nhận nguyên tử trong cùng 1 transaction
  const claimed = await db.transaction(async (tx) => {
    const claimWhere = opts.recoverSending
      ? and(eq(broadcasts.id, broadcastId), or(eq(broadcasts.status, 'scheduled'), eq(broadcasts.status, 'sending')))
      : and(
          eq(broadcasts.id, broadcastId),
          or(
            and(eq(broadcasts.status, 'scheduled'), lte(broadcasts.scheduledAt, startNow)),
            and(
              eq(broadcasts.status, 'sending'),
              or(isNull(broadcasts.leaseUntil), lte(broadcasts.leaseUntil, startNow))
            )
          )
        );
    const [row] = await tx
      .update(broadcasts)
      .set({
        status: 'sending',
        startedAt: sql`coalesce(${broadcasts.startedAt}, ${ts(startNow)})`,
        leaseToken,
        leaseUntil,
        updatedAt: startNow
      })
      .where(claimWhere)
      .returning();
    if (!row) return null;

    if (!row.snapshotDone) {
      await tx.execute(sql`
        INSERT INTO ${deliveries} (broadcast_id, token_id, status, attempts, updated_at)
        SELECT ${broadcastId}::uuid, ${pushTokens.id}, 'queued', 0, ${ts(startNow)}
        FROM ${pushTokens}
        INNER JOIN ${users} ON ${users.id} = ${pushTokens.userId}
        WHERE ${eligibleTokenWhere(deps.minAppBuild, row.localeFilter)}
        ON CONFLICT (broadcast_id, token_id) DO NOTHING
      `);
      await tx
        .update(broadcasts)
        .set({ snapshotDone: true, updatedAt: startNow })
        .where(and(eq(broadcasts.id, broadcastId), eq(broadcasts.leaseToken, leaseToken)));
    }
    return row;
  });
  if (!claimed) return;

  if (!(await syncBroadcastCounters(db, broadcastId, leaseToken, startNow))) return;

  const targetPath = AnnouncementTargetPathSchema.parse(claimed.targetPath);
  const titleByLocale: Record<PushLocale, string> = { vi: claimed.titleVi, en: claimed.titleEn };
  const bodyByLocale: Record<PushLocale, string> = { vi: claimed.bodyVi, en: claimed.bodyEn };

  // 3. Chiếm & gửi theo từng lô ≤ 500 token
  while (true) {
    const loopNow = nowFn();
    const pushOn = await deps.pushEnabled();
    const broadcastOn = await deps.broadcastEnabled();
    if (!pushOn || !broadcastOn) {
      await db
        .update(broadcasts)
        .set({ status: 'cancelled', cancelledAt: loopNow, leaseToken: null, leaseUntil: null, updatedAt: loopNow })
        .where(and(eq(broadcasts.id, broadcastId), eq(broadcasts.status, 'sending'), eq(broadcasts.leaseToken, leaseToken)));
      return;
    }

    const staleClaimBefore = new Date(loopNow.getTime() - LEASE_MS);
    const batchLeaseUntil = new Date(loopNow.getTime() + LEASE_MS);

    const claimedBatch = await db.transaction(async (tx) => {
      // Gia hạn lease và kiểm lại chiến dịch vẫn do mình giữ quyền
      const [owned] = await tx
        .update(broadcasts)
        .set({ leaseUntil: batchLeaseUntil, updatedAt: loopNow })
        .where(and(eq(broadcasts.id, broadcastId), eq(broadcasts.status, 'sending'), eq(broadcasts.leaseToken, leaseToken)))
        .returning({ id: broadcasts.id });
      if (!owned) return null;

      // Chiếm nguyên tử lô chưa gửi hoặc lô bị treo quá LEASE_MS (không tranh chấp giữa các worker)
      const picked = await tx.execute(sql`
        WITH picked AS (
          SELECT d.token_id
          FROM push_broadcast_deliveries d
          WHERE d.broadcast_id = ${broadcastId}::uuid
            AND (
              d.status = 'queued'
              OR (d.status = 'sending' AND (d.claimed_at IS NULL OR d.claimed_at <= ${ts(staleClaimBefore)}))
            )
          LIMIT ${batchSize}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE push_broadcast_deliveries d
        SET status = 'sending',
            lease_token = ${leaseToken}::uuid,
            claimed_at = ${ts(loopNow)},
            updated_at = ${ts(loopNow)}
        FROM picked
        WHERE d.broadcast_id = ${broadcastId}::uuid AND d.token_id = picked.token_id
        RETURNING d.token_id
      `);
      const pickedRows = Array.isArray(picked) ? picked : (picked as { rows: Array<{ token_id: string }> }).rows;
      const ids = (pickedRows as Array<{ token_id: string }>).map((r) => r.token_id);
      if (!ids.length) return [];

      return tx
        .select({
          tokenId: deliveries.tokenId,
          attempts: deliveries.attempts,
          token: pushTokens.token,
          locale: pushTokens.locale,
          appBuild: pushTokens.appBuild,
          announcementsOptIn: pushTokens.announcementsOptIn,
          announcementsConsentId: pushTokens.announcementsConsentId,
          disabledAt: pushTokens.disabledAt,
          isGuest: users.isGuest,
          deletedAt: users.deletedAt,
          deleteAt: users.deleteAt,
          lockedAt: users.lockedAt
        })
        .from(deliveries)
        .innerJoin(pushTokens, eq(pushTokens.id, deliveries.tokenId))
        .innerJoin(users, eq(users.id, pushTokens.userId))
        .where(
          and(
            eq(deliveries.broadcastId, broadcastId),
            eq(deliveries.leaseToken, leaseToken),
            inArray(deliveries.tokenId, ids)
          )
        );
    });

    if (claimedBatch === null) return;
    if (!claimedBatch.length) break;

    const skippedIds: string[] = [];
    const sendable: Array<{ tokenId: string; token: string; locale: PushLocale; consentId: string; attempts: number }> = [];
    for (const row of claimedBatch) {
      const localeOk = claimed.localeFilter === 'all' || row.locale === claimed.localeFilter;
      const stillEligible =
        localeOk &&
        row.announcementsOptIn &&
        row.announcementsConsentId &&
        !row.disabledAt &&
        row.appBuild >= deps.minAppBuild &&
        !row.isGuest &&
        !row.deletedAt &&
        !row.deleteAt &&
        !row.lockedAt;
      if (!stillEligible) skippedIds.push(row.tokenId);
      else {
        sendable.push({
          tokenId: row.tokenId,
          token: row.token,
          locale: row.locale,
          consentId: row.announcementsConsentId!,
          attempts: row.attempts
        });
      }
    }

    if (skippedIds.length) {
      await db
        .update(deliveries)
        .set({ status: 'skipped', leaseToken: null, claimedAt: null, updatedAt: loopNow })
        .where(and(eq(deliveries.broadcastId, broadcastId), eq(deliveries.leaseToken, leaseToken), inArray(deliveries.tokenId, skippedIds)));
    }

    let sawRetry = false;
    for (const locale of ['vi', 'en'] as PushLocale[]) {
      const group = sendable.filter((r) => r.locale === locale);
      if (!group.length) continue;

      // Gia hạn lease trước mỗi nhóm ngôn ngữ để không hết hạn giữa chừng
      const groupNow = nowFn();
      const [stillOwned] = await db
        .update(broadcasts)
        .set({ leaseUntil: new Date(groupNow.getTime() + LEASE_MS), updatedAt: groupNow })
        .where(and(eq(broadcasts.id, broadcastId), eq(broadcasts.status, 'sending'), eq(broadcasts.leaseToken, leaseToken)))
        .returning({ id: broadcasts.id });
      if (!stillOwned) return;

      const msg = buildAnnouncementPayload({
        broadcastId,
        title: titleByLocale[locale],
        body: bodyByLocale[locale],
        path: targetPath
      });
      const consents = new Map<string, string>();
      for (const r of group) consents.set(r.token, r.consentId);
      const tokenList = group.map((r) => r.token);

      let invalidSet = new Set<string>();
      let retrySet = new Set<string>();
      let fatalConfig = false;
      try {
        const res = await deps.provider.send(tokenList, msg, consents);
        invalidSet = new Set(res.invalid);
        retrySet = new Set(res.retry ?? []);
        if (res.config && res.config > 0) {
          deps.log.warn({ broadcastId, rejected: res.config }, 'broadcast rejected by provider');
          if (res.config >= tokenList.length) fatalConfig = true;
        }
      } catch (err) {
        const retryable = err instanceof Error && err.name === 'PushError' && Boolean((err as { retryable?: boolean }).retryable);
        deps.log.warn({ broadcastId, retryable }, 'broadcast send failed');
        if (retryable) retrySet = new Set(tokenList);
        else fatalConfig = true;
      }

      if (invalidSet.size) await disableTokens(db, [...invalidSet], groupNow);

      const sentIds: string[] = [];
      const invalidIds: string[] = [];
      const failedIds: string[] = [];
      const retryIds: string[] = [];
      for (const item of group) {
        if (invalidSet.has(item.token)) invalidIds.push(item.tokenId);
        else if (retrySet.has(item.token)) {
          if (item.attempts + 1 >= MAX_DELIVERY_ATTEMPTS) failedIds.push(item.tokenId);
          else retryIds.push(item.tokenId);
        } else if (fatalConfig) failedIds.push(item.tokenId);
        else sentIds.push(item.tokenId);
      }

      const touch = nowFn();
      if (sentIds.length) {
        await db
          .update(deliveries)
          .set({ status: 'sent', attempts: sql`${deliveries.attempts} + 1`, leaseToken: null, claimedAt: null, updatedAt: touch })
          .where(and(eq(deliveries.broadcastId, broadcastId), eq(deliveries.leaseToken, leaseToken), inArray(deliveries.tokenId, sentIds)));
      }
      if (invalidIds.length) {
        await db
          .update(deliveries)
          .set({ status: 'invalid', attempts: sql`${deliveries.attempts} + 1`, leaseToken: null, claimedAt: null, updatedAt: touch })
          .where(and(eq(deliveries.broadcastId, broadcastId), eq(deliveries.leaseToken, leaseToken), inArray(deliveries.tokenId, invalidIds)));
      }
      if (failedIds.length) {
        await db
          .update(deliveries)
          .set({ status: 'failed', attempts: sql`${deliveries.attempts} + 1`, leaseToken: null, claimedAt: null, updatedAt: touch })
          .where(and(eq(deliveries.broadcastId, broadcastId), eq(deliveries.leaseToken, leaseToken), inArray(deliveries.tokenId, failedIds)));
      }
      if (retryIds.length) {
        sawRetry = true;
        await db
          .update(deliveries)
          .set({ status: 'queued', attempts: sql`${deliveries.attempts} + 1`, leaseToken: null, claimedAt: null, updatedAt: touch })
          .where(and(eq(deliveries.broadcastId, broadcastId), eq(deliveries.leaseToken, leaseToken), inArray(deliveries.tokenId, retryIds)));
      }
    }

    if (!(await syncBroadcastCounters(db, broadcastId, leaseToken, nowFn()))) return;
    // Tránh lặp vô hạn khi provider trả lỗi tạm: nhường cho lượt job kế tiếp xử lý retry
    if (sawRetry) return;
  }

  const endNow = nowFn();
  const finalCounts = await syncBroadcastCounters(db, broadcastId, leaseToken, endNow);
  if (!finalCounts || finalCounts.queued > 0 || finalCounts.sending > 0) return;
  const finalStatus = finalCounts.sent === 0 && finalCounts.failed > 0 ? 'failed' : 'sent';
  await db
    .update(broadcasts)
    .set({
      status: finalStatus,
      sentAt: finalStatus === 'sent' ? endNow : null,
      leaseToken: null,
      leaseUntil: null,
      updatedAt: endNow
    })
    .where(and(eq(broadcasts.id, broadcastId), eq(broadcasts.status, 'sending'), eq(broadcasts.leaseToken, leaseToken)));
}

/**
 * Mốc sớm nhất cần quét lại `push_broadcasts` (khớp điều kiện của `processDueBroadcasts`):
 * - `scheduled`: `scheduled_at` (chỉ tính bản ghi có mốc hẹn).
 * - `sending`: `lease_until` (`null` coi như hết hạn, cần phục hồi ngay).
 * Trả `null` khi không còn chiến dịch chờ gửi/đang gửi ⇒ job ngủ hẳn, không truy vấn DB nữa.
 */
export async function nextBroadcastDueAt(db: Db, now = new Date()): Promise<Date | null> {
  const [row] = await db
    .select({
      hasImmediate: sql<boolean>`coalesce(bool_or(
        ${broadcasts.status} = 'sending' and ${broadcasts.leaseUntil} is null
      ), false)`,
      dueAt: sql<Date | string | null>`min(case
        when ${broadcasts.status} = 'scheduled' then ${broadcasts.scheduledAt}
        when ${broadcasts.status} = 'sending' then ${broadcasts.leaseUntil}
        else null
      end)`
    })
    .from(broadcasts)
    .where(inArray(broadcasts.status, ['scheduled', 'sending']));
  if (row?.hasImmediate) return now;
  if (!row?.dueAt) return null;
  const due = row.dueAt instanceof Date ? row.dueAt : new Date(row.dueAt);
  return Number.isNaN(due.getTime()) ? null : due;
}

export async function processDueBroadcasts(deps: BroadcastDispatchDeps): Promise<number> {
  if (!deps.provider || !(await deps.pushEnabled()) || !(await deps.broadcastEnabled())) return 0;
  const db = await deps.db.get();
  const now = (deps.now ?? (() => new Date()))();
  const due = await db
    .select({ id: broadcasts.id })
    .from(broadcasts)
    .where(
      or(
        and(eq(broadcasts.status, 'scheduled'), lte(broadcasts.scheduledAt, now)),
        and(
          eq(broadcasts.status, 'sending'),
          or(isNull(broadcasts.leaseUntil), lte(broadcasts.leaseUntil, now))
        )
      )
    )
    .limit(5);
  for (const row of due) await dispatchBroadcast(row.id, deps);
  return due.length;
}

export async function purgeOldBroadcastDeliveries(db: Db, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - BROADCAST_LIMITS.deliveryRetentionDays * DAY_MS);
  const rows = await db
    .delete(deliveries)
    .where(lt(deliveries.updatedAt, cutoff))
    .returning({ broadcastId: deliveries.broadcastId });
  return rows.length;
}
