import { and, between, count, countDistinct, eq, exists, gt, gte, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { AdminFeatureKeySchema, AdminMetricsSchema, type AdminMetrics } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import { respond } from '../../lib/validate.js';
import { quotaDay } from '../../pipeline/QuotaStore.js';
import { loadAppClients } from './appClients.js';
import type { RuntimeSettingsSnapshot } from './runtimeSettings.js';

const DAY_MS = 86_400_000;

/** Số liệu gộp cho trang quản trị: chỉ đếm, không chọn cột định danh hay nội dung nào. */
export async function loadMetrics(db: Db, effective: RuntimeSettingsSnapshot['effective'], now: Date): Promise<AdminMetrics> {
  const since = new Date(now.getTime() - 7 * DAY_MS);
  const today = quotaDay(now);
  const firstDay = quotaDay(new Date(now.getTime() - 6 * DAY_MS));
  const {
    users, dailyActivity, aiGlobalUsage, friendships, chatMessages, calls, callParticipants,
    chatReports, chatRestrictions, feedbackReports, feedbackFiles, chatAttachments, audioAssets,
    blobDeletions, pushTokens, contentEntries, contentAudio, contentJobs, contentReleases,
    adminAuditLog, conversations, conversationMembers, userBlocks, aiUsage
  } = schema;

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
  const [active7d] = await db.select({ n: countDistinct(dailyActivity.userId) }).from(dailyActivity).where(between(dailyActivity.day, firstDay, today));
  const dailyLimits: Partial<Record<string, number>> = {
    turn: effective.GLOBAL_MAX_TURNS_PER_DAY,
    llm: effective.GLOBAL_MAX_LLM_TOKENS_PER_DAY,
    stt: effective.GLOBAL_MAX_STT_SECONDS_PER_DAY,
    vision: effective.GLOBAL_MAX_VISION_PER_DAY,
    live: effective.GLOBAL_MAX_LIVE_SECONDS_PER_DAY
  };
  const aiRows = await db
    .select({
      capability: aiGlobalUsage.capability,
      today: sql<number>`coalesce(sum(${aiGlobalUsage.units}) filter (where ${eq(aiGlobalUsage.usageDay, today)}), 0)::int`,
      last7d: sql<number>`coalesce(sum(${aiGlobalUsage.units}), 0)::int`
    })
    .from(aiGlobalUsage)
    .where(gte(aiGlobalUsage.usageDay, firstDay))
    .groupBy(aiGlobalUsage.capability)
    .orderBy(aiGlobalUsage.capability);
  const ai = aiRows.map((row) => {
    const dailyLimit = Object.prototype.hasOwnProperty.call(dailyLimits, row.capability)
      ? (dailyLimits[row.capability] ?? null)
      : null;
    const todayPct = dailyLimit !== null && dailyLimit > 0
      ? Math.round((row.today / dailyLimit) * 1000) / 10
      : null;
    return { ...row, dailyLimit, todayPct };
  });
  const [friends] = await db.select({ n: count() }).from(friendships);
  // Nhóm đã giải tán có thể còn giữ bằng chứng, nhưng không còn thành viên đang tham gia.
  const [groups] = await db.select({ n: count() }).from(conversations).where(and(
    eq(conversations.kind, 'group'),
    exists(db.select({ one: sql`1` }).from(conversationMembers).where(and(
      eq(conversationMembers.conversationId, conversations.id), isNull(conversationMembers.leftAt)
    )))
  ));
  const [blocks] = await db.select({ n: count() }).from(userBlocks);
  const [messages] = await db.select({
    n: count(),
    dm: sql<number>`count(*) filter (where ${eq(conversations.kind, 'dm')})`.mapWith(Number),
    group: sql<number>`count(*) filter (where ${eq(conversations.kind, 'group')})`.mapWith(Number)
  }).from(chatMessages).innerJoin(conversations, eq(conversations.id, chatMessages.conversationId))
    .where(and(gte(chatMessages.createdAt, since), lte(chatMessages.createdAt, now)));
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
  // Hai kỳ đếm số góp ý khác nhau đã chuyển sang "đã xử lý", kể cả góp ý sau đó mở lại.
  const [feedbackHandled] = await db.select({
    last7d: sql<number>`count(distinct ${adminAuditLog.targetId}) filter (where ${gte(adminAuditLog.createdAt, since)})`.mapWith(Number),
    last30d: countDistinct(adminAuditLog.targetId)
  }).from(adminAuditLog).where(and(
    eq(adminAuditLog.action, 'feedback.status'),
    eq(adminAuditLog.targetType, 'feedback'),
    sql`${adminAuditLog.meta}->>'to' = 'done' and ${adminAuditLog.meta}->>'from' <> 'done'`,
    gte(adminAuditLog.createdAt, new Date(now.getTime() - 30 * DAY_MS)),
    lte(adminAuditLog.createdAt, now)
  ));
  const [tts] = await db.select({
    highestAccountUse: sql<number>`coalesce(max(${aiUsage.units}) filter (where not ${users.isGuest}), 0)`.mapWith(Number),
    highestGuestUse: sql<number>`coalesce(max(${aiUsage.units}) filter (where ${users.isGuest}), 0)`.mapWith(Number)
  }).from(aiUsage).innerJoin(users, eq(aiUsage.userId, users.id))
    .where(and(eq(aiUsage.capability, 'tts'), eq(aiUsage.usageDayUtc, today)));
  const [push] = await db.select({ n: count() }).from(pushTokens).where(isNull(pushTokens.disabledAt));
  const [fbStorage] = await db
    .select({
      files: count(),
      bytes: sql<string>`coalesce(sum(${feedbackFiles.bytes}), 0)::text`
    })
    .from(feedbackFiles)
    .where(isNull(feedbackFiles.purgedAt));
  const [chatStorage] = await db
    .select({
      files: count(),
      bytes: sql<string>`coalesce(sum(${chatAttachments.bytes}), 0)::text`
    })
    .from(chatAttachments)
    .where(isNull(chatAttachments.purgedAt));
  const [audioAssetRow] = await db.select({ n: count() }).from(audioAssets);
  const [pendingBlobRow] = await db.select({ n: count() }).from(blobDeletions);
  const [releaseRow] = await db
    .select({ latest: sql<number | null>`max(${contentReleases.version})::int` })
    .from(contentReleases);
  const [entryCounts] = await db
    .select({
      draft: sql<number>`count(*) filter (where ${eq(contentEntries.status, 'draft')})::int`,
      in_review: sql<number>`count(*) filter (where ${eq(contentEntries.status, 'in_review')})::int`,
      approved: sql<number>`count(*) filter (where ${eq(contentEntries.status, 'approved')})::int`,
      rejected: sql<number>`count(*) filter (where ${eq(contentEntries.status, 'rejected')})::int`,
      superseded: sql<number>`count(*) filter (where ${eq(contentEntries.status, 'superseded')})::int`,
      deprecated: sql<number>`count(*) filter (where ${contentEntries.deprecated})::int`
    })
    .from(contentEntries);
  const [audioCounts] = await db
    .select({
      draft: sql<number>`count(*) filter (where ${eq(contentAudio.status, 'draft')})::int`,
      in_review: sql<number>`count(*) filter (where ${eq(contentAudio.status, 'in_review')})::int`,
      approved: sql<number>`count(*) filter (where ${eq(contentAudio.status, 'approved')})::int`,
      rejected: sql<number>`count(*) filter (where ${eq(contentAudio.status, 'rejected')})::int`,
      superseded: sql<number>`count(*) filter (where ${eq(contentAudio.status, 'superseded')})::int`,
      needsHuman: sql<number>`count(*) filter (where ${contentAudio.needsHuman})::int`
    })
    .from(contentAudio);
  const [jobCounts] = await db
    .select({
      queued: sql<number>`count(*) filter (where ${eq(contentJobs.status, 'queued')})::int`,
      running: sql<number>`count(*) filter (where ${eq(contentJobs.status, 'running')})::int`,
      ready: sql<number>`count(*) filter (where ${eq(contentJobs.status, 'ready')})::int`,
      failed: sql<number>`count(*) filter (where ${eq(contentJobs.status, 'failed')})::int`,
      accepted: sql<number>`count(*) filter (where ${eq(contentJobs.status, 'accepted')})::int`
    })
    .from(contentJobs);

  return respond(AdminMetricsSchema, {
    generatedAt: now.toISOString(),
    users: { total: u!.total, guests: u!.guests, new7d: u!.new7d, locked: u!.locked, pendingDeletion: u!.pendingDeletion, activeToday: activeToday!.n, active7d: active7d!.n },
    ai,
    social: {
      friendships: friends!.n,
      activeChatGroups: groups!.n,
      chatBlocks: blocks!.n,
      messages7d: messages!.n,
      calls7d: calls7d!.n,
      relaySeconds7d: relay!.n,
      openChatReports: reports!.n,
      activeRestrictions: restricted!.n
    },
    openFeedback: feedback!.n,
    feedbackHandled,
    messagesByKind7d: { dm: messages!.dm, group: messages!.group },
    ttsQuota: {
      accountLimit: effective.MAX_TTS_CHARS_PER_DAY,
      guestLimit: Math.floor(effective.MAX_TTS_CHARS_PER_DAY * Math.min(1, effective.GUEST_QUOTA_FACTOR)),
      ...tts!
    },
    pushDevices: push!.n,
    appClients30d: await loadAppClients(db, now),
    storage: {
      feedbackFiles: fbStorage!.files,
      feedbackBytes: Number(fbStorage!.bytes),
      chatFiles: chatStorage!.files,
      chatBytes: Number(chatStorage!.bytes),
      audioAssets: audioAssetRow!.n,
      pendingBlobDeletions: pendingBlobRow!.n
    },
    content: {
      latestReleaseVersion: releaseRow?.latest ?? null,
      entries: {
        draft: entryCounts!.draft,
        in_review: entryCounts!.in_review,
        approved: entryCounts!.approved,
        rejected: entryCounts!.rejected,
        superseded: entryCounts!.superseded,
        deprecated: entryCounts!.deprecated
      },
      audio: {
        draft: audioCounts!.draft,
        in_review: audioCounts!.in_review,
        approved: audioCounts!.approved,
        rejected: audioCounts!.rejected,
        superseded: audioCounts!.superseded,
        needsHuman: audioCounts!.needsHuman
      },
      jobs: {
        queued: jobCounts!.queued,
        running: jobCounts!.running,
        ready: jobCounts!.ready,
        failed: jobCounts!.failed,
        accepted: jobCounts!.accepted
      }
    },
    // Daily quests are local-only (no telemetry). Keep the legacy metrics enum
    // compatible with already-open older admin clients; the toggle is in Settings.
    features: AdminFeatureKeySchema.options.filter((key) => key !== 'dailyQuest').map((key) => ({ key, on: effective[key] }))
  });
}
