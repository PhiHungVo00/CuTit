import { useState } from 'react';
import { Link } from 'react-router-dom';
import { defineMessages, useUiLanguage } from '@vietlearning/state';
import { CU_CAST, CuProp, CuSprite } from '@vietlearning/ui/cu';
import type { InboxItem } from './inbox';
import { markAllInboxItemsRead, markInboxItemRead, useInbox } from './useInbox';
import './notifications.css';

type FilterKey = 'all' | 'friend' | 'profile' | 'feedback' | 'announcement';

const FILTER_ORDER: Exclude<FilterKey, 'all'>[] = ['friend', 'profile', 'feedback', 'announcement'];

const { useT } = defineMessages({
  title: 'Thông báo',
  unreadCount: 'chưa đọc',
  allCaughtUp: 'Đã xem hết rồi!',
  offlineBadge: 'Ngoại tuyến',
  markAll: 'Đánh dấu đã xem',
  groupNew: 'Mới',
  groupSeen: 'Đã xem',
  filterLabel: 'Lọc thông báo theo loại',
  filterAll: 'Tất cả',
  filterFriend: 'Kết bạn',
  filterProfile: 'Hồ sơ',
  filterFeedback: 'Góp ý',
  filterAnnouncement: 'Bản tin',
  tagFriend: 'Kết bạn',
  tagProfile: 'Hồ sơ',
  tagFeedback: 'Góp ý',
  tagAnnouncement: 'Bản tin',
  actionFriend: 'Xem lời mời',
  actionAvatar: 'Đổi ảnh',
  actionName: 'Đổi tên',
  actionFeedback: 'Xem trả lời',
  actionAnnouncement: 'Mở ngay',
  loading: 'Đang tải thông báo…',
  offline: 'Kết nối mạng để xem thông báo.',
  offlineHint: 'Khi có mạng trở lại, Cu Tít sẽ đưa thư mới cho bạn.',
  retry: 'Thử lại',
  failed: 'Chưa tải được thông báo.',
  failedHint: 'Bạn thử lại sau một chút nhé.',
  empty: 'Bạn chưa có thông báo nào.',
  emptyHint: 'Khi có tin mới, Cu Tít sẽ mang thư tới ngay. Giờ học thêm một bài nhé!',
  emptyCta: 'Học bài ngay',
  friend: '{name} gửi lời mời kết bạn',
  avatar: 'Lời nhắc về ảnh đại diện',
  name: 'Lời nhắc về tên hiển thị',
  feedback: 'Góp ý của bạn đã được trả lời',
  unread: 'Chưa đọc'
}, {
  title: 'Notifications',
  unreadCount: 'unread',
  allCaughtUp: 'All caught up!',
  offlineBadge: 'Offline',
  markAll: 'Mark all read',
  groupNew: 'New',
  groupSeen: 'Seen',
  filterLabel: 'Filter notifications by type',
  filterAll: 'All',
  filterFriend: 'Friends',
  filterProfile: 'Profile',
  filterFeedback: 'Feedback',
  filterAnnouncement: 'News',
  tagFriend: 'Friend',
  tagProfile: 'Profile',
  tagFeedback: 'Feedback',
  tagAnnouncement: 'News',
  actionFriend: 'View request',
  actionAvatar: 'Change photo',
  actionName: 'Change name',
  actionFeedback: 'View reply',
  actionAnnouncement: 'Open now',
  loading: 'Loading notifications…',
  offline: 'Connect to the internet to see notifications.',
  offlineHint: 'Once you are back online, Cu Tit will deliver your latest mail.',
  retry: 'Try again',
  failed: 'Could not load notifications.',
  failedHint: 'Please try again in a moment.',
  empty: 'You have no notifications yet.',
  emptyHint: 'Cu Tit will bring mail as soon as there is news. Ready for a quick lesson?',
  emptyCta: 'Start learning',
  friend: '{name} sent you a friend request',
  avatar: 'Reminder about your profile picture',
  name: 'Reminder about your display name',
  feedback: 'Your feedback has a reply',
  unread: 'Unread'
});

function categoryOf(item: InboxItem): Exclude<FilterKey, 'all'> {
  return item.kind === 'avatar' || item.kind === 'name' ? 'profile' : item.kind;
}

function formatDate(iso: string, lang: 'vi' | 'en'): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  try {
    return new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en-US', { day: '2-digit', month: '2-digit' }).format(ts);
  } catch {
    return '';
  }
}

function KindIcon({ kind }: { kind: InboxItem['kind'] }) {
  if (kind === 'friend') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="9" cy="8.5" r="3.2" />
        <path d="M3.5 19c.6-3.3 2.7-5 5.5-5s4.9 1.7 5.5 5" />
        <path d="M18 8v6m-3-3h6" />
      </svg>
    );
  }
  if (kind === 'avatar') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 8.5h3l1.5-2h7L17 8.5h3a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5Z" />
        <circle cx="12" cy="13.5" r="3.2" />
      </svg>
    );
  }
  if (kind === 'name') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 20h4.5L19 9.5a2 2 0 0 0-2.8-2.8L5.7 17.2 4 20Z" />
        <path d="M13.5 9.5 16.5 12.5" />
      </svg>
    );
  }
  if (kind === 'feedback') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8A2.5 2.5 0 0 1 17.5 17H10l-4.5 3.5V17h0A2.5 2.5 0 0 1 4 14.5v-8Z" />
        <path d="m8.5 10.5 2.4 2.3 4.6-4.6" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 13v-2a1 1 0 0 1 1-1h3l8-4v12l-8-4H5a1 1 0 0 1-1-1Z" />
      <path d="M8 14.5 9.5 19" />
      <path d="M19 9.5a3.5 3.5 0 0 1 0 5" />
    </svg>
  );
}

const FILTER_LABEL_KEY = {
  all: 'filterAll',
  friend: 'filterFriend',
  profile: 'filterProfile',
  feedback: 'filterFeedback',
  announcement: 'filterAnnouncement'
} as const;

const TAG_KEY = {
  friend: 'tagFriend',
  profile: 'tagProfile',
  feedback: 'tagFeedback',
  announcement: 'tagAnnouncement'
} as const;

const ACTION_KEY = {
  friend: 'actionFriend',
  avatar: 'actionAvatar',
  name: 'actionName',
  feedback: 'actionFeedback',
  announcement: 'actionAnnouncement'
} as const;

export default function NotificationsRoute() {
  const t = useT();
  const lang = useUiLanguage();
  const [reloadTick, setReloadTick] = useState(0);
  const [filter, setFilter] = useState<FilterKey>('all');
  const { userId, items, status } = useInbox(reloadTick > 0 ? String(reloadTick) : undefined);

  const totalUnread = items.filter((item) => item.unread).length;
  const markableUnread = items.filter((item) => item.unread && item.kind !== 'feedback').length;

  const countsByCategory = items.reduce<Partial<Record<Exclude<FilterKey, 'all'>, number>>>((acc, item) => {
    const cat = categoryOf(item);
    acc[cat] = (acc[cat] ?? 0) + 1;
    return acc;
  }, {});
  const presentCategories = FILTER_ORDER.filter((cat) => (countsByCategory[cat] ?? 0) > 0);
  const activeFilter: FilterKey = filter === 'all' || (countsByCategory[filter] ?? 0) > 0 ? filter : 'all';

  const visibleItems = activeFilter === 'all' ? items : items.filter((item) => categoryOf(item) === activeFilter);
  const newItems = visibleItems.filter((item) => item.unread);
  const seenItems = visibleItems.filter((item) => !item.unread);

  const renderCard = (item: InboxItem) => {
    const cat = categoryOf(item);
    const [title, body] = item.kind === 'announcement' ? item[lang] : [
      item.kind === 'friend' ? t('friend', { name: item.name }) : t(item.kind),
      item.kind === 'feedback' ? item.body : ''
    ];
    const dateText = formatDate(item.at, lang);
    return (
      <li key={item.id} className="cu-notif-item">
        <Link
          to={item.to}
          data-kind={item.kind}
          onClick={() => markInboxItemRead(userId, item)}
          className={`cu-notif-card${item.unread ? ' cu-notif-card--unread' : ''}`}
        >
          <span className="cu-notif-icon">
            <KindIcon kind={item.kind} />
            {item.unread && <span className="cu-notif-dot" aria-hidden="true" />}
          </span>
          <span className="cu-notif-body">
            <span className="cu-notif-meta">
              <span className="cu-notif-tag">{t(TAG_KEY[cat])}</span>
              {item.unread && <span className="cu-notif-unread-label">{t('unread')}</span>}
              {dateText && <time className="cu-notif-time" dateTime={item.at}>{dateText}</time>}
            </span>
            <span className="cu-notif-card-title">{title}</span>
            {body && <span className="cu-notif-card-desc">{body}</span>}
            <span className="cu-notif-action-row">
              <span className="cu-notif-action">
                {t(ACTION_KEY[item.kind])}
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 12h14m-6-6 6 6-6 6" />
                </svg>
              </span>
            </span>
          </span>
        </Link>
      </li>
    );
  };

  return (
    <div className="cu cu-screen cu-notif-screen" style={{ minHeight: '100dvh' }}>
      <CuSprite />
      <div className="workspace cu-notif-ws">
        <header className="cu-notif-hero">
          <div className="cu-notif-hero-main">
            <h1 id="view-title" className="cu-notif-title">{t('title')}</h1>
            <div className="cu-notif-stat-row">
              {status === 'offline' ? (
                <span className="cu-notif-stat cu-notif-stat--calm">{t('offlineBadge')}</span>
              ) : totalUnread > 0 ? (
                <span className="cu-notif-stat">
                  <span className="cu-notif-stat-dot" aria-hidden="true" />
                  <span className="cu-notif-stat-num">{totalUnread > 99 ? '99+' : totalUnread}</span>
                  <span>{t('unreadCount')}</span>
                </span>
              ) : status === 'ready' && items.length > 0 ? (
                <span className="cu-notif-stat cu-notif-stat--calm">{t('allCaughtUp')}</span>
              ) : null}
              {status === 'ready' && markableUnread > 0 && (
                <button
                  type="button"
                  className="cu-notif-mark-all"
                  onClick={() => markAllInboxItemsRead(userId, items)}
                >
                  {t('markAll')}
                </button>
              )}
            </div>
          </div>
          <div className="cu-notif-art" aria-hidden="true">
            <img className="cu-notif-mascot" src={CU_CAST.wave} alt="" width={114} height={114} />
            <CuProp id="letter-note" className="cu-notif-letter" />
          </div>
        </header>

        {status === 'loading' ? (
          <div role="status">
            <p className="sr-only">{t('loading')}</p>
            <div className="cu-notif-skel-list" aria-hidden="true">
              <div className="cu-notif-skel" />
              <div className="cu-notif-skel" />
              <div className="cu-notif-skel" />
            </div>
          </div>
        ) : status === 'offline' || status === 'error' ? (
          <div className="cu-notif-state">
            <img className="cu-notif-state-img" src={CU_CAST.think} alt="" width={112} height={112} />
            <p className="cu-notif-state-title" role="status">{t(status === 'error' ? 'failed' : 'offline')}</p>
            <p className="cu-notif-state-copy">{t(status === 'error' ? 'failedHint' : 'offlineHint')}</p>
            <button type="button" className="cta cu-notif-state-btn" onClick={() => setReloadTick((n) => n + 1)}>
              {t('retry')}
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="cu-notif-state">
            <img className="cu-notif-state-img" src={CU_CAST.happy} alt="" width={112} height={112} />
            <p className="cu-notif-state-title" role="status">{t('empty')}</p>
            <p className="cu-notif-state-copy">{t('emptyHint')}</p>
            <Link to="/" className="cta cu-notif-state-btn">
              {t('emptyCta')}
            </Link>
          </div>
        ) : (
          <>
            {presentCategories.length >= 2 && (
              <div className="cu-notif-filters" role="group" aria-label={t('filterLabel')}>
                <button
                  type="button"
                  className="cu-notif-chip"
                  aria-pressed={activeFilter === 'all'}
                  onClick={() => setFilter('all')}
                >
                  <span>{t(FILTER_LABEL_KEY.all)}</span>
                  <span className="cu-notif-chip-count">{items.length}</span>
                </button>
                {presentCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className="cu-notif-chip"
                    aria-pressed={activeFilter === cat}
                    onClick={() => setFilter(cat)}
                  >
                    <span>{t(FILTER_LABEL_KEY[cat])}</span>
                    <span className="cu-notif-chip-count">{countsByCategory[cat] ?? 0}</span>
                  </button>
                ))}
              </div>
            )}

            {newItems.length > 0 && (
              <section className="cu-notif-group" aria-labelledby="cu-notif-new-head">
                <h2 id="cu-notif-new-head" className="cu-notif-group-head">
                  <span>{t('groupNew')}</span>
                  <span className="cu-notif-group-badge cu-notif-group-badge--new">{newItems.length}</span>
                </h2>
                <ul className="cu-notif-list">{newItems.map(renderCard)}</ul>
              </section>
            )}

            {seenItems.length > 0 && (
              <section className="cu-notif-group" aria-labelledby="cu-notif-seen-head">
                <h2 id="cu-notif-seen-head" className="cu-notif-group-head">
                  <span>{t('groupSeen')}</span>
                  <span className="cu-notif-group-badge">{seenItems.length}</span>
                </h2>
                <ul className="cu-notif-list">{seenItems.map(renderCard)}</ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
