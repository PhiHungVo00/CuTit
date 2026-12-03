import { gatewayBaseUrl } from '@vietlearning/api-client';
import { getAuthSession } from '@vietlearning/api-client/session';
import { createRealtime, createSocialRest } from '@vietlearning/api-client/social';
import type { SocialClient } from '@vietlearning/mfe-social';
import { adaptSocialClient } from './adapter';

/**
 * Điểm DUY NHẤT host cấp client mạng xã hội cho mfe-social (Dự án 4). Chỉ các chunk LƯỜI import tệp này (màn tin nhắn,
 * màn gọi, hỏi số chưa đọc) nên mã client không vào gói đầu. Không dùng `createSocialClient` của api-client: mfe-social
 * đã tự giữ hàng đợi gửi và đồng bộ tin, tạo thêm bộ thứ hai sẽ gửi/bù trùng.
 */
let client: SocialClient | undefined;

export const getSocialClient = (): SocialClient =>
  (client ??= adaptSocialClient({
    rest: createSocialRest(),
    realtime: createRealtime(),
    baseUrl: gatewayBaseUrl,
    onUserChange: (cb) => void getAuthSession().onUserChange(cb)
  }));
