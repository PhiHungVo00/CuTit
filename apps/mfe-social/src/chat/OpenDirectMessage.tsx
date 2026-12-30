import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState } from '@vietlearning/ui';
import { errCode, isOffline, isUnavailable } from '../client/errors';
import type { SocialClient } from '../client/types';
import { useT } from '../i18n';
import { useT as usePeerT } from './openDirectI18n';
import { Gate, StatusScreen } from '../privacy/Gate';
import { ScreenFrame, secondaryBtn } from '../ui';

function Open({ client, friendshipId }: { client: SocialClient; friendshipId: string }) {
  const t = useT();
  const tp = usePeerT();
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<{ peerUnavailable: boolean; offline: boolean; unavailable: boolean }>();

  useEffect(() => {
    let active = true;
    client.rest.createDm(friendshipId).then(
      (conversation) => {
        if (active) navigate(`/tin-nhan/${conversation.id}`, { replace: true });
      },
      (error: unknown) => {
        if (active) setFailure({ peerUnavailable: errCode(error) === 'peer_unavailable', offline: isOffline(error), unavailable: isUnavailable(error) });
      }
    );
    return () => {
      active = false;
    };
  }, [attempt, client, friendshipId, navigate]);

  const retry = () => {
    setFailure(undefined);
    setAttempt((n) => n + 1);
  };

  // Gateway cố ý trả MỘT lỗi cho mọi lý do ở phía người kia. Chỉ gợi ý cách gỡ hay gặp nhất, không khẳng định lý do.
  if (failure?.peerUnavailable) {
    return (
      <ScreenFrame title={t('list.title')} back="/ban-be">
        <EmptyState
          mood="buon"
          cast="think"
          tone="error"
          title={tp('peerUnavailable')}
          body={tp('peerHint')}
          action={
            <button type="button" className={secondaryBtn} onClick={retry}>
              {t('retry')}
            </button>
          }
        />
      </ScreenFrame>
    );
  }
  return (
    <StatusScreen
      title={t('list.title')}
      back="/ban-be"
      state={failure ? { status: 'error', ...failure } : { status: 'loading' }}
      onRetry={retry}
    />
  );
}

export function OpenDirectMessageScreen({ client, friendshipId }: { client: SocialClient; friendshipId: string }) {
  const t = useT();
  return (
    <Gate client={client} title={t('list.title')}>
      <Open key={friendshipId} client={client} friendshipId={friendshipId} />
    </Gate>
  );
}
