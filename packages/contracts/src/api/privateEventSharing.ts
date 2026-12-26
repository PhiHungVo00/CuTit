import { z } from 'zod';
import { UuidSchema } from './wire-formats.js';
import { ProfileChibiCode } from './avatar.js';
import { EVENT_BOARD_LIMIT, eventRank } from './privateEvent.js';

// Bảng v1 luôn chỉ là bí danh. Không chấp nhận URL, ID tài khoản, handle hay dữ liệu ảnh.
export const eventChibi = z.enum(['bob', 'braids', 'pony', 'hat']);
export const eventName = z.string().min(2).max(24).regex(/^\p{L}[\p{L}\p{M} '\u2019-]*$/u);
const revision = z.string().regex(/^[0-9a-f]{64}$/);
export const EventSharingAction = z.object({ revision, chibi: eventChibi.nullable() }).strict();
export const EventSharingPreference = EventSharingAction.extend({
  id: UuidSchema, title: z.string().min(1).max(60), name: eventName.nullable()
}).strict();
export const EventSharingList = z.object({ events: z.array(EventSharingPreference) }).strict();
export const EventBoard = z.object({
  validForMs: z.number().int().positive().max(15_000),
  standings: z.array(eventRank.extend({
    identity: z.object({ name: eventName, chibi: eventChibi }).strict().nullable()
  }).strict()).max(EVENT_BOARD_LIMIT)
}).strict();
export type SharingAction = z.infer<typeof EventSharingAction>;
export type SharingPreference = z.infer<typeof EventSharingPreference>;
export type EventBoardData = z.infer<typeof EventBoard>;

// V3: quyền theo dõi nhân vật Hồ sơ phải được đồng ý riêng. Không nâng quyền từ lựa chọn V2.
// null trong identity đã chia sẻ = Cu Tít mặc định (không có công thức), khác với identity null = bí danh.
export const EventProfileAction = z.object({ revision, showProfile: z.boolean() }).strict();
export const EventProfilePreference = EventSharingPreference.omit({ chibi: true }).extend({
  mode: z.enum(['alias', 'legacy', 'profile']),
  avatar: ProfileChibiCode.nullable()
}).strict();
export const EventProfileList = z.object({ events: z.array(EventProfilePreference) }).strict();
export const EventProfileBoard = EventBoard.extend({
  standings: z.array(eventRank.extend({
    identity: z.object({ name: eventName, avatar: ProfileChibiCode.nullable() }).strict().nullable()
  }).strict()).max(EVENT_BOARD_LIMIT)
}).strict();
export type ProfileAction = z.infer<typeof EventProfileAction>;
export type ProfilePreference = z.infer<typeof EventProfilePreference>;
export type EventProfileBoardData = z.infer<typeof EventProfileBoard>;
