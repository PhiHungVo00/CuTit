import { useCallback, useEffect, useState } from 'react';
import { unreadCounts } from '@vietlearning/api-client/feedback';

/**
 * Sự kiện (cửa sổ) báo số góp ý chưa đọc, `detail` = số (nguyên tắc 7: MFE không import chéo; Host nghe cùng tên này để
 * vẽ chấm đỏ ở tab Hồ sơ — host-shell/src/shell/feedbackUnread.ts, giữ hai chuỗi trùng nhau).
 */
export const FEEDBACK_UNREAD_EVENT = 'becutit:feedback-unread';
/** Số lời nhắc về ảnh, tên chưa đóng, `detail` = số. Host nghe cùng tên (host-shell/src/shell/FeedbackDot.tsx), giữ hai chuỗi trùng nhau */
export const PROFILE_NOTICES_EVENT = 'becutit:profile-notices';

/**
 * Số góp ý có lời nhắn chưa đọc. Hỏi Gateway khi mở màn (Hồ sơ) và mỗi khi gọi `refresh()`;
 * lỗi mạng/chưa có phiên ⇒ giữ số cũ, KHÔNG báo lỗi (chấm đỏ chỉ là gợi ý).
 */
export function useFeedbackUnread(): { count: number; profile: number; refresh: () => void } {
  const [count, setCount] = useState(0);
  const [profile, setProfile] = useState(0);
  const refresh = useCallback(() => {
    unreadCounts().then(
      (n) => {
        window.dispatchEvent(new CustomEvent(FEEDBACK_UNREAD_EVENT, { detail: n.count }));
        window.dispatchEvent(new CustomEvent(PROFILE_NOTICES_EVENT, { detail: n.profile }));
      },
      () => undefined
    );
  }, []);
  useEffect(() => {
    const on = (e: Event) => setCount(Number((e as CustomEvent<number>).detail) || 0);
    const onProfile = (e: Event) => setProfile(Number((e as CustomEvent<number>).detail) || 0);
    window.addEventListener(FEEDBACK_UNREAD_EVENT, on);
    window.addEventListener(PROFILE_NOTICES_EVENT, onProfile);
    return () => {
      window.removeEventListener(FEEDBACK_UNREAD_EVENT, on);
      window.removeEventListener(PROFILE_NOTICES_EVENT, onProfile);
    };
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { count, profile, refresh };
}
