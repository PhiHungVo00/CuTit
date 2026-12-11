import { useState } from 'react';
import { CuTit } from '@vietlearning/ui';
import { CuSocialScreen } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-social.css';
import { useT as useSettingsT } from '../settings/i18n';
import { FriendsPanel, type FriendsApi } from './FriendsPanel';

/** Màn Bạn bè (tab riêng): FriendsPanel + Cu Tít chào khi chưa có bạn nào. `api` để test tiêm bản giả. */
export function FriendsScreen({ api, messagingEnabled }: { api?: FriendsApi; messagingEnabled?: boolean }) {
  const t = useSettingsT();
  const [empty, setEmpty] = useState(false);
  return (
    <CuSocialScreen zone="friends" eyebrow={t('friendsEyebrow')} title={t('friendsScreenTitle')}>
      {empty && (
        <div className="card friend-hello">
          <CuTit mood="chao" size={112} />
          <p className="m-0">{t('friendsEmpty')}</p>
        </div>
      )}
      <FriendsPanel api={api} messagingEnabled={messagingEnabled} onData={(d) => setEmpty(d.friends.length === 0)} />
    </CuSocialScreen>
  );
}
