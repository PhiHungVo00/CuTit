import { GatewayRequestError } from '@vietlearning/api-client';
import { getUiLanguage } from '../i18n';
import { serviceMessages } from '../shell/serviceStatus';

const TEXT = {
  vi: {
    busy: 'Cu Tít đang bận, thử lại sau ít giây',
    quota: 'Hết lượt hôm nay, có lượt mới lúc 0 giờ',
    globalQuota: 'Hôm nay nhiều bạn học quá, Cu Tít nghỉ một chút',
    rate: 'Bạn gửi hơi nhanh. Chờ vài giây rồi thử lại nhé.',
    network: 'Không kết nối được máy chủ',
    unauthorized: 'Phiên đăng nhập chưa sẵn sàng. Thử lại nhé.',
    updateRequired: 'Cần cập nhật ứng dụng để tiếp tục trò chuyện.',
    rejected: 'Cu Tít không xử lý được tin này. Hãy thử nội dung khác.',
    generic: 'Có lỗi xảy ra. Vui lòng thử lại.',
  },
  en: {
    busy: 'Cu Tít is busy, try again in a few seconds',
    quota: 'No turns left today — new turns arrive at midnight',
    globalQuota: 'So many learners today — Cu Tít is taking a short rest',
    rate: 'You’re sending a bit fast. Wait a few seconds and try again.',
    network: 'Can’t reach the server',
    unauthorized: 'Your session isn’t ready yet. Please try again.',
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
      return {
        text: details?.scope === 'global' ? s.globalQuota : s.quota,
        retry: false,
      };
    }
    if (kind === 'quota') return { text: s.rate, retry: true };
    if (kind === 'offline' || kind === 'timeout')
      return { text: s.network, retry: true };
    if (kind === 'unauthorized') return { text: s.unauthorized, retry: true };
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
