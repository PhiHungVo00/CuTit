import { GatewayRequestError } from '@vietlearning/api-client';

export function chatFailure(error: unknown): { text: string; retry: boolean } {
  if (error instanceof GatewayRequestError) {
    const { kind, code, details } = error;
    if (code === 'llm_busy')
      return { text: 'Cu Tít đang bận, thử lại sau ít giây', retry: true };
    if (code === 'quota_exceeded' || (kind === 'quota' && !code)) {
      return {
        text:
          details?.scope === 'global'
            ? 'Hôm nay nhiều bạn học quá, Cu Tít nghỉ một chút'
            : 'Hết lượt hôm nay, có lượt mới lúc 0 giờ',
        retry: false,
      };
    }
    if (kind === 'quota')
      return {
        text: 'Bạn gửi hơi nhanh. Chờ vài giây rồi thử lại nhé.',
        retry: true,
      };
    if (kind === 'offline' || kind === 'timeout')
      return { text: 'Không kết nối được máy chủ', retry: true };
    if (kind === 'unauthorized')
      return {
        text: 'Phiên đăng nhập chưa sẵn sàng. Thử lại nhé.',
        retry: true,
      };
    if (kind === 'update-required')
      return {
        text: 'Cần cập nhật ứng dụng để tiếp tục trò chuyện.',
        retry: false,
      };
    if (
      kind === 'invalid-request' ||
      code === 'llm_rejected' ||
      code === 'llm_blocked'
    ) {
      return {
        text: 'Cu Tít không xử lý được tin này. Hãy thử nội dung khác.',
        retry: false,
      };
    }
  }
  return { text: 'Có lỗi xảy ra. Vui lòng thử lại.', retry: true };
}
