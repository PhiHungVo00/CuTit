import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { unreadCounts } from '@vietlearning/api-client/feedback';
import { useUiLanguage } from '@vietlearning/state';
import { useLocation } from 'react-router-dom';
import { SOCIAL_ENTRY_ENABLED } from '../social/flag';
import ChatUnreadProbe from './ChatUnreadProbe';

/**
 * Chấm đỏ trên tab Hồ sơ khi có góp ý có lời nhắn chưa đọc (dự án 5a). Chunk LƯỜI (App nạp sau lần vẽ đầu) nên không
 * tốn gói đầu: dựng bằng portal vào biểu tượng của tab (TabBar không phải biết gì về Góp ý).
 *
 * Số chưa đọc: hỏi Gateway MỘT lần khi mở app (chỉ khi online; lỗi/chưa có phiên ⇒ im lặng, chấm đỏ chỉ là gợi ý),
 * rồi theo sự kiện `becutit:feedback-unread` (detail = số) do mfe-learner phát khi mở Hồ sơ / đọc xong một góp ý.
 * MFE không import chéo nên hai bên chỉ thống nhất tên sự kiện (mfe-learner/src/feedback/useFeedbackUnread.ts).
 */
export const FEEDBACK_UNREAD_EVENT = 'becutit:feedback-unread';
/** Lời nhắc về ảnh, tên chưa đóng (mfe-learner phát khi mở Hồ sơ) */
export const PROFILE_NOTICES_EVENT = 'becutit:profile-notices';
const LABEL = { vi: 'Có tin mới', en: 'New message' } as const;

export default function FeedbackDot() {
  const [hasUnread, setHasUnread] = useState(false);
  const [hasNotice, setHasNotice] = useState(false);
  const lang = useUiLanguage();
  const { pathname } = useLocation();
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => {
    // Kết quả lúc mở app hết hiệu lực khi đã nhận sự kiện mới hoặc khi component unmount.
    let acceptInitialCount = true;
    const onUnread = (event: Event) => {
      acceptInitialCount = false;
      setHasUnread(Number((event as CustomEvent<number>).detail) >= 1);
    };
    const onNotice = (event: Event) => setHasNotice(Number((event as CustomEvent<number>).detail) >= 1);
    window.addEventListener(FEEDBACK_UNREAD_EVENT, onUnread);
    window.addEventListener(PROFILE_NOTICES_EVENT, onNotice);
    if (navigator.onLine) {
      unreadCounts().then(
        ({ count, profile }) => {
          if (!acceptInitialCount) return;
          setHasUnread(count > 0);
          setHasNotice(profile > 0);
        },
        () => undefined
      );
    }
    return () => {
      acceptInitialCount = false;
      window.removeEventListener(FEEDBACK_UNREAD_EVENT, onUnread);
      window.removeEventListener(PROFILE_NOTICES_EVENT, onNotice);
    };
  }, []);

  // Tìm biểu tượng tab SAU khi vẽ xong (effect): ra khỏi màn tập trung thì TabBar mới mount cùng lượt commit
  useEffect(() => {
    setHost(document.querySelector('.tabbar a[href="/ho-so"] .tab-icon'));
  }, [pathname]);
  // Hộp thư ở Bạn bè: vẫn dùng chunk nền đã có, nhưng chỉ hỏi khi vào đúng mục.
  return (
    <>
      {SOCIAL_ENTRY_ENABLED && /^\/ban-be\/?$/.test(pathname) && <ChatUnreadProbe />}
      {host && (hasUnread || hasNotice) && createPortal(
        <>
          <span aria-hidden="true" style={{ position: 'absolute', top: 0, right: -3, width: 10, height: 10, borderRadius: '50%', background: '#C0553A' }} />
          <span className="sr-only">{LABEL[lang]}</span>
        </>,
        host
      )}
    </>
  );
}
