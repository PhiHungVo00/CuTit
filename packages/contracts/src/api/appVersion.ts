import { z } from 'zod';
import { OffsetDateTimeSchema, UrlSchema } from './wire-formats.js';

/**
 * Hợp đồng kiểm phiên bản app (dự án 8) — spec 5.2/5.3.
 * Mẫu min-version + "hạn chót" (minBuildEnforceAt) tự viết theo kiến trúc dự án; không chép mã ngoài.
 * Gateway tính `status`; host kiểm theo kênh. Host allowlist của apkFile.url kiểm ở Gateway, không ở đây.
 */
export const AppChannelSchema = z.enum(['web', 'play', 'apk']);
export type AppChannel = z.infer<typeof AppChannelSchema>;

// GET /v1/app/version?channel=play&build=123   (công khai, không cần token)
export const AppVersionQuerySchema = z.object({
  channel: AppChannelSchema,
  build: z.coerce.number().int().min(0).max(2_000_000_000)
});
export type AppVersionQuery = z.infer<typeof AppVersionQuerySchema>;

export const AppVersionNotesSchema = z.object({ vi: z.string().min(1).max(280), en: z.string().min(1).max(280) });
const HttpsUrlSchema = UrlSchema.startsWith('https://');
const ApkFileSchema = z.object({
  url: HttpsUrlSchema,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().min(1).max(200_000_000)
});
const VersionStringSchema = z.string().regex(/^\d+\.\d+\.\d+$/);

export const MAINTENANCE_MESSAGE_MAX = 280;
export const MaintenanceMessageSchema = z
  .object({
    vi: z.string().trim().min(1).max(MAINTENANCE_MESSAGE_MAX),
    en: z.string().trim().min(1).max(MAINTENANCE_MESSAGE_MAX)
  });
export type MaintenanceMessage = z.infer<typeof MaintenanceMessageSchema>;

/** Thông báo bảo trì đang bật do chủ app đặt (dùng lại trong GET /v1/app/version, không thêm request mới). */
export const MaintenanceNoticeSchema = z
  .object({
    message: MaintenanceMessageSchema,
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true })
  })
  .refine((m) => Date.parse(m.startsAt) < Date.parse(m.endsAt), {
    message: 'endsAt phải sau startsAt',
    path: ['endsAt']
  });
export type MaintenanceNotice = z.infer<typeof MaintenanceNoticeSchema>;

export const AppVersionResponseSchema = z.object({
  channel: AppChannelSchema,
  latestBuild: z.number().int().min(0),
  latestVersion: VersionStringSchema,
  minBuild: z.number().int().min(0),
  status: z.enum(['up_to_date', 'update_available', 'update_required']),
  notes: AppVersionNotesSchema.nullable(),
  /** Chỉ kênh apk: tệp để app tự tải và cài; null nếu chưa có */
  apkFile: ApkFileSchema.nullable(),
  /** Chỉ kênh apk: trang tải dự phòng (mở bằng trình duyệt khi tự cài lỗi); null nếu chưa có */
  downloadUrl: HttpsUrlSchema.nullable(),
  /** Gợi ý client chờ bao lâu mới hỏi lại (giây) */
  checkAfterSec: z.number().int().min(300).max(86_400),
  /** Thông báo bảo trì đã lên lịch hoặc đang diễn ra; null/vắng khi không có */
  maintenance: MaintenanceNoticeSchema.nullable().optional(),
  /** true khi chủ app tạm tắt ít nhất một tính năng AI (tutor/stt/tts/vision) máy chủ đang bật */
  aiPaused: z.boolean().optional()
});
export type AppVersionResponse = z.infer<typeof AppVersionResponseSchema>;

// Lỗi 426 trên mọi route /v1 khi build < minBuild VÀ đã qua minBuildEnforceAt
export const AppUpdateRequiredErrorSchema = z.object({
  error: z.literal('app_update_required'),
  minBuild: z.number().int(),
  channel: AppChannelSchema
});
export type AppUpdateRequiredError = z.infer<typeof AppUpdateRequiredErrorSchema>;

export const APP_BUILD_HEADER = 'x-app-build';
export const APP_CHANNEL_HEADER = 'x-app-channel';

// Cấu hình Gateway (apps/gateway/config/app-versions.json)
const ChannelConfigSchema = z
  .object({
    latestBuild: z.number().int().min(0),
    latestVersion: VersionStringSchema,
    minBuild: z.number().int().min(0),
    /** Hạn chót trả 426 (ISO 8601 có múi giờ); null = chặn ngay (chỉ sự cố khẩn) */
    minBuildEnforceAt: OffsetDateTimeSchema.nullable(),
    notes: AppVersionNotesSchema.nullable(),
    downloadUrl: HttpsUrlSchema.nullable(),
    apkFile: ApkFileSchema.nullable()
  })
  .refine((c) => c.minBuild <= c.latestBuild, {
    message: 'minBuild phải ≤ latestBuild',
    path: ['minBuild']
  });

export const AppVersionsConfigSchema = z
  .object({ web: ChannelConfigSchema, play: ChannelConfigSchema, apk: ChannelConfigSchema })
  .superRefine((cfg, ctx) => {
    for (const ch of ['web', 'play'] as const) {
      for (const key of ['downloadUrl', 'apkFile'] as const) {
        if (cfg[ch][key] !== null) {
          ctx.addIssue({ code: 'custom', path: [ch, key], message: `${key} chỉ được có ở kênh apk` });
        }
      }
    }
  });
export type AppVersionsConfig = z.infer<typeof AppVersionsConfigSchema>;

/** Kênh do Gateway nhận (gồm `rn` của app React Native mới; giữ `AppChannelSchema` riêng để web/admin không phải đổi). */
export const GatewayAppChannelSchema = z.enum(['web', 'play', 'apk', 'rn']);
export type GatewayAppChannel = z.infer<typeof GatewayAppChannelSchema>;

export const GatewayAppVersionQuerySchema = AppVersionQuerySchema.extend({
  channel: GatewayAppChannelSchema
});
export type GatewayAppVersionQuery = z.infer<typeof GatewayAppVersionQuerySchema>;

export const GatewayAppVersionResponseSchema = AppVersionResponseSchema.extend({
  channel: GatewayAppChannelSchema
});
export type GatewayAppVersionResponse = z.infer<typeof GatewayAppVersionResponseSchema>;

/** Công tắc học cục bộ, không chứa trạng thái hoặc dữ liệu của người học. */
export const AppCapabilitiesResponseSchema = z.object({ dailyQuest: z.boolean() }).strict();
export type AppCapabilitiesResponse = z.infer<typeof AppCapabilitiesResponseSchema>;

export const GatewayAppUpdateRequiredErrorSchema = AppUpdateRequiredErrorSchema.extend({
  channel: GatewayAppChannelSchema
});
export type GatewayAppUpdateRequiredError = z.infer<typeof GatewayAppUpdateRequiredErrorSchema>;

/** Cấu hình Gateway (app-versions.json): `rn` tùy chọn để tệp cũ không có `rn` vẫn hợp lệ và không chặn ai. */
export const GatewayAppVersionsConfigSchema = z
  .object({
    web: ChannelConfigSchema,
    play: ChannelConfigSchema,
    apk: ChannelConfigSchema,
    rn: ChannelConfigSchema.optional()
  })
  .superRefine((cfg, ctx) => {
    for (const ch of ['web', 'play'] as const) {
      for (const key of ['downloadUrl', 'apkFile'] as const) {
        if (cfg[ch][key] !== null) {
          ctx.addIssue({ code: 'custom', path: [ch, key], message: `${key} chỉ được có ở kênh apk hoặc rn` });
        }
      }
    }
  });
export type GatewayAppVersionsConfig = z.infer<typeof GatewayAppVersionsConfigSchema>;
