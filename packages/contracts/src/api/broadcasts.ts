import { z } from 'zod';
import { ANNOUNCEMENT_TARGET_PATHS, AnnouncementTargetPathSchema } from './chat-social.js';
import { IsoDateTimeSchema, UuidSchema } from './wire-formats.js';

const TotpCodeSchema = z.string().regex(/^\d{6}$/);

export { ANNOUNCEMENT_TARGET_PATHS, AnnouncementTargetPathSchema };
export type AnnouncementTargetPath = z.infer<typeof AnnouncementTargetPathSchema>;

export const BROADCAST_LIMITS = {
  titleMax: 65,
  bodyMax: 180,
  minScheduleAheadMs: 2 * 60_000,
  maxScheduleAheadMs: 30 * 86_400_000,
  maxPerDayDefault: 1,
  minIntervalMs: 4 * 3600_000,
  batchSize: 500,
  deliveryRetentionDays: 14
} as const;

const Uuid = UuidSchema;
const Iso = IsoDateTimeSchema;
const Count = z.number().int().nonnegative();

// ---------- Phía người học (/v1/push/*) ----------

export const AnnouncementPrefResponseSchema = z
  .object({
    /** true nếu tài khoản thật hiện có thiết bị đã bật thông báo từ chủ app */
    announcementsOptIn: z.boolean(),
    /** true nếu máy chủ đã cấu hình provider push thật và công tắc tổng đang bật */
    available: z.boolean(),
    /** true nếu thiết bị yêu cầu (query token/consentId) đang bật */
    deviceOptIn: z.boolean().optional()
  })
  .strict();
export type AnnouncementPrefResponse = z.infer<typeof AnnouncementPrefResponseSchema>;

export const AnnouncementOptInSchema = z.discriminatedUnion('optIn', [
  z
    .object({
      optIn: z.literal(true),
      consentId: Uuid,
      token: z.string().min(20).max(4096),
      platform: z.literal('android'),
      appBuild: z.number().int().min(0).max(2 ** 31 - 1),
      locale: z.enum(['vi', 'en']),
      /** Chỉ APK mới gửi cờ này; máy cũ không bao giờ bật được */
      announcementCapable: z.literal(true)
    })
    .strict(),
  z
    .object({
      optIn: z.literal(false),
      consentId: Uuid.optional(),
      token: z.string().min(20).max(4096).optional()
    })
    .strict()
]);
export type AnnouncementOptIn = z.infer<typeof AnnouncementOptInSchema>;

export const AnnouncementConsentParamsSchema = z.object({ consentId: Uuid }).strict();

// ---------- Phía quản trị (/admin/v1/broadcasts/*, chỉ owner) ----------

export const BroadcastStatusSchema = z.enum(['draft', 'scheduled', 'sending', 'sent', 'cancelled', 'failed']);
export type BroadcastStatus = z.infer<typeof BroadcastStatusSchema>;

export const BroadcastLocaleFilterSchema = z.enum(['all', 'vi', 'en']);
export type BroadcastLocaleFilter = z.infer<typeof BroadcastLocaleFilterSchema>;

const TitleField = z.string().trim().min(1).max(BROADCAST_LIMITS.titleMax);
const BodyField = z.string().trim().min(1).max(BROADCAST_LIMITS.bodyMax);

export const ANNOUNCEMENTS_PATH = '/v1/announcements';
export const ANNOUNCEMENTS_LIMIT = 50;
export const AnnouncementListResponseSchema = z.object({
  items: z.array(z.object({
    id: Uuid,
    titleVi: TitleField,
    bodyVi: BodyField,
    titleEn: TitleField,
    bodyEn: BodyField,
    targetPath: AnnouncementTargetPathSchema,
    sentAt: Iso
  }).strict()).max(ANNOUNCEMENTS_LIMIT)
}).strict();

export const BroadcastIdParamsSchema = z.object({ id: Uuid }).strict();

const BroadcastDraftSchema = z
  .object({
    titleVi: TitleField,
    bodyVi: BodyField,
    titleEn: TitleField,
    bodyEn: BodyField,
    targetPath: AnnouncementTargetPathSchema,
    localeFilter: BroadcastLocaleFilterSchema
  })
  .strict();
export const BroadcastDraftCreateSchema = BroadcastDraftSchema.extend({
  localeFilter: BroadcastLocaleFilterSchema.default('all')
});
export type BroadcastDraftCreate = z.infer<typeof BroadcastDraftCreateSchema>;

export const BroadcastDraftUpdateSchema = BroadcastDraftSchema.partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Cần ít nhất một trường để cập nhật' });
export type BroadcastDraftUpdate = z.infer<typeof BroadcastDraftUpdateSchema>;

export const BroadcastConfirmSchema = z
  .object({
    mode: z.enum(['now', 'schedule']),
    scheduledAt: Iso.optional(),
    expectedCount: Count,
    code: TotpCodeSchema
  })
  .strict()
  .refine((v) => (v.mode === 'schedule' ? Boolean(v.scheduledAt) : v.scheduledAt === undefined), {
    message: 'scheduledAt chỉ dùng khi mode là schedule',
    path: ['scheduledAt']
  });
export type BroadcastConfirm = z.infer<typeof BroadcastConfirmSchema>;

export const BroadcastVisibilitySchema = z.object({ hidden: z.boolean() }).strict();
export type BroadcastVisibility = z.infer<typeof BroadcastVisibilitySchema>;

export const BroadcastDeleteResultSchema = z.object({ id: Uuid, deleted: z.literal(true) }).strict();
export type BroadcastDeleteResult = z.infer<typeof BroadcastDeleteResultSchema>;

export const BroadcastItemSchema = z
  .object({
    id: Uuid,
    status: BroadcastStatusSchema,
    titleVi: z.string().max(BROADCAST_LIMITS.titleMax),
    bodyVi: z.string().max(BROADCAST_LIMITS.bodyMax),
    titleEn: z.string().max(BROADCAST_LIMITS.titleMax),
    bodyEn: z.string().max(BROADCAST_LIMITS.bodyMax),
    targetPath: AnnouncementTargetPathSchema,
    localeFilter: BroadcastLocaleFilterSchema,
    scheduledAt: Iso.nullable(),
    confirmedAt: Iso.nullable(),
    startedAt: Iso.nullable(),
    sentAt: Iso.nullable(),
    cancelledAt: Iso.nullable(),
    hiddenAt: Iso.nullable().optional(),
    previewedAt: Iso.nullable(),
    targetCount: Count,
    sentCount: Count,
    failedCount: Count,
    invalidTokenCount: Count,
    skippedCount: Count,
    createdAt: Iso,
    updatedAt: Iso
  })
  .strict();
export type BroadcastItem = z.infer<typeof BroadcastItemSchema>;

export const BroadcastPreviewResponseSchema = z
  .object({
    broadcast: BroadcastItemSchema,
    audienceEstimate: Count,
    byLocale: z.object({ vi: Count, en: Count }).strict(),
    preview: z
      .object({
        vi: z.object({ title: z.string(), body: z.string(), path: AnnouncementTargetPathSchema }).strict(),
        en: z.object({ title: z.string(), body: z.string(), path: AnnouncementTargetPathSchema }).strict()
      })
      .strict()
  })
  .strict();
export type BroadcastPreviewResponse = z.infer<typeof BroadcastPreviewResponseSchema>;

export const BroadcastStatsSchema = z
  .object({
    providerReady: z.boolean(),
    pushEnabled: z.boolean(),
    broadcastEnabled: z.boolean(),
    minAppBuild: Count,
    optedInDevices: z.object({ total: Count, vi: Count, en: Count }).strict(),
    sentLast24h: Count,
    maxPerDay: Count,
    lastSentAt: Iso.nullable()
  })
  .strict();
export type BroadcastStats = z.infer<typeof BroadcastStatsSchema>;

export const BroadcastListResponseSchema = z
  .object({
    items: z.array(BroadcastItemSchema),
    stats: BroadcastStatsSchema
  })
  .strict();
export type BroadcastListResponse = z.infer<typeof BroadcastListResponseSchema>;
