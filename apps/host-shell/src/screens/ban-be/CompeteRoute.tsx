import { CompeteScreen } from '@vietlearning/mfe-learner';
import { useChatEnabled } from '../../social/chatAvailability';

/** Màn Thi đua (/thi-dua) — ghép từ các khối sẵn có trong mfe-learner/src/friends, nạp lười. */
export default function CompeteRoute() {
  const chatEnabled = useChatEnabled();
  return <CompeteScreen messagingEnabled={chatEnabled} />;
}
