import { lazy, Suspense } from 'react';
import type { SocialClient } from '../client/types';
import { useT } from '../i18n';
import { StatusScreen } from '../privacy/Gate';

const FindFriend = lazy(() => import('./FindFriend').then(({ FindFriendScreen }) => ({ default: FindFriendScreen })));
const Invite = lazy(() => import('./Invite').then(({ InviteScreen }) => ({ default: InviteScreen })));

export function FindFriendScreen({ client }: { client: SocialClient }) {
  const t = useT();
  return (
    <Suspense fallback={<StatusScreen title={t('find.title')} state={{ status: 'loading' }} onRetry={() => undefined} back="/tin-nhan" />}>
      <FindFriend client={client} />
    </Suspense>
  );
}

export function InviteScreen({ client, code }: { client: SocialClient; code?: string }) {
  const t = useT();
  return (
    <Suspense fallback={<StatusScreen title={t('invite.title')} state={{ status: 'loading' }} onRetry={() => undefined} back="/ban-be" />}>
      <Invite client={client} code={code} />
    </Suspense>
  );
}
