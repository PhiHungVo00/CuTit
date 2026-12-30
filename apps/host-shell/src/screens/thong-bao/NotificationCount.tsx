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
    <span
      style={{
        position: 'absolute',
        top: 2,
        right: 2,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 18,
        height: 18,
        padding: '0 4px',
        borderRadius: 999,
        background: '#b83a28',
        color: '#fffdf4',
        border: '1.5px solid #fffefd',
        fontSize: 10,
        fontWeight: 800,
        lineHeight: 1,
        fontVariantNumeric: 'tabular-nums',
        boxShadow: '0 1px 3px rgba(0,0,0,0.22)'
      }}
    >
      <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{t('count', { n: count })}</span>
    </span>
  );
}
