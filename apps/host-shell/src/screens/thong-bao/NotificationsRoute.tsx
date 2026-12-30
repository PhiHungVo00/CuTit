import { Link } from 'react-router-dom';
import { defineMessages, useUiLanguage } from '@vietlearning/state';
import { CuFrame, CuIcon } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import { markInboxItemRead, useInbox } from './useInbox';

const { useT } = defineMessages({
  title: 'Thông báo',
  loading: 'Đang tải thông báo…',
  offline: 'Kết nối mạng để xem thông báo.',
  empty: 'Bạn chưa có thông báo nào.',
  friend: '{name} gửi lời mời kết bạn',
  avatar: 'Lời nhắc về ảnh đại diện',
  name: 'Lời nhắc về tên hiển thị',
  feedback: 'Góp ý của bạn đã được trả lời',
  unread: 'Chưa đọc'
}, {
  title: 'Notifications',
  loading: 'Loading notifications…',
  offline: 'Connect to the internet to see notifications.',
  empty: 'You have no notifications yet.',
  friend: '{name} sent you a friend request',
  avatar: 'Reminder about your profile picture',
  name: 'Reminder about your display name',
  feedback: 'Your feedback has a reply',
  unread: 'Unread'
});

export default function NotificationsRoute() {
  const t = useT();
  const lang = useUiLanguage();
  const { userId, items, status } = useInbox();
  return (
    <CuFrame zone="passport" title={t('title')} steadyPanel>
      {status !== 'ready' || items.length === 0 ? (
        <p className="note" role="status">{t(status === 'ready' ? 'empty' : status)}</p>
      ) : (
        <ul className="m-0 grid list-none gap-2 p-0">
          {items.map((item) => {
            const [title, body] = item.kind === 'announcement' ? item[lang] : [
              item.kind === 'friend' ? t('friend', { name: item.name }) : t(item.kind),
              item.kind === 'feedback' ? item.body : ''
            ];
            return (
              <li key={item.id} className="min-w-0 border-t border-line">
                <Link to={item.to} onClick={() => markInboxItemRead(userId, item)}
                  className="flex min-h-12 items-center gap-2 px-2 py-3 text-ink">
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    <span className="block font-extrabold">{title}</span>
                    {body && <span className="block">{body}</span>}
                    {item.unread && <span className="block text-sm font-bold">{t('unread')}</span>}
                  </span>
                  <CuIcon id="back" className="size-4 shrink-0 rotate-180" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </CuFrame>
  );
}
