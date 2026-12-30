import { request } from '@vietlearning/api-client';
import { z } from 'zod';
import { defineMessages } from '../i18n';

const REFRESH_SECONDS = 21_600;
export const serviceMessages = defineMessages(
  { aiPaused: 'Tính năng AI đang tạm ngưng' },
  { aiPaused: 'AI features are temporarily paused' },
);
const message = z.string().trim().min(1).max(280);
const maintenance = z.object({
  message: z.object({ vi: message, en: message }),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
}).refine(value => Date.parse(value.startsAt) < Date.parse(value.endsAt));

export const serviceStatusSchema = z.object({
  maintenance: maintenance.nullish().transform(value => value ?? null).catch(null),
  aiPaused: z.boolean().optional().transform(value => value === true).catch(false),
  checkAfterSec: z.number().int().min(300).max(86_400).catch(REFRESH_SECONDS),
});

export type ServiceStatus = z.infer<typeof serviceStatusSchema>;

export function readServiceStatus(signal?: AbortSignal) {
  // Hai trạng thái này dùng chung mọi kênh; build=0 chỉ dùng để hỏi, không áp ngưỡng của bản Capacitor lên RN.
  return request('/v1/app/version?channel=web&build=0', {
    schema: serviceStatusSchema,
    getToken: async () => '',
    signal,
  });
}

export function serviceNoticeAt(status: ServiceStatus | null, now: number) {
  const notice = status?.maintenance;
  const start = notice ? Date.parse(notice.startsAt) : 0;
  const end = notice ? Date.parse(notice.endsAt) : 0;
  return {
    maintenance: notice && start <= now && now < end ? notice.message : null,
    aiPaused: status?.aiPaused === true,
    nextChange: now < start ? start : now < end ? end : null,
  };
}
