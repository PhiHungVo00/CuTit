import { z } from 'zod';
import { IsoDateTimeSchema, UuidSchema } from './wire-formats.js';
import { HandleSchema } from './account.js';
import { CallClientFrameSchemas, CallServerFrameSchemas } from './calls.js';

/**
 * Dự án 4 — Bạn bè: chat, nhóm, thông báo đẩy, khung WebSocket. CONTRACT-FIRST.
 * Spec: docs/superpowers/specs/2026-11-25-ban-be-design.md (5.3 dữ liệu, 5.4 REST, 5.6 WebSocket, 6 nhóm).
 * Tên tệp `chat-social` để không trùng `chat.ts` của chat AI (Bé Cu Tít).
 *
 * Quy ước: mọi thân/khung nhận từ client dùng `.strict()` (từ chối trường lạ); mọi chuỗi có giới hạn độ dài.
 * KHÔNG có trường nào mang năm/ngày sinh. Gửi tin LUÔN bằng REST (không có khung WS "gửi tin").
 */

// ---------- Hằng số (không rải số ma thuật) ----------
/** Thời hạn lưu (Task 18, spec 5.9). Job dọn hằng ngày của Gateway áp dụng; trang quyền riêng tư phải nói đúng các số này. */
export const CHAT_RETENTION = {
  /** bằng chứng báo cáo (snapshot, ghi chú, tệp ghim) giữ thêm bấy nhiêu ngày sau khi báo cáo đóng */
  evidenceDays: 30,
  /** lời mời kết bạn còn chờ quá hạn thì bị hủy */
  friendRequestPendingDays: 30
} as const;

export const CHAT_LIMITS = {
  bodyMax: 4000,
  perConvPer10s: 20,
  perUserPerMin: 120,
  perUserPerDay: 600,
  imagesPerDay: 30,
  voicePerDay: 30,
  groupsPerDay: 5,
  friendRequestsPerDay: 20,
  badHandleLookupsPerHour: 10,
  reportsPerDay: 10,
  imageBytes: 2 * 2 ** 20,
  imageMaxEdge: 1280,
  voiceBytes: 3 * 2 ** 20,
  voiceMs: 120_000,
  waveformMax: 64,
  pageDefault: 40,
  pageMax: 100,
  groupTitleMax: 60,
  reportNoteMax: 500,
  snapshotMax: 30,
  unattachedTtlMs: 3_600_000
} as const;

export const WS_LIMITS = {
  helloTimeoutMs: 5000,
  frameMaxBytes: 16 * 1024,
  framesPerSec: 30,
  connectionsPerUser: 3,
  pingMs: 25_000,
  pongTimeoutMs: 60_000,
  sendBufferMax: 1 * 2 ** 20
} as const;

/** Mã đóng WebSocket (4xxx) */
export const WsCloseCode = {
  unauthorized: 4401,
  forbidden: 4403,
  updateRequired: 4426,
  tooManyFrames: 4429
} as const;

// ---------- Mã lỗi (trường `error` của thân lỗi Gateway) ----------
export const ChatErrorCode = {
  ageRequired: 'age_required',
  adultRequired: 'adult_required',
  ageLocked: 'age_locked',
  chatRestricted: 'chat_restricted',
  chatRate: 'chat_rate',
  chatDuplicate: 'chat_duplicate',
  notAMember: 'not_a_member',
  peerUnavailable: 'peer_unavailable',
  blocked: 'blocked',
  attachmentInvalid: 'attachment_invalid',
  storageFull: 'storage_full',
  groupFull: 'group_full',
  messageNotFound: 'message_not_found',
  conversationNotFound: 'conversation_not_found',
  forbidden: 'forbidden',
  reportLimit: 'report_limit',
  // trùng giá trị với FriendErrorCode (friends.ts) để client xử lý một chỗ
  handleRequired: 'handle_required',
  handleTaken: 'handle_taken',
  handleNotFound: 'handle_not_found',
  handleCooldown: 'handle_cooldown',
  requestLimit: 'request_limit'
} as const;
export type ChatErrorCodeValue = (typeof ChatErrorCode)[keyof typeof ChatErrorCode];

// ---------- Phần dùng chung ----------
const Uuid = UuidSchema;
const Iso = IsoDateTimeSchema;

export const ConversationKindSchema = z.enum(['dm', 'group']);
export const MessageKindSchema = z.enum(['text', 'image', 'voice', 'system']);
/** Loại tin client được phép gửi (không có 'system') */
export const ClientMessageKindSchema = z.enum(['text', 'image', 'voice']);
export const GroupRoleSchema = z.enum(['owner', 'admin', 'member']);
export const AttachmentMediaSchema = z.enum(['image', 'voice']);

export const IMAGE_CONTENT_TYPES = ['image/webp', 'image/jpeg', 'image/png'] as const;
export const VOICE_CONTENT_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4'] as const;

/** Người khác chỉ thấy id + tên hiển thị (không email, không handle) */
export const ChatUserRefSchema = z.object({ id: Uuid, displayName: z.string().max(100) });
export type ChatUserRef = z.infer<typeof ChatUserRefSchema>;

// ---------- Handle + cài đặt riêng tư ----------
export const SocialSettingsSchema = z.object({
  discoverable: z.boolean(),
  /** được gợi ý cho bạn của bạn và người cùng nhóm học; vắng mặt = Gateway cũ chưa có mục gợi ý */
  suggestible: z.boolean().optional(),
  showOnline: z.boolean(),
  showReadReceipts: z.boolean(),
  showPushPreview: z.boolean()
});
export type SocialSettings = z.infer<typeof SocialSettingsSchema>;
export const SocialSettingsUpdateSchema = SocialSettingsSchema.partial().strict();

// PUT /v1/chat/handle (HandleSchema ở account.ts, dùng chung với friends.ts)
export const HandleSetRequestSchema = z.object({ handle: HandleSchema }).strict();
export const HandleSetResponseSchema = z.object({ handle: z.string() });

export const CHAT_INELIGIBLE_REASONS = ['guest', 'pending_deletion', 'minor', 'age_unknown', 'no_handle', 'restricted'] as const;
export const ChatIneligibleReasonSchema = z.enum(CHAT_INELIGIBLE_REASONS);
/** GET /v1/chat/settings */
export const SocialMeSchema = z.object({
  /** Cờ phía máy chủ, chỉ đọc; Gateway cũ chưa trả trường này. Tách riêng với điều kiện cá nhân. */
  chatAvailable: z.boolean().optional(),
  handle: z.string().nullable(),
  /** gợi ý: tên đăng nhập (tài khoản mật khẩu) */
  suggestedHandle: z.string().nullable(),
  /** vì sao chưa chat được; null = đủ điều kiện */
  ineligible: ChatIneligibleReasonSchema.nullable(),
  settings: SocialSettingsSchema
});

// ---------- Tệp đính kèm ----------
export const AttachmentUploadResponseSchema = z.object({ attachmentId: Uuid });
export const AttachmentUrlResponseSchema = z.object({ url: z.string().max(2048), expiresAt: Iso });

export const WaveformSchema = z.array(z.number().int().min(0).max(255)).max(CHAT_LIMITS.waveformMax);
export const MessageAttachmentSchema = z.object({
  id: Uuid,
  media: AttachmentMediaSchema,
  durationMs: z.number().int().min(0).max(CHAT_LIMITS.voiceMs).optional(),
  waveform: WaveformSchema.optional(),
  width: z.number().int().positive().max(CHAT_LIMITS.imageMaxEdge).optional(),
  height: z.number().int().positive().max(CHAT_LIMITS.imageMaxEdge).optional()
});

/** Tin hệ thống: server KHÔNG lưu chữ tiếng nào; client dựng chữ vi/en từ `type` */
export const SystemEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('group_created'), byUserId: Uuid }),
  z.object({ type: z.literal('member_added'), userId: Uuid, byUserId: Uuid }),
  z.object({ type: z.literal('member_removed'), userId: Uuid, byUserId: Uuid }),
  z.object({ type: z.literal('member_left'), userId: Uuid }),
  z.object({ type: z.literal('title_changed'), byUserId: Uuid, title: z.string().max(CHAT_LIMITS.groupTitleMax) }),
  z.object({ type: z.literal('call_missed'), callId: Uuid, kind: z.enum(['voice', 'video']) }),
  z.object({ type: z.literal('call_ended'), callId: Uuid, kind: z.enum(['voice', 'video']), durationSec: z.number().int().nonnegative() })
]);
export type SystemEvent = z.infer<typeof SystemEventSchema>;

// ---------- Tin nhắn ----------
export const MessageSchema = z.object({
  id: Uuid,
  cid: Uuid,
  seq: z.number().int().positive(),
  /** vắng khi tin hệ thống / người gửi đã xóa tài khoản / tin của người đã chặn */
  sender: ChatUserRefSchema.optional(),
  kind: MessageKindSchema,
  /** vắng khi thu hồi (với người khác) / bị chặn / tệp */
  body: z.string().max(CHAT_LIMITS.bodyMax).optional(),
  attachment: MessageAttachmentSchema.optional(),
  system: SystemEventSchema.optional(),
  createdAt: Iso,
  /** thu hồi hoặc người gửi đã xóa tài khoản (không có nội dung cho người khác) */
  deleted: z.boolean().optional(),
  moderated: z.literal(true).optional(),
  /** "Tin của người bạn đã chặn": không có nội dung */
  blocked: z.boolean().optional(),
  mine: z.boolean()
});
export type Message = z.infer<typeof MessageSchema>;

/**
 * POST /v1/chat/conversations/:id/messages. Đúng một nội dung theo `kind`:
 * text ⇒ body 1–4000 (không toàn khoảng trắng) và KHÔNG attachmentId; image/voice ⇒ attachmentId (uuid) và KHÔNG body.
 * Client không gửi được 'system'.
 */
export const SendMessageRequestSchema = z.discriminatedUnion('kind', [
  z
    .object({
      clientMsgId: Uuid,
      kind: z.literal('text'),
      body: z
        .string()
        .min(1)
        .max(CHAT_LIMITS.bodyMax)
        .refine((s) => s.trim().length > 0, 'Tin trống')
    })
    .strict(),
  z.object({ clientMsgId: Uuid, kind: z.literal('image'), attachmentId: Uuid }).strict(),
  z.object({ clientMsgId: Uuid, kind: z.literal('voice'), attachmentId: Uuid }).strict()
]);
export type SendMessageRequest = z.infer<typeof SendMessageRequestSchema>;

export const SendMessageResponseSchema = z.object({
  id: Uuid,
  seq: z.number().int().positive(),
  createdAt: Iso,
  /** true khi gửi lại cùng clientMsgId và tin đã có (không tạo mới, không tăng seq) */
  duplicate: z.boolean().optional()
});

// GET /v1/chat/conversations/:id/messages?beforeSeq=&afterSeq=&limit=
// Giữ schema truy vấn cho phía máy chủ và cho phép Rollup bỏ cả khối dựng schema.
export const MessagesQuerySchema = /* @__PURE__ */ (() =>
  z
    .object({
      beforeSeq: z.coerce.number().int().positive().optional(),
      afterSeq: z.coerce.number().int().min(0).optional(), // 0 = bù từ đầu
      limit: z.coerce.number().int().min(1).max(CHAT_LIMITS.pageMax).default(CHAT_LIMITS.pageDefault)
    })
    .refine((q) => !(q.beforeSeq !== undefined && q.afterSeq !== undefined), 'Chỉ một trong beforeSeq/afterSeq')
)();
export const MessagePageSchema = z.object({
  messages: z.array(MessageSchema).max(CHAT_LIMITS.pageMax),
  hasMore: z.boolean()
});
export type MessagePage = z.infer<typeof MessagePageSchema>;

export const ReadRequestSchema = z.object({ seq: z.number().int().positive() }).strict();
export const MessageIdParamsSchema = /* @__PURE__ */ z.object({ id: Uuid });
export const ConversationIdParamsSchema = z.object({ id: Uuid });
export const MuteRequestSchema = z.object({ mutedUntil: Iso.nullable() }).strict();

// ---------- Cuộc trò chuyện ----------
export const ConversationSchema = z.object({
  id: Uuid,
  kind: ConversationKindSchema,
  title: z.string().max(CHAT_LIMITS.groupTitleMax).nullable(),
  /** 1-1: người kia */
  peer: z.object({ id: Uuid, displayName: z.string().max(100), online: z.boolean().optional() }).optional(),
  memberCount: z.number().int().nonnegative().optional(),
  lastSeq: z.number().int().nonnegative(),
  lastMessage: z
    .object({ seq: z.number().int().positive(), kind: MessageKindSchema, preview: z.string().max(120).optional(), createdAt: Iso })
    .optional(),
  unread: z.number().int().nonnegative(),
  muted: z.boolean(),
  myRole: GroupRoleSchema.optional()
});
export type Conversation = z.infer<typeof ConversationSchema>;

export const ConversationsQuerySchema = /* @__PURE__ */ (() =>
  z.object({
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(CHAT_LIMITS.pageMax).default(CHAT_LIMITS.pageDefault)
  })
)();
export const ConversationListSchema = z.object({
  conversations: z.array(ConversationSchema).max(CHAT_LIMITS.pageMax),
  nextCursor: z.string().max(200).nullable()
});

/** POST /v1/chat/conversations: tạo nhóm, hoặc tạo/lấy 1-1 theo quan hệ bạn bè */
const uniqueIds = (ids: string[]) => new Set(ids).size === ids.length;
export const GroupCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(CHAT_LIMITS.groupTitleMax),
    memberIds: z.array(Uuid).min(1).max(1000).refine(uniqueIds, 'Trùng thành viên')
  })
  .strict();
export const DmCreateSchema = z.object({ peerFriendshipId: Uuid }).strict();
export const ConversationCreateRequestSchema = z.union([GroupCreateSchema, DmCreateSchema]);

export const GroupMemberChangeSchema = z.object({ memberIds: z.array(Uuid).min(1).max(100).refine(uniqueIds, 'Trùng thành viên') }).strict();
export const GroupMemberParamsSchema = z.object({ id: Uuid, userId: Uuid });
export const GroupTitleRequestSchema = z.object({ title: z.string().trim().min(1).max(CHAT_LIMITS.groupTitleMax) }).strict();
export const GroupRoleRequestSchema = z.object({ role: z.enum(['admin', 'member']) }).strict();
export const GroupLeaveRequestSchema = z.object({ successorId: Uuid.optional() }).strict();

export const GroupMemberSchema = z.object({ id: Uuid, displayName: z.string().max(100), role: GroupRoleSchema, joinedAt: Iso });
export const GroupMembersResponseSchema = z.object({ members: z.array(GroupMemberSchema), nextCursor: z.string().max(200).nullable() });

/** GET /v1/chat/groups/:id/readers?seq= — "Đã xem bởi N" (nhóm lớn tải lười khi bấm) */
export const GroupReadersResponseSchema = z.object({
  count: z.number().int().nonnegative(),
  readers: z.array(z.object({ id: Uuid, displayName: z.string().max(100) })),
  nextCursor: z.string().max(200).nullable()
});

// ---------- Báo cáo ----------
export const REPORT_REASONS = ['spam', 'harassment', 'sexual', 'minor_safety', 'scam', 'other'] as const;
export const ReportReasonSchema = z.enum(REPORT_REASONS);
export const ReportStatusSchema = z.enum(['open', 'reviewing', 'actioned', 'dismissed']);
export const ReportActionSchema = z.enum(['dismiss', 'warn', 'restrict']);

export const REPORT_TARGET_TYPES = ['message', 'profile', 'group', 'call'] as const;
export const ReportTargetTypeSchema = z.enum(REPORT_TARGET_TYPES);
export type ReportTargetType = z.infer<typeof ReportTargetTypeSchema>;

export const PROFILE_REPORT_FIELDS = ['photo', 'display_name', 'handle'] as const;
export const ProfileReportFieldSchema = z.enum(PROFILE_REPORT_FIELDS);
export type ProfileReportField = z.infer<typeof ProfileReportFieldSchema>;

const reportNote = z.string().trim().max(CHAT_LIMITS.reportNoteMax).optional();

export const MessageReportCreateSchema = z
  .object({
    targetType: z.literal('message').optional(),
    conversationId: Uuid,
    messageId: Uuid.optional(),
    reportedUserId: Uuid,
    reason: ReportReasonSchema,
    note: reportNote
  })
  .strict();

export const ProfileReportCreateSchema = z
  .object({
    targetType: z.literal('profile'),
    reportedUserId: Uuid,
    targetField: ProfileReportFieldSchema.optional(),
    conversationId: Uuid.optional(),
    reason: ReportReasonSchema,
    note: reportNote
  })
  .strict();

export const GroupReportCreateSchema = z
  .object({
    targetType: z.literal('group'),
    conversationId: Uuid,
    reportedUserId: Uuid.optional(),
    reason: ReportReasonSchema,
    note: reportNote
  })
  .strict();

export const CallReportCreateSchema = z
  .object({
    targetType: z.literal('call'),
    callId: Uuid,
    reportedUserId: Uuid.optional(),
    reason: ReportReasonSchema,
    note: reportNote
  })
  .strict();

export const ReportCreateSchema = z.union([
  MessageReportCreateSchema,
  ProfileReportCreateSchema,
  GroupReportCreateSchema,
  CallReportCreateSchema
]);
export type ReportCreate = z.infer<typeof ReportCreateSchema>;

/** Bản chụp gọn thông tin công khai của đối tượng báo cáo (hồ sơ/nhóm/cuộc gọi); KHÔNG chứa email, ngày sinh hay tin nhắn riêng. */
export const ReportTargetInfoSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('profile'),
    field: ProfileReportFieldSchema.nullable(),
    displayName: z.string().max(100).nullable(),
    handle: z.string().max(32).nullable(),
    hasAvatar: z.boolean()
  }),
  z.object({
    kind: z.literal('group'),
    title: z.string().max(CHAT_LIMITS.groupTitleMax).nullable(),
    memberCount: z.number().int().nonnegative()
  }),
  z.object({
    kind: z.literal('call'),
    callKind: z.enum(['voice', 'video']),
    startedAt: Iso,
    endedAt: Iso.nullable(),
    endReason: z.string().max(32).nullable(),
    participantCount: z.number().int().nonnegative()
  })
]);
export type ReportTargetInfo = z.infer<typeof ReportTargetInfoSchema>;

/** Không cho biết gì về người bị báo cáo */
export const ReportCreateResponseSchema = z.object({ id: Uuid });

/**
 * GET /v1/chat/warnings — cảnh báo của chủ app gửi tới CHÍNH người dùng (báo cáo xử lý 'warn', 30 ngày gần nhất).
 * Chỉ có lý do + thời điểm: KHÔNG có người báo cáo, cuộc trò chuyện hay nội dung.
 */
export const ChatWarningSchema = z.object({ id: Uuid, reason: ReportReasonSchema, at: Iso });
export const ChatWarningsResponseSchema = z.object({ warnings: z.array(ChatWarningSchema).max(50) });
export type ChatWarningsResponse = z.infer<typeof ChatWarningsResponseSchema>;

// ---------- Thông báo đẩy ----------
export const PushConsentParamsSchema = z.object({ consentId: Uuid });
export const PushTokenSchema = z
  .object({
    optIn: z.literal(true),
    consentId: Uuid,
    token: z.string().min(20).max(4096),
    platform: z.literal('android'),
    appBuild: z.number().int().min(0).max(2 ** 31 - 1),
    locale: z.enum(['vi', 'en']),
    // Bản app tự vẽ thông báo cuộc gọi có nút Trả lời/Từ chối (nhận tin chỉ-dữ-liệu). APK cũ không gửi trường này ⇒ Gateway gửi
    // tin có khối `notification` để hệ thống tự vẽ (không nút, chạm thì mở app).
    callActions: z.boolean().optional()
  })
  .strict();
export type PushToken = z.infer<typeof PushTokenSchema>;
export const PushTokenParamsSchema = z.object({ token: z.string().min(20).max(4096) });

/** Danh sách cố định đường dẫn nội bộ mà thông báo đẩy hàng loạt được phép mở */
export const ANNOUNCEMENT_TARGET_PATHS = [
  '/',
  '/luyen-tap-chung',
  '/hoi-thoai',
  '/ban-be',
  '/ho-so',
  '/cai-dat/quyen-rieng-tu',
  '/gop-y'
] as const;
export const AnnouncementTargetPathSchema = z.enum(ANNOUNCEMENT_TARGET_PATHS);

/** Gói dữ liệu của thông báo đẩy (deep link becutit://chat/<cid>, becutit://call/<callId>, becutit://app<path>) */
export const PushPayloadSchema = z.object({
  // `call_end` = tin chỉ-dữ-liệu báo cuộc gọi đã kết thúc: app Android thu thông báo đang đổ chuông của `callId`
  // `announcement` = thông báo hàng loạt do chủ app soạn (chỉ gửi cho thiết bị tự bật riêng)
  type: z.enum(['msg', 'call', 'call_end', 'friend', 'feedback', 'announcement']),
  cid: Uuid.optional(),
  callId: Uuid.optional(),
  callKind: z.enum(['voice', 'video']).optional(),
  broadcastId: Uuid.optional(),
  path: AnnouncementTargetPathSchema.optional(),
  // KHÔNG đặt tên khóa là `from`, `message_type`, `google*`, `gcm*`: FCM giữ riêng và từ chối cả gói
  fromName: z.string().max(100).optional(),
  // Gắn riêng theo từng thiết bị ngay tại lớp gửi; máy chỉ hiển thị nếu mã khớp.
  consentId: Uuid.optional(),
  title: z.string().max(100).optional(),
  // Tin chỉ-dữ-liệu, app Android tự vẽ thông báo và hai nút cuộc gọi theo ngôn ngữ app.
  body: z.string().max(200).optional(),
  answerLabel: z.string().max(40).optional(),
  declineLabel: z.string().max(40).optional()
});

// ---------- Khung WebSocket ----------
/** Server → client (kiểm cả ở test hợp đồng lẫn khi Gateway phát) */
export const WsServerFrameSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('hello_ok'), serverTime: Iso, expSec: z.number().int().positive() }).strict(),
  z.object({ t: z.literal('auth_expiring'), inSec: z.number().int().nonnegative() }).strict(),
  z.object({ t: z.literal('msg'), message: MessageSchema }).strict(),
  z.object({ t: z.literal('recall'), cid: Uuid, messageId: Uuid, seq: z.number().int().positive() }).strict(),
  z.object({ t: z.literal('restore'), message: MessageSchema }).strict(),
  z.object({ t: z.literal('read'), cid: Uuid, userId: Uuid, seq: z.number().int().positive() }).strict(),
  z.object({ t: z.literal('typing'), cid: Uuid, userId: Uuid }).strict(),
  z.object({ t: z.literal('presence'), userId: Uuid, online: z.boolean() }).strict(),
  z
    .object({ t: z.literal('member'), cid: Uuid, userId: Uuid, change: z.enum(['added', 'removed', 'left', 'role']) })
    .strict(),
  z.object({ t: z.literal('conv'), cid: Uuid, change: z.enum(['created', 'title']) }).strict(),
  z.object({ t: z.literal('friend'), change: z.enum(['request', 'accepted']) }).strict(),
  ...CallServerFrameSchemas,
  z.object({ t: z.literal('error'), code: z.string().max(64), ref: z.string().max(64).optional() }).strict(),
  z.object({ t: z.literal('ping') }).strict()
]);
export type WsServerFrame = z.infer<typeof WsServerFrameSchema>;

const AccessToken = z.string().min(20).max(4096);
/** Khung ĐẦU TIÊN client gửi, trong 5 giây; token KHÔNG nằm trên URL */
export const WsHelloSchema = z
  .object({
    t: z.literal('hello'),
    v: z.literal(1),
    token: AccessToken,
    build: z.number().int().min(0).max(2 ** 31 - 1),
    device: Uuid
  })
  .strict();
export const WsAuthSchema = z.object({ t: z.literal('auth'), token: AccessToken }).strict();

/** Client → server. KHÔNG có khung gửi tin (gửi bằng REST). */
export const WsClientFrameSchema = z.discriminatedUnion('t', [
  WsHelloSchema,
  WsAuthSchema,
  z.object({ t: z.literal('typing'), cid: Uuid }).strict(),
  z.object({ t: z.literal('visibility'), foreground: z.boolean() }).strict(),
  ...CallClientFrameSchemas,
  z.object({ t: z.literal('pong') }).strict()
]);
export type WsClientFrame = z.infer<typeof WsClientFrameSchema>;

// ---------- Dự án 4 Task 3: chặn người dùng (PUT/DELETE /v1/chat/blocks/:userId) ----------
export const BlockUserParamsSchema = /* @__PURE__ */ z.object({ userId: UuidSchema });
/** `blocked` = trạng thái SAU lệnh (PUT => true, DELETE => false); cả hai idempotent */
export const BlockResponseSchema = z.object({ blocked: z.boolean() });
