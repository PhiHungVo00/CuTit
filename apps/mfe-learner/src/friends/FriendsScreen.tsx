import { useState, type ReactNode } from 'react';
import { CuIcon, CuSocialScreen } from '@vietlearning/ui/cu';
import { Link } from 'react-router-dom';
import { useChatUnread } from '../profile/useChatUnread';
import '@vietlearning/ui/cu-social.css';
import { useT as useSettingsT } from '../settings/i18n';
import { useT as useFriendsT } from './i18n';
import { FriendsPanel, type FriendsApi } from './FriendsPanel';

function MsgIcon() {
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

/**
 * Màn Bạn bè (tab riêng): tiêu đề kèm nút Tin nhắn và Thêm bạn, ô tìm, Thi đua nhỏ, Lời mời, Bạn của bạn, Gợi ý.
 * Chưa có bạn nào thì việc chính là gửi link mời (thẻ mời đậm), nên nút Thêm bạn nhạt đi: mỗi lúc một nút đậm.
 * `requests`, `suggestions` = lời mời đến và gợi ý kết bạn, Host cắm từ mfe-social (hai MFE không import chéo).
 */
export function FriendsScreen({ api, messagingEnabled, requests, suggestions }: { api?: FriendsApi; messagingEnabled?: boolean; requests?: ReactNode; suggestions?: ReactNode }) {
  const t = useSettingsT();
  const tf = useFriendsT();
  const unread = useChatUnread();
  const [friends, setFriends] = useState<number | null>(null);
  const [filter, setFilter] = useState('');
  const showSearch = friends !== null && friends > 0;
  const headerActions = (
    <>
      {messagingEnabled && (
        <Link
          data-tour="friends-inbox"
          to="/tin-nhan"
          className="quiet icon-btn friends-inbox"
          aria-label={t('rowMessages')}
          title={t('rowMessages')}
          style={{ position: 'relative', border: 0, background: 'var(--ct-surface-2)', color: 'var(--ct-accent)' }}
        >
          <MsgIcon />
          {unread && (
            <span className="dot" style={{ position: 'absolute', top: 7, right: 7 }}>
              <span className="sr-only">{t('rowMessagesDot')}</span>
            </span>
          )}
        </Link>
      )}
      <Link
        data-tour="friends-find"
        to="/ban-be/tim"
        className={friends === 0 ? 'quiet icon-btn' : 'cta icon-btn'}
        aria-label={t('rowAddFriend')}
        title={t('rowAddFriend')}
        style={friends === 0 ? { border: 0, background: 'var(--ct-surface-2)', color: 'var(--ct-accent)' } : { boxShadow: 'none' }}
      >
        <CuIcon id="add-friend" className="size-5" />
      </Link>
    </>
  );
  return (
    <CuSocialScreen zone="friends" eyebrow={t('friendsEyebrow')} title={t('friendsScreenTitle')} action={headerActions}>
      {showSearch && (
        <div
          role="search"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            minHeight: 48,
            padding: '0 13px',
            borderRadius: 15,
            background: 'var(--ct-surface)',
            border: '1px solid var(--ct-line)',
            color: 'var(--ct-accent)'
          }}
        >
          <SearchIcon />
          <input
            type="search"
            aria-label={tf('filter')}
            placeholder={tf('filter')}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            style={{
              border: 0,
              background: 'transparent',
              outline: 'none',
              width: '100%',
              minWidth: 0,
              padding: '8px 0',
              font: 'inherit',
              color: 'var(--ct-ink)'
            }}
          />
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <Link
          data-tour="friends-compete"
          to="/thi-dua"
          className="quiet"
          style={{ minHeight: 44, padding: '6px 13px', borderRadius: 999, gap: 6, fontSize: 13 }}
        >
          <CuIcon id="sparkle" className="size-4" />
          {t('rowCompete')}
        </Link>
      </div>
      {requests}
      <FriendsPanel
        api={api}
        messagingEnabled={messagingEnabled}
        suggestions={suggestions}
        onCount={setFriends}
        searchQuery={showSearch ? filter : undefined}
      />
    </CuSocialScreen>
  );
}
