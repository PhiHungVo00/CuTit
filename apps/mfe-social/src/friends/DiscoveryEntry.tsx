import { lazy, Suspense } from 'react';
import type { SocialClient } from '../client/types';

const Discovery = lazy(() => import('./Discovery').then(({ FriendDiscovery }) => ({ default: FriendDiscovery })));

/** Một mục (lời mời hoặc gợi ý) cho tab Bạn bè. Nạp lười, không giữ chỗ khi đang tải: tab vẫn hiện danh sách bạn ngay. */
export function FriendDiscovery({ client, only }: { client: SocialClient; only: 'requests' | 'suggestions' }) {
  return (
    <Suspense fallback={null}>
      <Discovery client={client} only={only} />
    </Suspense>
  );
}
