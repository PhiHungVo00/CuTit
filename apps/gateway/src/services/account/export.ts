import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import { ACCOUNT_EXPORT_FORMAT, ACCOUNT_EXPORT_VERSION, type AccountExport } from '@vietlearning/contracts/api';
import { schema as s, type Db } from '../../db/client.js';

/**
 * S4.1 — gom dữ liệu của ĐÚNG MỘT người học. Mọi câu lọc theo `userId` lấy từ token.
 * Không xuất: khóa bí mật (băm token, băm mật khẩu, mã khôi phục, token thông báo đẩy), danh tính và nội dung của người khác
 * (id, tên, tin nhắn, điểm), và bảng kỹ thuật trong `NOT_EXPORTED`.
 * Thêm bảng mới có khóa ngoại tới `users`: test `account-export.test.mjs` đỏ cho tới khi bảng nằm ở một trong hai danh sách.
 */
export const NOT_EXPORTED: Readonly<Record<string, string>> = {
  auth_challenges: 'mã đăng nhập ngắn hạn (băm), tự xóa sau một ngày',
  password_credentials: 'chỉ có băm mật khẩu và băm mã dự phòng',
  sync_events: 'sổ chống trùng của đồng bộ, chỉ có mã sự kiện; dữ liệu thật nằm ở attempts, xp_events, daily_activity…',
  sessions: 'bảng chat AI cũ, Gateway không ghi',
  usage_logs: 'nhật ký chi phí cũ, Gateway không ghi; lượt AI thật nằm ở ai_usage'
};

type Rows = Record<string, unknown>[];
type Reader = Pick<Db, 'select'>;

/** Tên bảng => câu đọc phần của người này. Tên khóa trùng tên bảng trong DB (test đối chiếu). */
export const EXPORTED: Readonly<Record<string, (db: Reader, me: string) => PromiseLike<Rows>>> = {
  identities: (d, me) =>
    d
      // `subject` của Google là mã nội bộ; email/tên đăng nhập là thứ chính người này đã nhập
      .select({ provider: s.identities.provider, subject: s.identities.subject, emailVerified: s.identities.emailVerified, createdAt: s.identities.createdAt, lastUsedAt: s.identities.lastUsedAt })
      .from(s.identities)
      .where(eq(s.identities.userId, me)),
  refresh_tokens: (d, me) =>
    d
      .select({ createdAt: s.refreshTokens.createdAt, lastUsedAt: s.refreshTokens.lastUsedAt, expiresAt: s.refreshTokens.expiresAt, revokedAt: s.refreshTokens.revokedAt, appChannel: s.refreshTokens.appChannel, appBuild: s.refreshTokens.appBuild })
      .from(s.refreshTokens)
      .where(eq(s.refreshTokens.userId, me))
      .orderBy(asc(s.refreshTokens.createdAt)),
  audit_events: (d, me) =>
    d
      .select({ type: s.auditEvents.type, outcome: s.auditEvents.outcome, userAgent: s.auditEvents.userAgent, metadata: s.auditEvents.metadata, createdAt: s.auditEvents.createdAt })
      .from(s.auditEvents)
      .where(eq(s.auditEvents.userId, me))
      .orderBy(asc(s.auditEvents.createdAt)),
  consents: (d, me) => d.select({ key: s.consents.key, version: s.consents.version, grantedAt: s.consents.grantedAt }).from(s.consents).where(eq(s.consents.userId, me)),
  preferences: (d, me) => d.select().from(s.preferences).where(eq(s.preferences.userId, me)),
  learner_progress: (d, me) => d.select().from(s.learnerProgress).where(eq(s.learnerProgress.userId, me)),
  lesson_progress: (d, me) => d.select().from(s.lessonProgress).where(eq(s.lessonProgress.userId, me)),
  achievements: (d, me) => d.select().from(s.achievements).where(eq(s.achievements.userId, me)),
  daily_activity: (d, me) => d.select().from(s.dailyActivity).where(eq(s.dailyActivity.userId, me)).orderBy(asc(s.dailyActivity.day)),
  xp_events: (d, me) =>
    d
      .select({ source: s.xpEvents.source, amount: s.xpEvents.amount, lessonId: s.xpEvents.lessonId, day: s.xpEvents.day, createdAt: s.xpEvents.createdAt })
      .from(s.xpEvents)
      .where(eq(s.xpEvents.userId, me))
      .orderBy(asc(s.xpEvents.createdAt)),
  attempts: (d, me) =>
    d
      .select({ skill: s.attempts.skill, correct: s.attempts.correct, score: s.attempts.score, itemId: s.attempts.itemId, detail: s.attempts.detailJson, createdAt: s.attempts.createdAt })
      .from(s.attempts)
      .where(eq(s.attempts.userId, me))
      .orderBy(asc(s.attempts.createdAt)),
  srs_cards: (d, me) => d.select().from(s.srsCards).where(eq(s.srsCards.userId, me)),
  srs_reviews: (d, me) =>
    d
      .select({ cardId: s.srsReviews.cardId, quality: s.srsReviews.quality, reviewedAt: s.srsReviews.reviewedAt })
      .from(s.srsReviews)
      .innerJoin(s.srsCards, eq(s.srsCards.id, s.srsReviews.cardId))
      .where(eq(s.srsCards.userId, me)),
  placement_sessions: (d, me) => d.select().from(s.placementSessions).where(eq(s.placementSessions.userId, me)),
  ai_usage: (d, me) => d.select().from(s.aiUsage).where(eq(s.aiUsage.userId, me)),
  social_profiles: (d, me) => d.select().from(s.socialProfiles).where(eq(s.socialProfiles.userId, me)),
  profile_chibis: (d, me) => d.select().from(s.profileChibis).where(eq(s.profileChibis.userId, me)),
  profile_notices: (d, me) => d.select().from(s.profileNotices).where(eq(s.profileNotices.userId, me)),
  friend_invites: (d, me) => d.select().from(s.friendInvites).where(eq(s.friendInvites.userId, me)),
  // Quan hệ với người khác: chỉ phần của mình, không id hay tên người kia
  friendships: (d, me) =>
    d
      .select({ since: s.friendships.createdAt, goalMinutes: s.friendships.goalMinutes, questActive: s.friendships.questActive })
      .from(s.friendships)
      .where(or(eq(s.friendships.userA, me), eq(s.friendships.userB, me))),
  friend_requests: (d, me) =>
    d
      .select({ direction: sql<string>`case when ${s.friendRequests.fromUserId} = ${me}::uuid then 'sent' else 'received' end`, status: s.friendRequests.status, createdAt: s.friendRequests.createdAt, resolvedAt: s.friendRequests.resolvedAt })
      .from(s.friendRequests)
      .where(or(eq(s.friendRequests.fromUserId, me), eq(s.friendRequests.toUserId, me))),
  // Chỉ người MÌNH chặn; việc bị người khác chặn là dữ liệu của người đó
  user_blocks: (d, me) => d.select({ blockedAt: s.userBlocks.createdAt }).from(s.userBlocks).where(eq(s.userBlocks.blockerId, me)),
  // Chỉ mốc thời gian mình bỏ gợi ý; không nêu người bị bỏ
  friend_suggestion_dismissals: (d, me) =>
    d.select({ dismissedAt: s.friendSuggestionDismissals.createdAt }).from(s.friendSuggestionDismissals).where(eq(s.friendSuggestionDismissals.userId, me)),
  conversations: (d, me) => d.select({ conversationId: s.conversations.id, kind: s.conversations.kind, createdAt: s.conversations.createdAt }).from(s.conversations).where(eq(s.conversations.createdBy, me)),
  conversation_members: (d, me) =>
    d
      .select({ conversationId: s.conversationMembers.conversationId, kind: s.conversations.kind, role: s.conversationMembers.role, joinedAt: s.conversationMembers.joinedAt, leftAt: s.conversationMembers.leftAt, mutedUntil: s.conversationMembers.mutedUntil })
      .from(s.conversationMembers)
      .innerJoin(s.conversations, eq(s.conversations.id, s.conversationMembers.conversationId))
      .where(eq(s.conversationMembers.userId, me)),
  // Chỉ tin MÌNH gửi. Tin hệ thống có thể nhắc tới người khác nên bỏ.
  chat_messages: (d, me) =>
    d
      .select({ conversationId: s.chatMessages.conversationId, kind: s.chatMessages.kind, body: s.chatMessages.body, attachmentId: s.chatMessages.attachmentId, createdAt: s.chatMessages.createdAt, deletedAt: s.chatMessages.deletedAt })
      .from(s.chatMessages)
      .where(and(eq(s.chatMessages.senderId, me), inArray(s.chatMessages.kind, ['text', 'image', 'voice'])))
      .orderBy(asc(s.chatMessages.createdAt)),
  chat_attachments: (d, me) =>
    d
      .select({ id: s.chatAttachments.id, conversationId: s.chatAttachments.conversationId, media: s.chatAttachments.media, contentType: s.chatAttachments.contentType, bytes: s.chatAttachments.bytes, durationMs: s.chatAttachments.durationMs, createdAt: s.chatAttachments.createdAt, purgedAt: s.chatAttachments.purgedAt })
      .from(s.chatAttachments)
      .where(eq(s.chatAttachments.uploaderId, me)),
  // Báo cáo do mình gửi. Báo cáo của người khác về mình không xuất (lộ người báo cáo).
  chat_reports: (d, me) =>
    d
      .select({ targetType: s.chatReports.targetType, targetField: s.chatReports.targetField, reason: s.chatReports.reason, note: s.chatReports.note, status: s.chatReports.status, createdAt: s.chatReports.createdAt, resolvedAt: s.chatReports.resolvedAt })
      .from(s.chatReports)
      .where(eq(s.chatReports.reporterId, me)),
  chat_restrictions: (d, me) =>
    d.select({ kind: s.chatRestrictions.kind, until: s.chatRestrictions.until, createdAt: s.chatRestrictions.createdAt, liftedAt: s.chatRestrictions.liftedAt }).from(s.chatRestrictions).where(eq(s.chatRestrictions.userId, me)),
  calls: (d, me) =>
    d.select({ callId: s.calls.id, kind: s.calls.kind, startedAt: s.calls.startedAt, endedAt: s.calls.endedAt, endReason: s.calls.endReason }).from(s.calls).where(eq(s.calls.initiatorId, me)),
  call_participants: (d, me) =>
    d
      .select({ callId: s.callParticipants.callId, kind: s.calls.kind, invitedAt: s.callParticipants.invitedAt, joinedAt: s.callParticipants.joinedAt, leftAt: s.callParticipants.leftAt })
      .from(s.callParticipants)
      .innerJoin(s.calls, eq(s.calls.id, s.callParticipants.callId))
      .where(eq(s.callParticipants.userId, me)),
  push_tokens: (d, me) =>
    d.select({ platform: s.pushTokens.platform, appBuild: s.pushTokens.appBuild, locale: s.pushTokens.locale, announcementsOptIn: s.pushTokens.announcementsOptIn, createdAt: s.pushTokens.createdAt, lastSeenAt: s.pushTokens.lastSeenAt, disabledAt: s.pushTokens.disabledAt }).from(s.pushTokens).where(eq(s.pushTokens.userId, me)),
  feedback_reports: (d, me) => d.select().from(s.feedbackReports).where(eq(s.feedbackReports.userId, me)),
  feedback_files: (d, me) =>
    d
      .select({ feedbackId: s.feedbackFiles.feedbackId, media: s.feedbackFiles.media, contentType: s.feedbackFiles.contentType, bytes: s.feedbackFiles.bytes, createdAt: s.feedbackFiles.createdAt, purgedAt: s.feedbackFiles.purgedAt })
      .from(s.feedbackFiles)
      .innerJoin(s.feedbackReports, eq(s.feedbackReports.id, s.feedbackFiles.feedbackId))
      .where(eq(s.feedbackReports.userId, me)),
  feedback_events: (d, me) =>
    d
      .select({ feedbackId: s.feedbackEvents.feedbackId, status: s.feedbackEvents.status, message: s.feedbackEvents.message, createdAt: s.feedbackEvents.createdAt })
      .from(s.feedbackEvents)
      .innerJoin(s.feedbackReports, eq(s.feedbackReports.id, s.feedbackEvents.feedbackId))
      .where(eq(s.feedbackReports.userId, me)),
  verified_xp_choices: (d, me) => d.select({ grantedAt: s.verifiedXpChoices.grantedAt, policy: s.verifiedXpChoices.policy }).from(s.verifiedXpChoices).where(eq(s.verifiedXpChoices.userId, me)),
  verified_xp_runs: (d, me) =>
    d
      .select({ kind: s.verifiedXpRuns.kind, target: s.verifiedXpRuns.target, dialect: s.verifiedXpRuns.dialect, openedAt: s.verifiedXpRuns.openedAt, completedAt: s.verifiedXpRuns.completedAt, speech: s.verifiedXpRuns.speech, xp: s.verifiedXpRuns.xp })
      .from(s.verifiedXpRuns)
      .innerJoin(s.verifiedXpChoices, eq(s.verifiedXpChoices.revision, s.verifiedXpRuns.grant))
      .where(eq(s.verifiedXpChoices.userId, me)),
  diligence_runs: (d, me) =>
    d.select({ target: s.diligenceRuns.target, dialect: s.diligenceRuns.dialect, openedAt: s.diligenceRuns.openedAt, completedAt: s.diligenceRuns.completedAt, recorded: s.diligenceRuns.recorded }).from(s.diligenceRuns).where(eq(s.diligenceRuns.userId, me)),
  diligence_pairs: (d, me) =>
    d
      .select({ createdAt: s.diligencePairs.createdAt, acceptedAt: s.diligencePairs.acceptedAt, sharedDays: s.diligencePairs.sharedDays, lastSharedDay: s.diligencePairs.lastSharedDay })
      .from(s.diligencePairs)
      .innerJoin(s.friendships, eq(s.friendships.id, s.diligencePairs.friendshipId))
      .where(or(eq(s.friendships.userA, me), eq(s.friendships.userB, me))),
  diligence_days: (d, me) =>
    d
      .select({ date: s.diligenceDays.date, done: sql<boolean>`case when ${s.friendships.userA} = ${me}::uuid then ${s.diligenceDays.aDone} else ${s.diligenceDays.bDone} end` })
      .from(s.diligenceDays)
      .innerJoin(s.diligencePairs, eq(s.diligencePairs.revision, s.diligenceDays.revision))
      .innerJoin(s.friendships, eq(s.friendships.id, s.diligencePairs.friendshipId))
      .where(or(eq(s.friendships.userA, me), eq(s.friendships.userB, me))),
  friend_challenges: (d, me) =>
    d
      .select({ status: s.friendChallenges.status, expiresAt: s.friendChallenges.expiresAt, score: sql<number | null>`case when ${s.friendships.userA} = ${me}::uuid then ${s.friendChallenges.scoreA} else ${s.friendChallenges.scoreB} end` })
      .from(s.friendChallenges)
      .innerJoin(s.friendships, eq(s.friendships.id, s.friendChallenges.friendshipId))
      .where(or(eq(s.friendships.userA, me), eq(s.friendships.userB, me))),
  private_event_entries: (d, me) => d.select({ eventId: s.privateEventEntries.eventId, score: s.privateEventEntries.score, withdrawn: s.privateEventEntries.withdrawn }).from(s.privateEventEntries).where(eq(s.privateEventEntries.userId, me)),
  private_event_sharing: (d, me) =>
    d.select({ eventId: s.privateEventSharing.eventId, chibi: s.privateEventSharing.chibi, shared: sql<boolean>`${s.privateEventSharing.grant} is not null` }).from(s.privateEventSharing).where(eq(s.privateEventSharing.userId, me))
};

const ABOUT = {
  vi: 'Dữ liệu máy chủ Bé Cu Tít giữ về tài khoản của bạn. Không gồm: mật khẩu và mã đăng nhập (chỉ lưu dạng băm), tên và tin nhắn của người khác, nội dung trò chuyện với Cu Tít (chỉ nằm trên máy bạn). Ảnh và giọng nói đã gửi chỉ được liệt kê, tệp gốc xem trong app.',
  en: 'Data the Bé Cu Tít server holds about your account. Not included: passwords and sign-in codes (stored only as hashes), other people’s names and messages, and your chats with Cu Tít (kept only on your device). Photos and voice messages you sent are listed; open the originals in the app.'
} as const;

/** null = không còn tài khoản. Đọc trong MỘT transaction chỉ đọc nên các phần khớp nhau dù người dùng đang học. */
export async function exportAccount(db: Db, me: string, now: Date): Promise<AccountExport | null> {
  return db.transaction(
    async (tx) => {
      const u = s.users;
      const [account] = await tx
        .select({ id: u.id, isGuest: u.isGuest, locale: u.locale, nativeLang: u.nativeLang, level: u.level, goal: u.goal, targetDialect: u.targetDialect, onboardingDone: u.onboardingDone, profileUpdatedAt: u.profileUpdatedAt, createdAt: u.createdAt, deleteAt: u.deleteAt, lockedAt: u.lockedAt, isAdult: u.isAdult, ageDeclaredAt: u.ageDeclaredAt })
        .from(u)
        .where(eq(u.id, me));
      if (!account) return null;
      const data: Record<string, Rows> = {};
      // Lần lượt, không song song: một transaction chỉ có một kết nối
      for (const [table, read] of Object.entries(EXPORTED)) data[table] = await read(tx, me);
      return { format: ACCOUNT_EXPORT_FORMAT, version: ACCOUNT_EXPORT_VERSION, exportedAt: now.toISOString(), about: ABOUT, account, data };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' }
  );
}
