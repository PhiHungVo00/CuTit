import { lazy, Suspense } from 'react';
import type { SocialClient } from '../client/types';
import { useT } from '../i18n';
import { StatusScreen } from '../privacy/Gate';

const OpenDirectMessage = lazy(() => import('./OpenDirectMessage').then((module) => ({ default: module.OpenDirectMessageScreen })));

export function OpenDirectMessageScreen({ client, friendshipId }: { client: SocialClient; friendshipId: string }) {
  const t = useT();
  return (
    <Suspense fallback={<StatusScreen title={t('list.title')} state={{ status: 'loading' }} onRetry={() => undefined} back="/ban-be" />}>
      <OpenDirectMessage client={client} friendshipId={friendshipId} />
    </Suspense>
  );
}
