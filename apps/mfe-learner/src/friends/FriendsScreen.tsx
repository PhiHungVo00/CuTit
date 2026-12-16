import { CuIcon, CuSocialScreen } from '@vietlearning/ui/cu';
import { Link } from 'react-router-dom';
import { useChatUnread } from '../profile/useChatUnread';
import '@vietlearning/ui/cu-social.css';
import { useT as useSettingsT } from '../settings/i18n';
import { FriendsPanel, type FriendsApi } from './FriendsPanel';

/** Màn Bạn bè (tab riêng): FriendsPanel + Cu Tít chào khi chưa có bạn nào. `api` để test tiêm bản giả. */
export function FriendsScreen({ api, messagingEnabled }: { api?: FriendsApi; messagingEnabled?: boolean }) {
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
      <FriendsPanel api={api} messagingEnabled={messagingEnabled} />
    </CuSocialScreen>
  );
}
