import { and, count, countDistinct, eq, gt, gte, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { AdminMetricsSchema, type AdminMetrics } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import { respond } from '../../lib/validate.js';
import { quotaDay } from '../../pipeline/QuotaStore.js';
import type { GatewayConfig } from '../../config.js';

const DAY_MS = 86_400_000;

/** Số liệu gộp cho trang quản trị: chỉ đếm, không chọn cột định danh hay nội dung nào. */
export async function loadMetrics(db: Db, config: GatewayConfig, now: Date): Promise<AdminMetrics> {
  const since = new Date(now.getTime() - 7 * DAY_MS);
  const today = quotaDay(now);
  const firstDay = quotaDay(new Date(now.getTime() - 6 * DAY_MS));
  const { users, dailyActivity, aiGlobalUsage, friendships, chatMessages, calls, callParticipants, chatReports, chatRestrictions, feedbackReports, pushTokens } = schema;

  const [u] = await db
    .select({
      total: count(),
      guests: sql<number>`count(*) filter (where ${users.isGuest})::int`,
      new7d: sql<number>`count(*) filter (where ${gte(users.createdAt, since)})::int`,
      locked: sql<number>`count(*) filter (where ${isNotNull(users.lockedAt)})::int`,
      pendingDeletion: sql<number>`count(*) filter (where ${isNotNull(users.deleteAt)})::int`
    })
    .from(users);
  const [activeToday] = await db.select({ n: countDistinct(dailyActivity.userId) }).from(dailyActivity).where(eq(dailyActivity.day, today));
  const [active7d] = await db.select({ n: countDistinct(dailyActivity.userId) }).from(dailyActivity).where(gte(dailyActivity.day, firstDay));
  const ai = await db
    .select({
      capability: aiGlobalUsage.capability,
      today: sql<number>`coalesce(sum(${aiGlobalUsage.units}) filter (where ${eq(aiGlobalUsage.usageDay, today)}), 0)::int`,
      last7d: sql<number>`coalesce(sum(${aiGlobalUsage.units}), 0)::int`
    })
    .from(aiGlobalUsage)
    .where(gte(aiGlobalUsage.usageDay, firstDay))
    .groupBy(aiGlobalUsage.capability)
    .orderBy(aiGlobalUsage.capability);
  const [friends] = await db.select({ n: count() }).from(friendships);
  const [messages] = await db.select({ n: count() }).from(chatMessages).where(gte(chatMessages.createdAt, since));
  const [calls7d] = await db.select({ n: count() }).from(calls).where(gte(calls.startedAt, since));
  const [relay] = await db
    .select({ n: sql<number>`coalesce(sum(${callParticipants.relaySeconds}), 0)::int` })
    .from(callParticipants)
    .where(gte(callParticipants.invitedAt, since));
  const [reports] = await db.select({ n: count() }).from(chatReports).where(or(eq(chatReports.status, 'open'), eq(chatReports.status, 'reviewing')));
  const [restricted] = await db
    .select({ n: countDistinct(chatRestrictions.userId) })
    .from(chatRestrictions)
    .where(and(isNull(chatRestrictions.liftedAt), or(isNull(chatRestrictions.until), gt(chatRestrictions.until, now))));
  const [feedback] = await db.select({ n: count() }).from(feedbackReports).where(ne(feedbackReports.status, 'done'));
  const [push] = await db.select({ n: count() }).from(pushTokens).where(isNull(pushTokens.disabledAt));

  return respond(AdminMetricsSchema, {
    generatedAt: now.toISOString(),
    users: { total: u!.total, guests: u!.guests, new7d: u!.new7d, locked: u!.locked, pendingDeletion: u!.pendingDeletion, activeToday: activeToday!.n, active7d: active7d!.n },
    ai,
    social: {
      friendships: friends!.n,
      messages7d: messages!.n,
      calls7d: calls7d!.n,
      relaySeconds7d: relay!.n,
      openChatReports: reports!.n,
      activeRestrictions: restricted!.n
    },
    openFeedback: feedback!.n,
    pushDevices: push!.n,
    features: [
      { key: 'chat', on: config.CHAT_ENABLED },
      { key: 'liveCall', on: config.LIVE_CALL_ENABLED },
      { key: 'privateEvents', on: config.PRIVATE_EVENTS_ENABLED },
      { key: 'friendChallenges', on: config.FRIEND_CHALLENGES_ENABLED },
      { key: 'diligence', on: config.DILIGENCE_ENABLED }
    ]
  });
}
