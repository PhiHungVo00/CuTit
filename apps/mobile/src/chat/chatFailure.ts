import { GatewayRequestError } from '@vietlearning/api-client';
import { getUiLanguage } from '../i18n';
import { serviceMessages } from '../shell/serviceStatus';

const TEXT = {
  vi: {
    busy: 'Cu Tít đang bận, thử lại sau ít giây',
    quota: 'Hết lượt hôm nay, có lượt mới lúc 0 giờ',
    quotaAt: 'Bạn đã dùng hết lượt trò chuyện AI hôm nay. Có lượt mới lúc {time}.',
    globalQuota: 'Hôm nay nhiều bạn học quá, Cu Tít nghỉ một chút',
    rate: 'Bạn gửi hơi nhanh. Chờ vài giây rồi thử lại nhé.',
    network: 'Không kết nối được máy chủ',
    unauthorized: 'Phiên đăng nhập chưa sẵn sàng. Thử lại nhé.',
    signInRequired:
      'Bạn cần đăng nhập lại để trò chuyện tiếp (mở Hồ sơ, chọn Đăng nhập).',
    updateRequired: 'Cần cập nhật ứng dụng để tiếp tục trò chuyện.',
    rejected: 'Cu Tít không xử lý được tin này. Hãy thử nội dung khác.',
    generic: 'Có lỗi xảy ra. Vui lòng thử lại.',
  },
  en: {
    busy: 'Cu Tít is busy, try again in a few seconds',
    quota: 'No turns left today — new turns arrive at midnight',
    quotaAt: 'You’ve used all of today’s AI conversation turns. New turns start at {time}.',
    globalQuota: 'So many learners today — Cu Tít is taking a short rest',
    rate: 'You’re sending a bit fast. Wait a few seconds and try again.',
    network: 'Can’t reach the server',
    unauthorized: 'Your session isn’t ready yet. Please try again.',
    signInRequired:
      'Please sign in again to keep chatting (open Profile, choose Sign in).',
    updateRequired: 'Please update the app to keep chatting.',
    rejected: 'Cu Tít couldn’t handle that message. Try something else.',
    generic: 'Something went wrong. Please try again.',
  },
} as const;

export function chatFailure(error: unknown): { text: string; retry: boolean } {
  const s = TEXT[getUiLanguage()] ?? TEXT.vi;
  if (error instanceof GatewayRequestError) {
    const { kind, code, details } = error;
    if (code === 'tutor_disabled' || code === 'vision_disabled')
      return { text: serviceMessages.t('aiPaused'), retry: true };
    if (code === 'llm_busy') return { text: s.busy, retry: true };
    if (code === 'quota_exceeded' || (kind === 'quota' && !code)) {
      if (details?.scope === 'global') return { text: s.globalQuota, retry: false };
      if (typeof details?.resetAt === 'string') {
        const d = new Date(details.resetAt);
        if (!Number.isNaN(d.getTime())) {
          const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          return { text: s.quotaAt.replace('{time}', time), retry: false };
        }
      }
      return { text: s.quota, retry: false };
    }
    if (kind === 'quota') return { text: s.rate, retry: true };
    if (kind === 'offline' || kind === 'timeout')
      return { text: s.network, retry: true };
    if (kind === 'unauthorized') {
      if (code === 'account_merged' || code === 'signed_out')
        return { text: s.signInRequired, retry: false };
      return { text: s.unauthorized, retry: true };
    }
    if (kind === 'update-required')
      return { text: s.updateRequired, retry: false };
    if (
      kind === 'invalid-request' ||
      code === 'llm_rejected' ||
      code === 'llm_blocked'
    ) {
      return { text: s.rejected, retry: false };
    }
  }
  return { text: s.generic, retry: true };
}
