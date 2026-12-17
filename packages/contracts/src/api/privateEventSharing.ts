import { z } from 'zod';
import { eventRank } from './privateEvent.js';

// Bảng v1 luôn chỉ là bí danh. Không chấp nhận URL, ID tài khoản, handle hay dữ liệu ảnh.
export const eventChibi = z.enum(['bob', 'braids', 'pony', 'hat']);
export const eventName = z.string().min(2).max(24).regex(/^\p{L}[\p{L}\p{M} '\u2019-]*$/u);
const revision = z.string().regex(/^[0-9a-f]{64}$/);
export const EventSharingAction = z.object({ revision, chibi: eventChibi.nullable() }).strict();
export const EventSharingPreference = EventSharingAction.extend({
  id: z.string().uuid(), title: z.string().min(1).max(60), name: eventName.nullable()
}).strict();
export const EventSharingList = z.object({ events: z.array(EventSharingPreference) }).strict();
export const EventBoard = z.object({
  validForMs: z.number().int().positive().max(15_000),
  standings: z.array(eventRank.extend({
    identity: z.object({ name: eventName, chibi: eventChibi }).strict().nullable()
  }).strict()).max(20)
}).strict();
export type SharingAction = z.infer<typeof EventSharingAction>;
export type SharingPreference = z.infer<typeof EventSharingPreference>;
export type EventBoardData = z.infer<typeof EventBoard>;
