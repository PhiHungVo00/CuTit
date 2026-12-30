import { z } from 'zod';
import {
  APP_BUILD_HEADER,
  APP_CHANNEL_HEADER,
  AppVersionNotesSchema,
  MaintenanceNoticeSchema,
} from '@vietlearning/contracts/api/appVersion';

export { APP_BUILD_HEADER, APP_CHANNEL_HEADER };

export const APP_CHANNEL = 'rn' as const;
export const RnChannelSchema = z.enum(['web', 'play', 'apk', 'rn']);
export type RnAppChannel = z.infer<typeof RnChannelSchema>;

const HttpsUrlSchema = z.string().url().startsWith('https://');
const VersionStringSchema = z.string().regex(/^\d+\.\d+\.\d+$/);

export const RnApkFileSchema = z.object({
  url: HttpsUrlSchema,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().min(1).max(200_000_000),
});

export const RnAppVersionResponseSchema = z.object({
  channel: RnChannelSchema,
  latestBuild: z.number().int().min(0),
  latestVersion: VersionStringSchema,
  minBuild: z.number().int().min(0),
  status: z.enum(['up_to_date', 'update_available', 'update_required']),
  notes: AppVersionNotesSchema.nullable(),
  apkFile: RnApkFileSchema.nullable().optional().transform(value => value ?? null),
  downloadUrl: HttpsUrlSchema.nullable().optional().transform(value => value ?? null),
  checkAfterSec: z.number().int().min(300).max(86_400),
  maintenance: MaintenanceNoticeSchema.nullable().optional(),
  aiPaused: z.boolean().optional(),
});
export type RnAppVersionResponse = z.infer<typeof RnAppVersionResponseSchema>;

export const RnUpdateRequiredErrorSchema = z.object({
  error: z.literal('app_update_required'),
  minBuild: z.number().int().min(0),
  channel: RnChannelSchema,
});
export type RnUpdateRequiredError = z.infer<typeof RnUpdateRequiredErrorSchema>;
