import { useSyncExternalStore } from 'react';
import { FriendDiscovery } from '@vietlearning/mfe-social';
import { getSocialSnapshot, subscribeSocialClient } from '../../social/client';

/** Lời mời hoặc gợi ý trên tab Bạn bè. Tách tệp để client mạng xã hội chỉ tải sau khi tab đã hiện. */
export default function FriendDiscoveryRoute({ only }: { only: 'requests' | 'suggestions' }) {
  const { client, revision } = useSyncExternalStore(subscribeSocialClient, getSocialSnapshot);
  return <FriendDiscovery key={revision} client={client} only={only} />;
}
