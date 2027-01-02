import { z } from 'zod';
import { IsoDateTimeSchema, UuidSchema } from './wire-formats.js';
import { AuthRegisterRequestSchema, PASSWORD_MAX, USERNAME_MAX } from './account.js';
import {
  FEEDBACK_LIMITS,
  FeedbackContextSchema,
  FeedbackFileTypeSchema,
  FeedbackKindSchema,
  FeedbackMediaSchema,
  FeedbackStatusSchema,
  MyFeedbackSchema
} from './feedback.js';
import {
  CHAT_LIMITS,
  ProfileReportFieldSchema,
  ReportActionSchema,
  ReportReasonSchema,
  ReportStatusSchema,
  ReportTargetInfoSchema,
  ReportTargetTypeSchema
} from './chat-social.js';
import { AppVersionNotesSchema, GatewayAppChannelSchema, MAINTENANCE_MESSAGE_MAX } from './appVersion.js';
import { AdminProfileNoticeSchema } from './profileNotice.js';

/**
 * Dự án 5a — Trang quản trị `/admin/v1` (spec §5.4–5.6). KHÔNG dùng Bearer của app: access JWT `typ:'admin'`
 * (ký bằng ADMIN_JWT_SECRET, 10 phút, chỉ giữ trong bộ nhớ trang quản trị), refresh là cookie HttpOnly.
 * Đăng nhập: mật khẩu → vé (5 phút) → mã 6 số (hoặc mã dự phòng) → phiên. Chưa đăng ký mã 6 số thì đi đường `enroll`.
 */

/** Mã lỗi máy đọc được của `/admin/v1` */
export const AdminErrorCode = {
  /** 404: ADMIN_API_ENABLED=false */
  adminDisabled: 'admin_disabled',
  /** 401: sai tên/mật khẩu HOẶC không có vai trò — MỘT mã, thân lỗi giống hệt (không lộ tên nào có quyền) */
  invalidCredentials: 'invalid_credentials',
  /** 401: mã 6 số/mã dự phòng sai hoặc đã dùng */
  totpInvalid: 'totp_invalid',
  /** 401: thao tác cần mã 6 số (vé chưa qua bước mã) */
  totpRequired: 'totp_required',
  /** 401: phiên hết hạn (rảnh 30 phút / quá 12 giờ / bị thu hồi) */
  sessionExpired: 'session_expired',
  /** 401: vé đăng nhập (5 phút) sai, hết hạn hoặc không còn khớp trạng thái trong DB */
  ticketInvalid: 'ticket_invalid',
  /** 401: access token thiếu/sai/hết hạn (client thử refresh một lần) */
  invalidToken: 'invalid_token',
  /** 403: sai bước (vd. enroll khi đã đăng ký mã 6 số) hoặc thiếu vai trò */
  forbidden: 'forbidden',
  /** 429: quá 5 lần sai / 15 phút (theo IP hoặc theo tên) */
  rateLimited: 'rate_limited'
} as const;
export type AdminErrorCodeValue = (typeof AdminErrorCode)[keyof typeof AdminErrorCode];

const IsoDate = IsoDateTimeSchema;
/** Vé là JWT ký (~350 ký tự): trần 512 để chừa chỗ */
const Ticket = z.string().min(16).max(512);

// ---------- Đăng nhập ----------

/** Không áp luật độ mạnh mật khẩu khi ĐĂNG NHẬP (chỉ chặn đầu vào quá dài) */
export const AdminLoginRequestSchema = z
  .object({ username: z.string().min(1).max(USERNAME_MAX), password: z.string().min(1).max(PASSWORD_MAX) })
  .strict();
export type AdminLoginRequest = z.infer<typeof AdminLoginRequestSchema>;

/** `next`: 'totp' = đã đăng ký mã 6 số; 'enroll' = chưa (lần đầu sau khi được cấp quyền) */
export const AdminLoginResponseSchema = z.object({ ticket: Ticket, next: z.enum(['totp', 'enroll']) });
export type AdminLoginResponse = z.infer<typeof AdminLoginResponseSchema>;

/** `POST /admin/v1/auth/totp/enroll` — chỉ khi next='enroll' */
/** Mã mời do `admin:grant` / `admin:reset-totp` in ra: 3 nhóm 5 ký tự (chữ thường + số), gõ HOA vẫn nhận */
export const AdminInviteCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]{5}-[a-z0-9]{5}-[a-z0-9]{5}$/);
export const AdminEnrollRequestSchema = z.object({ ticket: Ticket, inviteCode: AdminInviteCodeSchema }).strict();
export const AdminEnrollResponseSchema = z.object({
  otpauthUrl: z.string().startsWith('otpauth://'),
  /** chuỗi bí mật để nhập tay (base32) */
  secret: z.string().min(8).max(128)
});
export type AdminEnrollResponse = z.infer<typeof AdminEnrollResponseSchema>;

export const TotpCodeSchema = z.string().regex(/^\d{6}$/);
/** 10 mã dự phòng dùng một lần, dạng `xxxxx-xxxxx` (chữ thường + số); gõ HOA vẫn nhận */
export const ADMIN_BACKUP_CODE_COUNT = 10;
export const AdminBackupCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]{5}-[a-z0-9]{5}$/);

/** `POST /admin/v1/auth/totp/confirm` — xác nhận lần đầu bằng mã 6 số, tạo phiên + trả 10 mã dự phòng */
export const AdminTotpConfirmSchema = z.object({ ticket: Ticket, code: TotpCodeSchema }).strict();

export const AdminSessionSchema = z.object({
  accessToken: z.string().min(1),
  /** giây (600 = 10 phút) */
  expiresIn: z.number().int().positive()
});
export type AdminSession = z.infer<typeof AdminSessionSchema>;

export const AdminTotpConfirmResponseSchema = AdminSessionSchema.extend({
  backupCodes: z.array(AdminBackupCodeSchema).length(ADMIN_BACKUP_CODE_COUNT)
});
export type AdminTotpConfirmResponse = z.infer<typeof AdminTotpConfirmResponseSchema>;

/** `POST /admin/v1/auth/totp` — ĐÚNG MỘT trong `code` hoặc `backupCode` */
export const AdminTotpRequestSchema = z
  .object({ ticket: Ticket, code: TotpCodeSchema.optional(), backupCode: AdminBackupCodeSchema.optional() })
  .strict()
  .refine((v) => (v.code === undefined) !== (v.backupCode === undefined), { message: 'Cần đúng một trong code hoặc backupCode' });
export type AdminTotpRequest = z.infer<typeof AdminTotpRequestSchema>;

/** Vai trò nhân sự (spec §5.4; 5a chỉ dùng 'owner') */
export const StaffRoleSchema = z.enum(['owner', 'editor', 'reviewer', 'support']);
export type StaffRoleValue = z.infer<typeof StaffRoleSchema>;

/** `GET /admin/v1/session` — ai đang đăng nhập + vai trò hiện tại (đọc DB mỗi lần, không cache); trang quản trị dùng sau khi refresh */
export const AdminSessionInfoSchema = z.object({
  userIdShort: z.string().min(1).max(16),
  roles: z.array(StaffRoleSchema).min(1)
});
export type AdminSessionInfo = z.infer<typeof AdminSessionInfoSchema>;

// ---------- Hàng chờ ----------

/** 'feedback' (5a) và 'chat_report' (dự án 4, Task 17: báo cáo tin nhắn/người dùng) */
export const QueueTypeSchema = z.enum(['feedback', 'chat_report']);
export const QUEUE_PAGE = { default: 30, max: 100 } as const;
export const QueueQuerySchema = z
  .object({
    type: QueueTypeSchema.default('feedback'),
    /** feedback: received|reading|done; chat_report: open|reviewing|actioned|dismissed (route kiểm theo `type`) */
    status: z.union([FeedbackStatusSchema, ReportStatusSchema]).optional(),
    kind: FeedbackKindSchema.optional(),
    /** chỉ dùng cho chat_report: lọc theo loại đối tượng */
    targetType: ReportTargetTypeSchema.optional(),
    /** con trỏ mờ do server cấp */
    cursor: z.string().min(1).max(256).optional(),
    limit: z.coerce.number<number | string>().int().min(1).max(QUEUE_PAGE.max).default(QUEUE_PAGE.default)
  })
  .strict();
export type QueueQuery = z.infer<typeof QueueQuerySchema>;

export const QueueItemSchema = z.object({
  type: z.literal('feedback'),
  id: UuidSchema,
  kind: FeedbackKindSchema,
  /** đoạn đầu nội dung */
  excerpt: z.string().max(120),
  status: FeedbackStatusSchema,
  appVersion: z.string(),
  route: z.string(),
  fileCount: z.number().int().min(0),
  createdAt: IsoDate,
  /** chủ tài khoản đã bấm xóa (30 ngày chờ) */
  accountPendingDeletion: z.boolean()
});
export type QueueItem = z.infer<typeof QueueItemSchema>;

export const QueueResponseSchema = z.object({
  items: z.array(QueueItemSchema),
  nextCursor: z.string().nullable(),
  /** số góp ý chưa 'done' (cho nhãn "chưa xử lý") */
  pendingCount: z.number().int().min(0)
});
export type QueueResponse = z.infer<typeof QueueResponseSchema>;

// ---------- Hàng chờ báo cáo chat (dự án 4, Task 17) ----------

/** Mục hàng chờ báo cáo: KHÔNG có nội dung tin (chỉ xem trong chi tiết, có ghi nhật ký) và không có email */
export const ChatReportQueueItemSchema = z.object({
  type: z.literal('chat_report'),
  id: UuidSchema,
  targetType: ReportTargetTypeSchema.default('message'),
  targetField: ProfileReportFieldSchema.nullable().optional(),
  reason: ReportReasonSchema,
  status: ReportStatusSchema,
  reportedUserIdShort: z.string().min(1).max(16).nullable(),
  messageCount: z.number().int().min(0).max(CHAT_LIMITS.snapshotMax),
  fileCount: z.number().int().min(0),
  createdAt: IsoDate
});
export type ChatReportQueueItem = z.infer<typeof ChatReportQueueItemSchema>;
export const ChatReportQueueResponseSchema = z.object({
  items: z.array(ChatReportQueueItemSchema),
  nextCursor: z.string().nullable(),
  /** số báo cáo chưa xử lý (open + reviewing) */
  pendingCount: z.number().int().min(0)
});
export type ChatReportQueueResponse = z.infer<typeof ChatReportQueueResponseSchema>;

/** Một tin trong snapshot (chụp lúc báo cáo; thu hồi/xóa sau đó KHÔNG làm mất) */
export const ChatReportSnapshotItemSchema = z.object({
  seq: z.number().int().positive(),
  senderIdShort: z.string().max(16).nullable(),
  /** tin bị báo cáo */
  target: z.boolean(),
  /** tin của người bị báo cáo */
  fromReported: z.boolean(),
  kind: z.enum(['text', 'image', 'voice', 'system']),
  body: z.string().max(CHAT_LIMITS.bodyMax).nullable(),
  createdAt: IsoDate,
  /** tin đã thu hồi/xóa tài khoản TRƯỚC khi báo cáo (nội dung không có trong snapshot) */
  deleted: z.boolean(),
  attachment: z
    .object({
      id: UuidSchema,
      media: z.enum(['image', 'voice']),
      contentType: z.string().max(60),
      durationMs: z.number().int().min(0).nullable(),
      /** tệp đã bị dọn (nhóm giải tán sau khi đóng báo cáo...) */
      purged: z.boolean()
    })
    .nullable()
});
export type ChatReportSnapshotItem = z.infer<typeof ChatReportSnapshotItemSchema>;

export const AdminChatReportDetailSchema = z.object({
  id: UuidSchema,
  targetType: ReportTargetTypeSchema.default('message'),
  targetField: ProfileReportFieldSchema.nullable().optional(),
  callIdShort: z.string().max(16).nullable().optional(),
  targetInfo: ReportTargetInfoSchema.nullable().optional(),
  reason: ReportReasonSchema,
  note: z.string().max(CHAT_LIMITS.reportNoteMax).nullable(),
  status: ReportStatusSchema,
  action: ReportActionSchema.nullable(),
  createdAt: IsoDate,
  resolvedAt: IsoDate.nullable(),
  reporterIdShort: z.string().max(16).nullable(),
  reportedUserIdShort: z.string().max(16).nullable(),
  reportedRestricted: z.boolean(),
  conversationKind: z.enum(['dm', 'group']).nullable(),
  canDeleteMessage: z.boolean().optional(),
  /** chỉ ≤ 30 tin trong snapshot — KHÔNG có đường xem cuộc trò chuyện ngoài snapshot */
  snapshot: z.array(ChatReportSnapshotItemSchema).max(CHAT_LIMITS.snapshotMax)
});
export type AdminChatReportDetail = z.infer<typeof AdminChatReportDetailSchema>;

/** `POST /admin/v1/chat/reports/:id/resolve`. `restrict`: `until` vắng/null = vĩnh viễn (UI buộc người xử lý chọn thời hạn rõ) */
export const ChatReportResolveRequestSchema = z
  .object({
    action: ReportActionSchema,
    note: z.string().trim().max(CHAT_LIMITS.reportNoteMax).optional(),
    until: IsoDateTimeSchema.nullable().optional()
  })
  .strict()
  .refine((v) => v.action === 'restrict' || v.until === undefined || v.until === null, { message: 'until chỉ dùng cho restrict', path: ['until'] });
export type ChatReportResolveRequest = z.infer<typeof ChatReportResolveRequestSchema>;

/** `POST /admin/v1/chat/users/:userId/lift` (không thân): số khóa đã gỡ */
export const ChatLiftResponseSchema = z.object({ lifted: z.number().int().min(0) });

export const AdminUserCreateSchema = AuthRegisterRequestSchema.strict();
export const AdminUserCreateResultSchema = z.object({ id: UuidSchema, backupCode: z.string() }).strict();
export const AdminUserDeleteSchema = z.object({ code: TotpCodeSchema }).strict();

export const AdminChatGroupsQuerySchema = z.object({
  cursor: z.string().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30)
}).strict();
export const AdminChatGroupsSchema = z.object({
  items: z.array(z.object({ id: UuidSchema, title: z.string().nullable(), memberCount: z.number().int().min(0) }).strict()),
  nextCursor: z.string().nullable()
}).strict();
export const AdminChatGroupRenameSchema = z.object({
  title: z.string().trim().min(1).max(CHAT_LIMITS.groupTitleMax)
}).strict();
export const AdminChatReportDeleteMessageResultSchema = z.object({ deleted: z.boolean() }).strict();

// ---------- Số liệu vận hành ----------

const Count = z.number().int().min(0);
export const AdminFeatureKeySchema = z.enum([
  'chat', 'liveCall', 'privateEvents', 'friendChallenges', 'diligence', 'push',
  'tutor', 'stt', 'tts', 'vision', 'aiImport', 'privateEventSharing',
  'tutorCards', 'tutorQuiz', 'tutorQuickReplies', 'messagePush', 'callPush',
  'broadcastPush', 'friendCalls', 'chatImages', 'chatVoice', 'googleSignIn',
  'liveVideo', 'friendVoiceCalls', 'friendVideoCalls', 'visionCamera', 'visionChatImage',
  'friendSuggestions', 'friendSearch', 'passwordRegistration'
]);
export type AdminFeatureKey = z.infer<typeof AdminFeatureKeySchema>;

const RuntimeLimitsSchema = z.object({
  GLOBAL_MAX_TURNS_PER_DAY: Count,
  GLOBAL_MAX_LLM_TOKENS_PER_DAY: Count,
  GLOBAL_MAX_STT_SECONDS_PER_DAY: Count,
  GLOBAL_MAX_VISION_PER_DAY: Count,
  GLOBAL_MAX_LIVE_SECONDS_PER_DAY: Count,
  LIVE_MAX_CALL_SECONDS: Count,
  LIVE_MAX_SECONDS_PER_DAY: Count
}).strict();
const PositiveLimit = z.number().int().min(1);
// Sàn cố định theo hằng số client đã cài (mfe-social + mobile Android/iOS).
const ChatImageBytesLimit = z.number().int().min(CHAT_LIMITS.imageBytes);
const ChatVoiceBytesLimit = z.number().int().min(CHAT_LIMITS.voiceBytes);
const ChatVoiceMsLimit = z.number().int().min(CHAT_LIMITS.voiceMs);
const ChatPageMaxLimit = z.number().int().min(CHAT_LIMITS.pageDefault);
const ChatReportNoteMaxLimit = z.number().int().min(CHAT_LIMITS.reportNoteMax);
const AdditionalRuntimeLimitsSchema = z.object({
  MAX_VISION_PER_DAY: Count,
  MAX_FRIENDS: PositiveLimit,
  INVITE_TTL_HOURS: PositiveLimit,
  FEEDBACK_PER_DAY: Count,
  FRIEND_SEARCHES_PER_DAY: Count,
  CHAT_BODY_MAX: PositiveLimit,
  CHAT_PER_CONV_PER_10S: Count,
  CHAT_PER_USER_PER_MIN: Count,
  CHAT_PER_USER_PER_DAY: Count,
  CHAT_IMAGES_PER_DAY: Count,
  CHAT_VOICE_PER_DAY: Count,
  CHAT_GROUPS_PER_DAY: Count,
  CHAT_FRIEND_REQUESTS_PER_DAY: Count,
  CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR: PositiveLimit,
  CHAT_REPORTS_PER_DAY: PositiveLimit,
  CHAT_IMAGE_BYTES: ChatImageBytesLimit,
  CHAT_VOICE_BYTES: ChatVoiceBytesLimit,
  CHAT_VOICE_MS: ChatVoiceMsLimit,
  CHAT_PAGE_MAX: ChatPageMaxLimit,
  CHAT_GROUP_TITLE_MAX: PositiveLimit,
  CHAT_REPORT_NOTE_MAX: ChatReportNoteMaxLimit,
  LIVE_MAX_SESSIONS_PER_DAY: Count,
  MAX_CHAT_TURNS_PER_DAY: Count,
  MAX_LLM_TOKENS_PER_DAY: Count,
  MAX_STT_SECONDS_PER_DAY: Count,
  MAX_TTS_CHARS_PER_DAY: Count,
  GUEST_QUOTA_FACTOR: z.number().min(0).max(1),
  MAIL_DAILY_CAP: Count,
  MAIL_USER_DAILY_CAP: Count,
  CALL_MAX_PARTICIPANTS: z.number().int().min(2).max(6),
  BROADCAST_MAX_PER_DAY: Count,
  GROUP_SOFT_CAP: z.number().int().min(1),
  CHAT_RATE_LIMIT_PER_MINUTE: z.number().int().min(1),
  FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: z.number().int().min(1),
  FEEDBACK_IP_PER_HOUR: z.number().int().min(1),
  MAIL_RESET_RESERVE_RATIO: z.number().min(0).max(0.9),
  AUTH_RATE_LIMIT_PER_MINUTE: z.number().int().min(10)
});
const AllRuntimeLimitsSchema = RuntimeLimitsSchema.merge(AdditionalRuntimeLimitsSchema);
export const AdminRuntimeLimitKeySchema = AllRuntimeLimitsSchema.keyof();
export type AdminRuntimeLimitKey = z.infer<typeof AdminRuntimeLimitKeySchema>;
export const ADMIN_RUNTIME_LIMIT_FLOORS = {
  MAX_FRIENDS: 1,
  INVITE_TTL_HOURS: 1,
  CHAT_BODY_MAX: 1,
  CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR: 1,
  CHAT_REPORTS_PER_DAY: 1,
  CHAT_IMAGE_BYTES: CHAT_LIMITS.imageBytes,
  CHAT_VOICE_BYTES: CHAT_LIMITS.voiceBytes,
  CHAT_VOICE_MS: CHAT_LIMITS.voiceMs,
  CHAT_PAGE_MAX: CHAT_LIMITS.pageDefault,
  CHAT_GROUP_TITLE_MAX: 1,
  CHAT_REPORT_NOTE_MAX: CHAT_LIMITS.reportNoteMax,
  CALL_MAX_PARTICIPANTS: 2,
  GROUP_SOFT_CAP: 1,
  CHAT_RATE_LIMIT_PER_MINUTE: 1,
  FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: 1,
  FEEDBACK_IP_PER_HOUR: 1,
  AUTH_RATE_LIMIT_PER_MINUTE: 10
} as const satisfies Partial<Record<AdminRuntimeLimitKey, number>>;

const FeaturesSchema = z.object({
  chat: z.boolean(), liveCall: z.boolean(), privateEvents: z.boolean(),
  friendChallenges: z.boolean(), diligence: z.boolean(), push: z.boolean(),
  tutor: z.boolean(), stt: z.boolean(), tts: z.boolean(),
  vision: z.boolean(), aiImport: z.boolean(), privateEventSharing: z.boolean()
}).strict();
const AdditionalFeaturesSchema = z.object({
  tutorCards: z.boolean(),
  tutorQuiz: z.boolean(),
  tutorQuickReplies: z.boolean(),
  messagePush: z.boolean(),
  callPush: z.boolean(),
  broadcastPush: z.boolean(),
  friendCalls: z.boolean(),
  chatImages: z.boolean(),
  chatVoice: z.boolean(),
  googleSignIn: z.boolean(),
  liveVideo: z.boolean(),
  friendVoiceCalls: z.boolean(),
  friendVideoCalls: z.boolean(),
  visionCamera: z.boolean(),
  visionChatImage: z.boolean(),
  friendSuggestions: z.boolean(), friendSearch: z.boolean(),
  passwordRegistration: z.boolean()
});
const AllFeaturesSchema = FeaturesSchema.merge(AdditionalFeaturesSchema);
// Gateway cũ không gửi các trường mới. UI chỉ cho sửa những trường Gateway thực sự trả về.
const RuntimeValuesSchema = FeaturesSchema.merge(RuntimeLimitsSchema)
  .merge(AdditionalFeaturesSchema.partial()).merge(AdditionalRuntimeLimitsSchema.partial());
const Off = z.literal(false);

const AppVersionNotesOverrideSchema = AppVersionNotesSchema.extend({
  vi: z.string().trim().min(1).max(280),
  en: z.string().trim().min(1).max(280)
}).strict();
const AppVersionChannelStateSchema = z.object({
  latestBuild: Count,
  latestVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  minBuild: Count,
  notes: AppVersionNotesSchema.nullable()
}).strict();
const AppVersionChannelOverrideSchema = z.object({
  minBuild: Count.optional(),
  notes: AppVersionNotesOverrideSchema.optional()
}).strict();
const AppVersionChannelUpdateSchema = z.object({
  minBuild: Count.nullish(),
  notes: AppVersionNotesOverrideSchema.nullish()
}).strict();
const AppVersionsChannelsStateSchema = z.object({
  web: AppVersionChannelStateSchema,
  play: AppVersionChannelStateSchema,
  apk: AppVersionChannelStateSchema,
  rn: AppVersionChannelStateSchema.optional()
}).strict();
export const AppVersionsOverridesSchema = z.object({
  web: AppVersionChannelOverrideSchema.optional(),
  play: AppVersionChannelOverrideSchema.optional(),
  apk: AppVersionChannelOverrideSchema.optional(),
  rn: AppVersionChannelOverrideSchema.optional()
}).strict();
export const AppVersionsAdminSchema = z.object({
  file: AppVersionsChannelsStateSchema,
  effective: AppVersionsChannelsStateSchema,
  overrides: AppVersionsOverridesSchema
}).strict();
export const AppVersionsUpdateSchema = z.object({
  web: AppVersionChannelUpdateSchema.optional(),
  play: AppVersionChannelUpdateSchema.optional(),
  apk: AppVersionChannelUpdateSchema.optional(),
  rn: AppVersionChannelUpdateSchema.optional()
}).strict().refine((v) => Object.keys(v).length > 0 && Object.values(v).some((ch) => ch !== undefined && Object.keys(ch).length > 0));
export type AppVersionsAdmin = z.infer<typeof AppVersionsAdminSchema>;
export type AppVersionsOverrides = z.infer<typeof AppVersionsOverridesSchema>;
export type AppVersionsUpdate = z.infer<typeof AppVersionsUpdateSchema>;

/** Thông báo bảo trì do chủ app đặt (chữ thuần vi/en, giới hạn độ dài, khoảng thời gian có múi giờ). */
export const AdminMaintenanceSchema = z
  .object({
    enabled: z.boolean(),
    vi: z.string().trim().min(1).max(MAINTENANCE_MESSAGE_MAX),
    en: z.string().trim().min(1).max(MAINTENANCE_MESSAGE_MAX),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true })
  })
  .strict()
  .refine((m) => Date.parse(m.startsAt) < Date.parse(m.endsAt), {
    message: 'endsAt phải sau startsAt',
    path: ['endsAt']
  });
export type AdminMaintenance = z.infer<typeof AdminMaintenanceSchema>;

const OverridesSchema = AllRuntimeLimitsSchema.extend({
  chat: Off, liveCall: Off, privateEvents: Off, friendChallenges: Off, diligence: Off, push: Off,
  tutor: Off, stt: Off, tts: Off, vision: Off, aiImport: Off, privateEventSharing: Off,
  tutorCards: Off, tutorQuiz: Off, tutorQuickReplies: Off,
  messagePush: Off, callPush: Off, broadcastPush: Off, friendCalls: Off,
  chatImages: Off, chatVoice: Off, googleSignIn: Off,
  liveVideo: Off, friendVoiceCalls: Off, friendVideoCalls: Off,
  visionCamera: Off, visionChatImage: Off, friendSuggestions: Off, friendSearch: Off, passwordRegistration: Off,
  appVersions: AppVersionsOverridesSchema,
  maintenance: AdminMaintenanceSchema
}).partial().strip();

/** PUT applies only the supplied keys. Null removes the override and restores the environment/file default. */
export const AdminSettingsUpdateSchema = z.object({
  chat: Off.nullish(), liveCall: Off.nullish(), privateEvents: Off.nullish(),
  friendChallenges: Off.nullish(), diligence: Off.nullish(), push: Off.nullish(),
  tutor: Off.nullish(), stt: Off.nullish(), tts: Off.nullish(),
  vision: Off.nullish(), aiImport: Off.nullish(), privateEventSharing: Off.nullish(),
  GLOBAL_MAX_TURNS_PER_DAY: Count.nullish(),
  GLOBAL_MAX_LLM_TOKENS_PER_DAY: Count.nullish(),
  GLOBAL_MAX_STT_SECONDS_PER_DAY: Count.nullish(),
  GLOBAL_MAX_VISION_PER_DAY: Count.nullish(),
  GLOBAL_MAX_LIVE_SECONDS_PER_DAY: Count.nullish(),
  LIVE_MAX_CALL_SECONDS: Count.nullish(),
  LIVE_MAX_SECONDS_PER_DAY: Count.nullish(),
  tutorCards: Off.nullish(), tutorQuiz: Off.nullish(), tutorQuickReplies: Off.nullish(),
  messagePush: Off.nullish(), callPush: Off.nullish(), broadcastPush: Off.nullish(), friendCalls: Off.nullish(),
  chatImages: Off.nullish(), chatVoice: Off.nullish(), googleSignIn: Off.nullish(),
  liveVideo: Off.nullish(), friendVoiceCalls: Off.nullish(), friendVideoCalls: Off.nullish(),
  visionCamera: Off.nullish(), visionChatImage: Off.nullish(), friendSuggestions: Off.nullish(), friendSearch: Off.nullish(),
  passwordRegistration: Off.nullish(),
  MAX_VISION_PER_DAY: Count.nullish(),
  MAX_FRIENDS: PositiveLimit.nullish(),
  INVITE_TTL_HOURS: PositiveLimit.nullish(),
  FEEDBACK_PER_DAY: Count.nullish(),
  FRIEND_SEARCHES_PER_DAY: Count.nullish(),
  CHAT_BODY_MAX: PositiveLimit.nullish(),
  CHAT_PER_CONV_PER_10S: Count.nullish(),
  CHAT_PER_USER_PER_MIN: Count.nullish(),
  CHAT_PER_USER_PER_DAY: Count.nullish(),
  CHAT_IMAGES_PER_DAY: Count.nullish(),
  CHAT_VOICE_PER_DAY: Count.nullish(),
  CHAT_GROUPS_PER_DAY: Count.nullish(),
  CHAT_FRIEND_REQUESTS_PER_DAY: Count.nullish(),
  CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR: PositiveLimit.nullish(),
  CHAT_REPORTS_PER_DAY: PositiveLimit.nullish(),
  CHAT_IMAGE_BYTES: ChatImageBytesLimit.nullish(),
  CHAT_VOICE_BYTES: ChatVoiceBytesLimit.nullish(),
  CHAT_VOICE_MS: ChatVoiceMsLimit.nullish(),
  CHAT_PAGE_MAX: ChatPageMaxLimit.nullish(),
  CHAT_GROUP_TITLE_MAX: PositiveLimit.nullish(),
  CHAT_REPORT_NOTE_MAX: ChatReportNoteMaxLimit.nullish(),
  LIVE_MAX_SESSIONS_PER_DAY: Count.nullish(),
  MAX_CHAT_TURNS_PER_DAY: Count.nullish(),
  MAX_LLM_TOKENS_PER_DAY: Count.nullish(),
  MAX_STT_SECONDS_PER_DAY: Count.nullish(),
  MAX_TTS_CHARS_PER_DAY: Count.nullish(),
  GUEST_QUOTA_FACTOR: z.number().min(0).max(1).nullish(),
  MAIL_DAILY_CAP: Count.nullish(),
  MAIL_USER_DAILY_CAP: Count.nullish(),
  CALL_MAX_PARTICIPANTS: z.number().int().min(2).max(6).nullish(),
  BROADCAST_MAX_PER_DAY: Count.nullish(),
  GROUP_SOFT_CAP: z.number().int().min(1).nullish(),
  CHAT_RATE_LIMIT_PER_MINUTE: z.number().int().min(1).nullish(),
  FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: z.number().int().min(1).nullish(),
  FEEDBACK_IP_PER_HOUR: z.number().int().min(1).nullish(),
  MAIL_RESET_RESERVE_RATIO: z.number().min(0).max(0.9).nullish(),
  AUTH_RATE_LIMIT_PER_MINUTE: z.number().int().min(10).nullish(),
  appVersions: AppVersionsUpdateSchema.optional(),
  maintenance: AdminMaintenanceSchema.nullish()
}).strict().refine((body) => Object.keys(body).length > 0);
export const AdminSettingsSchema = z.object({
  ceilings: RuntimeValuesSchema,
  effective: RuntimeValuesSchema,
  overrides: OverridesSchema,
  appVersions: AppVersionsAdminSchema,
  // Read-only startup configuration, not a live health check or feature permission.
  // Extra booleans are optional so an older Gateway remains honestly unreported.
  providers: z.object({
    mailConfigured: z.boolean(), googleConfigured: z.boolean(),
    tutorConfigured: z.boolean().optional(), visionConfigured: z.boolean().optional(),
    sttConfigured: z.boolean().optional(), sttConsent4Configured: z.boolean().optional(),
    learnerTtsConfigured: z.boolean().optional(), contentTtsConfigured: z.boolean().optional(),
    liveConfigured: z.boolean().optional(), pushConfigured: z.boolean().optional(),
    turnConfigured: z.boolean().optional(), aiImportConfigured: z.boolean().optional()
  }).optional()
});
export type AdminSettings = z.infer<typeof AdminSettingsSchema>;
export type AdminSettingsUpdate = z.infer<typeof AdminSettingsUpdateSchema>;
/** App mà máy người học đang dùng, theo header lúc cấp phiên. `unknown` = bản app cũ không gửi hoặc phiên có từ trước khi đo */
export const AdminAppClientSchema = z.object({
  channel: z.enum([...GatewayAppChannelSchema.options, 'unknown']),
  build: Count.nullable()
});
export type AdminAppClient = z.infer<typeof AdminAppClientSchema>;
const ContentStatusCountsSchema = z.object({
  draft: Count,
  in_review: Count,
  approved: Count,
  rejected: Count,
  superseded: Count
});
/** `GET /admin/v1/metrics` (chỉ chủ app): CHỈ số đếm gộp toàn app, không định danh và không nội dung của người học */
export const AdminMetricsSchema = z.object({
  generatedAt: IsoDate,
  users: z.object({ total: Count, guests: Count, new7d: Count, locked: Count, pendingDeletion: Count, activeToday: Count, active7d: Count }),
  /** Lượt dùng AI toàn app theo năng lực (đơn vị như `ai_global_usage`: lượt, token, giây, ảnh, thư) */
  ai: z.array(z.object({
    capability: z.string(),
    today: Count,
    last7d: Count,
    /** Hạn mức toàn app đang áp dụng cho năng lực này; null khi năng lực không có trần theo ngày */
    dailyLimit: Count.nullable().optional(),
    /** Tỉ lệ dùng trong ngày so với hạn mức (%); null khi không có hạn mức dương */
    todayPct: z.number().min(0).nullable().optional()
  })),
  social: z.object({
    friendships: Count,
    messages7d: Count,
    calls7d: Count,
    relaySeconds7d: Count,
    openChatReports: Count,
    activeRestrictions: Count,
    activeChatGroups: Count.optional(),
    chatBlocks: Count.optional()
  }),
  openFeedback: Count,
  feedbackHandled: z.object({ last7d: Count, last30d: Count }).optional(),
  messagesByKind7d: z.object({ dm: Count, group: Count }).optional(),
  ttsQuota: z.object({
    accountLimit: Count,
    guestLimit: Count,
    highestAccountUse: Count,
    highestGuestUse: Count
  }).optional(),
  pushDevices: Count,
  /** Số phiên còn sống có hoạt động trong 30 ngày, theo kênh và bản dựng. Gateway cũ không gửi */
  appClients30d: z.array(AdminAppClientSchema.extend({ sessions: Count })).optional(),
  storage: z.object({
    feedbackFiles: Count,
    feedbackBytes: Count,
    chatFiles: Count,
    chatBytes: Count,
    audioAssets: Count,
    pendingBlobDeletions: Count
  }),
  content: z.object({
    latestReleaseVersion: Count.nullable(),
    entries: ContentStatusCountsSchema.extend({ deprecated: Count }),
    audio: ContentStatusCountsSchema.extend({ needsHuman: Count }),
    jobs: z.object({
      queued: Count,
      running: Count,
      ready: Count,
      failed: Count,
      accepted: Count
    })
  }),
  features: z.array(z.object({ key: AdminFeatureKeySchema, on: z.boolean() }))
});
export type AdminMetrics = z.infer<typeof AdminMetricsSchema>;

// ---------- Chi tiết + xử lý ----------

/** Chi tiết (quản trị): như MyFeedback nhưng thêm ngữ cảnh, tệp có id để xin URL ký; KHÔNG email, chỉ mã người dùng rút gọn */
export const AdminFeedbackDetailSchema = MyFeedbackSchema.omit({ files: true, unread: true }).extend({
  context: FeedbackContextSchema,
  /** App đã gửi góp ý, máy chủ ghi theo header; null = app cũ không gửi. Gateway cũ không có trường này */
  appChannel: GatewayAppChannelSchema.nullable().optional(),
  userIdShort: z.string().min(1).max(16),
  accountPendingDeletion: z.boolean(),
  doneAt: IsoDate.nullable(),
  files: z.array(
    z.object({
      id: UuidSchema,
      media: FeedbackMediaSchema,
      contentType: FeedbackFileTypeSchema,
      bytes: z.number().int().min(0),
      durationMs: z.number().int().min(0).nullable(),
      purged: z.boolean()
    })
  )
});
export type AdminFeedbackDetail = z.infer<typeof AdminFeedbackDetailSchema>;

/** `POST /admin/v1/feedback/:id/status` */
export const AdminStatusRequestSchema = z
  .object({ status: FeedbackStatusSchema, message: z.string().trim().min(1).max(FEEDBACK_LIMITS.replyMax).optional() })
  .strict();
export type AdminStatusRequest = z.infer<typeof AdminStatusRequestSchema>;

/** `GET /admin/v1/feedback/:id/files/:fileId/url` — URL ký HMAC sống 5 phút */
export const SignedUrlSchema = z.object({ url: z.string().min(1), expiresAt: IsoDate });
export type SignedUrl = z.infer<typeof SignedUrlSchema>;
export const SIGNED_URL_TTL_SECONDS = 300;

/** `DELETE /admin/v1/feedback/:id` (chỉ owner) — xóa góp ý kèm lịch sử và đưa tệp đính kèm vào hàng dọn */
export const AdminFeedbackDeleteResultSchema = z.object({
  id: UuidSchema,
  deleted: z.literal(true),
  filesQueued: z.number().int().min(0)
}).strict();
export type AdminFeedbackDeleteResult = z.infer<typeof AdminFeedbackDeleteResultSchema>;

// ---------- Tài khoản người học (S4.2) ----------

export const USER_LOCK_REASON = { min: 3, max: 500 } as const;
export const UserStatusSchema = z.enum(['active', 'locked', 'pending_deletion']);
export type UserStatus = z.infer<typeof UserStatusSchema>;

/** `GET /admin/v1/users`. `q`: tên đăng nhập, tên bạn bè, tên hiển thị (chứa), mã người dùng (đầu mã), hoặc email đã gắn (đúng cả địa chỉ) */
export const AdminUsersQuerySchema = z
  .object({
    q: z.string().trim().min(2).max(120).optional(),
    status: UserStatusSchema.optional(),
    kind: z.enum(['guest', 'account']).optional(),
    chatRestricted: z.enum(['true', 'false']).optional(),
    cursor: z.string().min(1).max(256).optional(),
    limit: z.coerce.number<number | string>().int().min(1).max(QUEUE_PAGE.max).default(QUEUE_PAGE.default)
  })
  .strict();
export type AdminUsersQuery = z.input<typeof AdminUsersQuerySchema>;

export const AdminChatRestrictionSchema = z.object({
  until: IsoDate.nullable(),
  reason: z.string(),
  createdAt: IsoDate
});
export type AdminChatRestriction = z.infer<typeof AdminChatRestrictionSchema>;

export const AdminUserItemSchema = z.object({
  id: UuidSchema,
  kind: z.enum(['guest', 'account']),
  status: UserStatusSchema,
  username: z.string().nullable(),
  handle: z.string().nullable(),
  displayName: z.string().nullable(),
  createdAt: IsoDate,
  /** lần cuối làm mới phiên; null = không còn phiên nào được lưu */
  lastActiveAt: IsoDate.nullable(),
  chatRestricted: z.boolean().optional()
});
export type AdminUserItem = z.infer<typeof AdminUserItemSchema>;
export const AdminUsersResponseSchema = z.object({ items: z.array(AdminUserItemSchema), nextCursor: z.string().nullable() });
export type AdminUsersResponse = z.infer<typeof AdminUsersResponseSchema>;

/** `GET /admin/v1/users/:id` (ghi nhật ký `user.view`). Chỉ số đếm: KHÔNG tin nhắn, bài làm, bản ghi âm, email đầy đủ */
export const AdminUserDetailSchema = AdminUserItemSchema.extend({
  deleteAt: IsoDate.nullable(),
  lock: z.object({ at: IsoDate, reason: z.string() }).nullable(),
  identities: z.array(z.object({ provider: z.enum(['google', 'password', 'email']), display: z.string().nullable(), createdAt: IsoDate, lastUsedAt: IsoDate.nullable() })),
  level: z.number().int(),
  activeSessions: z.number().int().min(0),
  xp: z.number().int(),
  lessonsCompleted: z.number().int().min(0),
  activeDays: z.number().int().min(0),
  friends: z.number().int().min(0),
  feedbackCount: z.number().int().min(0),
  reportsAgainst: z.number().int().min(0),
  chatRestricted: z.boolean(),
  chatRestriction: AdminChatRestrictionSchema.nullable().optional(),
  /** Các app còn phiên sống của người này, dùng gần nhất trước. Gateway cũ không gửi */
  apps: z.array(AdminAppClientSchema.extend({ lastUsedAt: IsoDate })).max(8).optional(),
  /** Có ảnh đại diện hay không; xem ảnh qua `GET /admin/v1/users/:id/avatar/url` */
  hasAvatar: z.boolean().optional(),
  /** Lời nhắc gần nhất về ảnh và về tên. Gateway cũ không gửi */
  profileNotices: z.array(AdminProfileNoticeSchema).max(2).optional()
});
export type AdminUserDetail = z.infer<typeof AdminUserDetailSchema>;

/** `POST /admin/v1/users/:id/lock`; mở khóa: `POST /admin/v1/users/:id/unlock` (không thân). Cả hai trả chi tiết mới */
export const AdminUserLockRequestSchema = z.object({ reason: z.string().trim().min(USER_LOCK_REASON.min).max(USER_LOCK_REASON.max) }).strict();
export type AdminUserLockRequest = z.infer<typeof AdminUserLockRequestSchema>;

// ---------- Nhật ký quản trị ----------

export const AUDIT_ACTIONS = [
  'user.create', 'user.delete', 'chat.group_view', 'chat.group_rename', 'chat.group_delete', 'chat.message_delete',
  'auth.login',
  'auth.totp_enrolled',
  'auth.failed',
  'feedback.status',
  'feedback.view_file',
  'feedback.delete',
  'chat.report_view',
  'chat.report_resolve',
  'chat.restrict',
  'chat.lift',
  'role.grant',
  'role.revoke',
  'totp.reset',
  // Tài khoản quản trị riêng (spec 2026-12-21), chỉ CLI
  'account.create',
  'account.password',
  'account.disable',
  'account.enable',
  'account.delete',
  // Tài khoản người học (S4.2)
  'user.view',
  'user.lock',
  'user.unlock',
  'user.avatar_view',
  'user.avatar_remove',
  'user.name_reset',
  'user.handle_reset',
  'user.profile_notice',
  'content.create',
  'content.update',
  'content.submit',
  'content.approve',
  'content.reject',
  'content.deprecate',
  'content.delete',
  'content.restore',
  'settings.update',
  'content.import.queue',
  'content.import.retry',
  'content.import.accept',
  'content.job_cancel',
  'event.create', 'event.update', 'event.submit', 'event.approve', 'event.reject', 'event.publish', 'event.cancel', 'event.delete',
  'broadcast.create', 'broadcast.update', 'broadcast.preview', 'broadcast.send_now', 'broadcast.schedule', 'broadcast.cancel', 'broadcast.hide', 'broadcast.unhide', 'broadcast.delete',
  'content.publish',
  'content.rollback',
  'content.audio_upload',
  'content.audio_approve',
  'content.audio_reject',
  'content.audio_synthesize',
  'content.audio_delete'
] as const;
export const AuditActionSchema = z.enum(AUDIT_ACTIONS);
export type AuditAction = z.infer<typeof AuditActionSchema>;
/** Giữ 2 năm rồi xóa bằng `admin_audit_purge` */
export const AUDIT_RETENTION_DAYS = 730;

// Preserve entries recorded before the TTS station was removed.
export const AUDIT_LEGACY_ACTIONS = ['content.audio_queue', 'content.station_create', 'content.station_revoke'] as const;
export const AuditFilterActionSchema = z.enum([...AUDIT_ACTIONS, ...AUDIT_LEGACY_ACTIONS]);

function isRealCalendarDate(value: string): boolean {
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
const AuditDateParam = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealCalendarDate, { message: 'Ngày không hợp lệ' });

/** `GET /admin/v1/audit` — lọc theo loại thao tác, người làm và khoảng ngày UTC (`YYYY-MM-DD`, gồm cả ngày `from` và `to`). */
export const AdminAuditQuerySchema = z
  .object({
    action: AuditFilterActionSchema.optional(),
    /** Lọc người làm: 'cli' (không phân biệt hoa thường), tên đăng nhập quản trị (chứa), hoặc đầu mã admin (hex 4–36 ký tự). */
    actor: z.string().trim().min(1).max(64).optional(),
    from: AuditDateParam.optional(),
    to: AuditDateParam.optional(),
    cursor: z.string().regex(/^[1-9]\d{0,15}$/).optional(),
    limit: z.coerce.number<number | string>().int().min(1).max(100).default(50)
  })
  .strict()
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'from phải nhỏ hơn hoặc bằng to', path: ['to'] });
export type AdminAuditQuery = z.input<typeof AdminAuditQuerySchema>;

export const AuditEntrySchema = z.object({
  id: z.number().int().positive(),
  at: IsoDate,
  actorKind: z.enum(['user', 'cli']),
  actorUserIdShort: z.string().min(1).max(16).nullable(),
  /** Tên đăng nhập quản trị thực hiện; null/vắng khi là CLI, tài khoản đã xóa hoặc Gateway cũ */
  actorUsername: z.string().min(1).max(64).nullable().optional(),
  action: z.union([AuditFilterActionSchema, z.string().min(1).max(64)]),
  targetType: z.string().min(1).max(40),
  targetId: z.string().max(200).nullable(),
  /** Nhãn ngắn của đối tượng (khi có và không lộ dữ liệu riêng của người học); null/vắng khi không có hoặc Gateway cũ */
  targetName: z.string().min(1).max(200).nullable().optional(),
  meta: z.record(z.string(), z.unknown())
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;
export const AuditListResponseSchema = z.object({ items: z.array(AuditEntrySchema), nextCursor: z.string().nullable() });
export type AuditListResponse = z.infer<typeof AuditListResponseSchema>;

// ---------- Việc nền nội dung (content_jobs, chỉ đọc, chủ app) ----------

export const ContentJobKindSchema = z.enum(['import', 'tts']);
export const ContentJobStatusSchema = z.enum(['queued', 'running', 'ready', 'failed', 'accepted']);
export const ContentJobFormatSchema = z.enum(['json', 'csv', 'xlsx', 'zip', 'docx', 'pdf', 'txt']);
export const CONTENT_JOB_ERROR_MAX = 160;
/** Đánh dấu việc nền đã bị chủ app hủy khi còn `queued` (giữ lịch sử mà không cần migration CHECK status mới). */
export const CONTENT_JOB_CANCELLED_ERROR = 'cancelled_by_admin';

export const AdminContentJobCancelResultSchema = z.object({
  id: UuidSchema,
  status: z.literal('failed'),
  error: z.literal(CONTENT_JOB_CANCELLED_ERROR),
  updatedAt: IsoDate
}).strict();
export type AdminContentJobCancelResult = z.infer<typeof AdminContentJobCancelResultSchema>;

export const AdminContentJobsQuerySchema = z
  .object({
    kind: ContentJobKindSchema.optional(),
    status: ContentJobStatusSchema.optional(),
    cursor: z.string().min(1).max(256).optional(),
    limit: z.coerce.number<number | string>().int().min(1).max(QUEUE_PAGE.max).default(QUEUE_PAGE.default)
  })
  .strict();
export type AdminContentJobsQuery = z.input<typeof AdminContentJobsQuerySchema>;

export const AdminContentJobItemSchema = z.object({
  id: UuidSchema,
  kind: ContentJobKindSchema,
  status: ContentJobStatusSchema,
  format: ContentJobFormatSchema.nullable(),
  error: z.string().max(CONTENT_JOB_ERROR_MAX).nullable(),
  createdByShort: z.string().min(1).max(16).nullable(),
  retried: z.boolean().optional(),
  createdAt: IsoDate,
  updatedAt: IsoDate
});
export type AdminContentJobItem = z.infer<typeof AdminContentJobItemSchema>;

export const AdminContentJobsResponseSchema = z.object({
  items: z.array(AdminContentJobItemSchema),
  nextCursor: z.string().nullable()
});
export type AdminContentJobsResponse = z.infer<typeof AdminContentJobsResponseSchema>;

export const AdminHealthProbeSchema = z.object({
  gateway: z.literal('healthy'),
  database: z.enum(['healthy', 'db_unavailable']),
  timestamp: IsoDate
});
