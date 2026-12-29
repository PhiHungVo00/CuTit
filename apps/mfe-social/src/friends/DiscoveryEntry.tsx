import { lazy, Suspense } from 'react';
import type { SocialClient } from '../client/types';

const Discovery = lazy(() => import('./Discovery').then(({ FriendDiscovery }) => ({ default: FriendDiscovery })));

/** Lời mời + gợi ý cho tab Bạn bè. Nạp lười, không giữ chỗ khi đang tải: tab vẫn hiện danh sách bạn ngay. */
export function FriendDiscovery({ client }: { client: SocialClient }) {
  return (
    <Suspense fallback={null}>
      <Discovery client={client} quiet />
    </Suspense>
  );
}
