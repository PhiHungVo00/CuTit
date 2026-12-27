import { PushPayloadSchema, type AnnouncementTargetPathSchema } from '@vietlearning/contracts/api';
import type { z } from 'zod';

export type PushLocale = 'vi' | 'en';
export type PushChannel = 'messages' | 'calls' | 'friends' | 'announcements';

/** Gói đưa cho nhà cung cấp: hiển thị + dữ liệu (deep link becutit://chat/<cid>, becutit://call/<callId>). */
export interface PushMessage {
  title: string;
  body: string;
  /** chỉ chuỗi (FCM yêu cầu); khớp `PushPayloadSchema` */
  data: Record<string, string>;
  channel: PushChannel;
  priority: 'normal' | 'high';
  ttlSec: number;
  /** nhiều tin cùng cuộc trò chuyện gộp thành một thông báo */
  collapseKey?: string;
  /** chỉ cuộc gọi: gửi kèm khối `notification` để hệ thống tự vẽ (APK cũ chưa biết tự vẽ từ tin chỉ-dữ-liệu) */
  displayed?: boolean;
}

/** callEnd = thời gian đổ chuông tối đa: sau đó thông báo đã tự hết */
export const PUSH_TTL = { message: 4 * 3600, call: 30, callEnd: 45, announcement: 24 * 3600 } as const;
const APP_TITLE = 'Bé Cu Tít';
const PREVIEW_MAX = 100;
const NAME_MAX = 100;

/** bỏ ký tự điều khiển/định dạng ẩn, gộp khoảng trắng, cắt theo ký tự Unicode (không cắt đôi cặp thay thế) */
const clean = (s: string, max: number): string => {
  const t = s.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const chars = [...t];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : t;
};

const T = {
  vi: {
    newFrom: (n: string) => `Tin nhắn mới từ ${n}`,
    image: (n: string) => `${n} đã gửi ảnh`,
    voice: (n: string) => `${n} đã gửi tin nhắn thoại`,
    calling: (n: string) => `${n} đang gọi`,
    answer: 'Trả lời',
    decline: 'Từ chối'
  },
  en: {
    newFrom: (n: string) => `New message from ${n}`,
    image: (n: string) => `${n} sent a photo`,
    voice: (n: string) => `${n} sent a voice message`,
    calling: (n: string) => `${n} is calling`,
    answer: 'Answer',
    decline: 'Decline'
  }
} as const;

export interface MsgForPush {
  cid: string;
  kind: 'text' | 'image' | 'voice';
  body?: string;
  fromName: string;
}

/**
 * Nội dung thông báo tin mới. MẶC ĐỊNH KHÔNG lộ nội dung ở màn khóa (spec 5.7): chỉ "Tin nhắn mới từ <tên>".
 * Ưu tiên cao: tin NORMAL bị Android giữ lại khi máy ngủ (Doze); app luôn hiện thông báo cho mỗi tin nên không bị FCM hạ ưu tiên.
 * `showPreview` chỉ mở chữ của tin văn bản; ảnh/giọng nói LUÔN chỉ "đã gửi ảnh / tin nhắn thoại".
 */
export function buildPayload(msg: MsgForPush, opts: { showPreview: boolean; locale: PushLocale }): PushMessage {
  const t = T[opts.locale];
  const from = clean(msg.fromName, NAME_MAX) || '?';
  const body =
    msg.kind === 'image'
      ? t.image(from)
      : msg.kind === 'voice'
        ? t.voice(from)
        : opts.showPreview && msg.body?.trim()
          ? `${from}: ${clean(msg.body, PREVIEW_MAX)}`
          : t.newFrom(from);
  const data = PushPayloadSchema.parse({ type: 'msg', cid: msg.cid, fromName: from });
  return { title: APP_TITLE, body, data: data as Record<string, string>, channel: 'messages', priority: 'high', ttlSec: PUSH_TTL.message, collapseKey: `cid:${msg.cid}` };
}

/**
 * Cuộc gọi đến (Task 13 dùng): ưu tiên cao, sống 30 giây (spec 8.3). `legacy` = máy chạy APK cũ: thêm khối notification để hệ
 * thống tự vẽ thông báo (không nút; chạm mở app). Máy mới nhận tin chỉ-dữ-liệu và tự vẽ thông báo có nút.
 */
export function buildCallPayload(call: { callId: string; cid?: string; kind: 'voice' | 'video'; fromName: string }, opts: { locale: PushLocale; legacy?: boolean }): PushMessage {
  const from = clean(call.fromName, NAME_MAX) || '?';
  const t = T[opts.locale];
  const body = t.calling(from);
  const data = PushPayloadSchema.parse({ type: 'call', callId: call.callId, ...(call.cid ? { cid: call.cid } : {}), callKind: call.kind, fromName: from, body, answerLabel: t.answer, declineLabel: t.decline });
  return { title: APP_TITLE, body, data: data as Record<string, string>, channel: 'calls', priority: 'high', ttlSec: PUSH_TTL.call, collapseKey: `call:${call.callId}`, ...(opts.legacy ? { displayed: true } : {}) };
}

/**
 * Cuộc gọi kết thúc khi người nhận có thể còn đang thấy thông báo đổ chuông: tin chỉ-dữ-liệu để app tự thu. Cùng collapse
 * key với lời mời nên máy đang ngoại tuyến chỉ nhận tin hủy. Không có chữ nào để hiển thị.
 */
export function buildCallEndPayload(callId: string): PushMessage {
  const data = PushPayloadSchema.parse({ type: 'call_end', callId });
  return { title: APP_TITLE, body: '', data: data as Record<string, string>, channel: 'calls', priority: 'high', ttlSec: PUSH_TTL.callEnd, collapseKey: `call:${callId}` };
}

/**
 * Thông báo đẩy hàng loạt do chủ app soạn: gửi tin chỉ-dữ-liệu (qua map consents riêng của announcements)
 * để APK mới tự kiểm cờ đồng ý trên máy trước khi vẽ lên kênh `announcements`.
 */
export function buildAnnouncementPayload(a: {
  broadcastId: string;
  title: string;
  body: string;
  path: z.infer<typeof AnnouncementTargetPathSchema>;
}): PushMessage {
  const title = clean(a.title, 65) || APP_TITLE;
  const body = clean(a.body, 180);
  const data = PushPayloadSchema.parse({ type: 'announcement', broadcastId: a.broadcastId, path: a.path });
  return {
    title,
    body,
    data: data as Record<string, string>,
    channel: 'announcements',
    priority: 'normal',
    ttlSec: PUSH_TTL.announcement,
    collapseKey: `ann:${a.broadcastId}`
  };
}
