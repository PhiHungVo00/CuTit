import { lazy, Suspense } from 'react';
import type { SocialClient } from '../client/types';
import { StatusScreen } from '../privacy/Gate';
import { useT } from '../i18n';

const Create = lazy(() => import('./CreateGroup').then((m) => ({ default: m.CreateGroupScreen })));

/** Cửa vào tạo nhóm: màn thật nạp lười (cùng chuỗi group.*) để chunk chat không phình. */
export function CreateGroupScreen({ client }: { client: SocialClient }) {
  const t = useT();
  return (
    <Suspense fallback={<StatusScreen title={t('group.create')} state={{ status: 'loading' }} onRetry={() => undefined} back="/tin-nhan" />}>
      <Create client={client} />
    </Suspense>
  );
}
