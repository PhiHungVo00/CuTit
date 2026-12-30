import { useLocation } from 'react-router-dom';
import { defineMessages } from '@vietlearning/state';
import { useInbox } from './useInbox';

const { useT } = defineMessages(
  { count: '{n} chưa đọc' },
  { count: '{n} unread' }
);

export default function NotificationCount() {
  const t = useT();
  const { key } = useLocation();
  const { items } = useInbox(key);
  const count = items.filter((item) => item.unread).length;
  if (!count) return null;
  return (
    <span className="rounded-lg bg-surface-2 px-2 py-1 tabular-nums">
      <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{t('count', { n: count })}</span>
    </span>
  );
}
