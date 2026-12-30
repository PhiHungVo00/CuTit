import { useState, type ReactNode } from 'react';
import { CuIcon, CuSocialScreen } from '@vietlearning/ui/cu';
import { Link } from 'react-router-dom';
import { useChatUnread } from '../profile/useChatUnread';
import '@vietlearning/ui/cu-social.css';
import { useT as useSettingsT } from '../settings/i18n';
import { FriendsPanel, type FriendsApi } from './FriendsPanel';

/**
 * Màn Bạn bè (tab riêng): FriendsPanel + Cu Tít chào khi chưa có bạn nào. `api` để test tiêm bản giả.
 * Chưa có bạn nào thì việc chính là gửi link mời (thẻ mời đậm), nên nút Thêm bạn nhạt đi: mỗi lúc một nút đậm.
 * `requests`, `suggestions` = lời mời đến và gợi ý kết bạn, Host cắm từ mfe-social (hai MFE không import chéo).
 */
export function FriendsScreen({ api, messagingEnabled, requests, suggestions }: { api?: FriendsApi; messagingEnabled?: boolean; requests?: ReactNode; suggestions?: ReactNode }) {
  const t = useSettingsT();
  const unread = useChatUnread();
  const [friends, setFriends] = useState<number | null>(null);
  return (
    <CuSocialScreen zone="friends" eyebrow={t('friendsEyebrow')} title={t('friendsScreenTitle')}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Link data-tour="friends-find" to="/ban-be/tim" className={friends === 0 ? 'quiet' : 'cta'} style={{ flex: '1 1 130px', gap: 8 }}>
          <CuIcon id="add-friend" className="size-5" />
          {t('rowAddFriend')}
        </Link>
        {messagingEnabled && (
          <Link data-tour="friends-inbox" to="/tin-nhan" className="quiet friends-inbox" style={{ flex: '1 1 130px', gap: 8 }}>
            <CuIcon id="letter-note-prop" viewBox="0 0 100 82" className="size-5" />
            {t('rowMessages')}
            {unread && <span className="dot"><span className="sr-only">{t('rowMessagesDot')}</span></span>}
          </Link>
        )}
        <Link data-tour="friends-compete" to="/thi-dua" className="quiet" style={{ flex: '1 1 130px', gap: 8 }}>
          <CuIcon id="sparkle" className="size-5" />
          {t('rowCompete')}
        </Link>
      </div>
      {requests}
      <FriendsPanel api={api} messagingEnabled={messagingEnabled} suggestions={suggestions} onCount={setFriends} />
    </CuSocialScreen>
  );
}
