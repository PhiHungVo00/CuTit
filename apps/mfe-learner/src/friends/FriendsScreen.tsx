import type { ReactNode } from 'react';
import { CuIcon, CuSocialScreen } from '@vietlearning/ui/cu';
import { Link } from 'react-router-dom';
import { useChatUnread } from '../profile/useChatUnread';
import '@vietlearning/ui/cu-social.css';
import { useT as useSettingsT } from '../settings/i18n';
import { FriendsPanel, type FriendsApi } from './FriendsPanel';

/**
 * Màn Bạn bè (tab riêng): FriendsPanel + Cu Tít chào khi chưa có bạn nào. `api` để test tiêm bản giả.
 * `requests`, `suggestions` = lời mời đến và gợi ý kết bạn, Host cắm từ mfe-social (hai MFE không import chéo).
 */
export function FriendsScreen({ api, messagingEnabled, requests, suggestions }: { api?: FriendsApi; messagingEnabled?: boolean; requests?: ReactNode; suggestions?: ReactNode }) {
  const t = useSettingsT();
  const unread = useChatUnread();
  return (
    <CuSocialScreen zone="friends" eyebrow={t('friendsEyebrow')} title={t('friendsScreenTitle')}>
      <div className="card flex flex-wrap items-center gap-2">
        {messagingEnabled && (
          <Link to="/tin-nhan" className="cta friends-inbox">
            <CuIcon id="letter-note-prop" viewBox="0 0 100 82" className="size-5" />
            {t('rowMessages')}
            {unread && <span className="dot"><span className="sr-only">{t('rowMessagesDot')}</span></span>}
          </Link>
        )}
        <Link to="/ban-be/tim" className="quiet">{t('rowFindAndRequests')}</Link>
      </div>
      {requests}
      <FriendsPanel api={api} messagingEnabled={messagingEnabled} suggestions={suggestions} />
    </CuSocialScreen>
  );
}
