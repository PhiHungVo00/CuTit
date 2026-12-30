import { z } from 'zod';

/**
 * Lời nhắc về ảnh đại diện và tên hiển thị. Người học tự đổi ảnh, tên bất cứ lúc nào, không ai phải duyệt.
 * Chủ app chỉ gửi lời nhắc (`change`) khi có vi phạm rõ; gỡ hẳn (`removed`) là phương án cuối và người học luôn được báo.
 */
export const ProfileNoticeTargetSchema = z.enum(['avatar', 'name']);
export type ProfileNoticeTarget = z.infer<typeof ProfileNoticeTargetSchema>;
export const ProfileNoticeKindSchema = z.enum(['change', 'removed']);
export const ProfileNoticeReasonSchema = z.enum(['offensive', 'impersonation', 'personal_info', 'advertising', 'other']);
export type ProfileNoticeReason = z.infer<typeof ProfileNoticeReasonSchema>;

const Base = z.object({
  target: ProfileNoticeTargetSchema,
  kind: ProfileNoticeKindSchema,
  reason: ProfileNoticeReasonSchema,
  createdAt: z.string().datetime()
});

/** `GET /v1/me/profile-notices` (của chính mình, chưa đóng) · `POST /v1/me/profile-notices/:id/dismiss` (204) */
export const PROFILE_NOTICES_PATH = '/v1/me/profile-notices';
export const ProfileNoticeSchema = Base.extend({ id: z.string().uuid() });
export type ProfileNotice = z.infer<typeof ProfileNoticeSchema>;
export const ProfileNoticesResponseSchema = z.object({ items: z.array(ProfileNoticeSchema).max(2) });

/** Phía quản trị: lời nhắc gần nhất của ảnh và của tên. `seenAt` = người học đã đóng; `doneAt` = họ đã đổi */
export const AdminProfileNoticeSchema = Base.extend({ seenAt: z.string().datetime().nullable(), doneAt: z.string().datetime().nullable() });
export type AdminProfileNotice = z.infer<typeof AdminProfileNoticeSchema>;

/** `POST /admin/v1/users/:id/profile-notice`; `.../avatar/remove` và `.../name/reset` nhận `{ reason }` */
export const AdminProfileNoticeRequestSchema = z.object({ target: ProfileNoticeTargetSchema, reason: ProfileNoticeReasonSchema }).strict();
export const AdminProfileRemovalRequestSchema = z.object({ reason: ProfileNoticeReasonSchema.default('other') }).strict();
