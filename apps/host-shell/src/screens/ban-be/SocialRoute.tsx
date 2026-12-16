import { lazy, Suspense, useSyncExternalStore } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { installAvatarLoader } from '../../social/avatarLoader';
import { CreateGroupScreen, FindFriendScreen, InviteScreen, OpenDirectMessageScreen } from '@vietlearning/mfe-social';
import { getSocialSnapshot, subscribeSocialClient } from '../../social/client';
import { useChatEnabled } from '../../social/chatAvailability';
import SocialSoonRoute from './SocialSoonRoute';
// Màn gọi (WebRTC, CallTransport) nạp lười RIÊNG: chunk chat không chứa mã gọi, và gói đầu không thêm mục tải trước nào.
const FriendCallRoute = lazy(() => import('./FriendCallRoute'));
// Mở danh sách tin nhắn không cần bộ soạn, đính kèm hay lịch sử của từng cuộc trò chuyện.
const ChatScreen = lazy(() => import('./ConversationRoute'));
// Chỉ tải thanh tìm và giao diện hộp thư trên đường dẫn danh sách.
const ChatListScreen = lazy(() => import('./ConversationListRoute'));

/**
 * Cổng chung cho các màn chat của mfe-social (Dự án 4): `/tin-nhan` (danh sách), `/tin-nhan/:id` (cuộc trò chuyện),
 * `/ban-be/tim` (thêm bạn), `/moi` và `/moi/:code` (mã mời). Tên khác `ChatRoute` (chat AI Cu Tít, `/hoi-thoai`).
 * Gộp một chunk + route dạng `/tin-nhan/*` để bản đồ route của gói đầu chỉ thêm 3 mục. `/tin-nhan/moi` = tạo nhóm (Task 14).
 */
installAvatarLoader();

export default function SocialRoute() {
  const chatEnabled = useChatEnabled();
  const { pathname } = useLocation();
  const path = pathname.replace(/\/+$/, '');
  // Chặn trước khi đăng ký client. Hai lối kết bạn vẫn hoạt động khi Gateway tắt chat.
  if (!chatEnabled && path !== '/ban-be/tim' && path !== '/moi' && !path.startsWith('/moi/'))
    return <Navigate to="/ban-be" replace />;
  return <SocialScreen path={path} />;
}

function SocialScreen({ path }: { path: string }) {
  const params = useParams();
  const { client, revision } = useSyncExternalStore(subscribeSocialClient, getSocialSnapshot);
  if (path.startsWith('/goi/'))
    return (
      <Suspense fallback={null}>
        <FriendCallRoute />
      </Suspense>
    );
  if (path === '/ban-be/tim') return <FindFriendScreen client={client} />;
  if (path === '/moi' || path.startsWith('/moi/')) return <InviteScreen client={client} code={path.slice(5) || undefined} />;
  if (path === '/tin-nhan/moi') return <CreateGroupScreen client={client} />;
  if (path.startsWith('/tin-nhan/moi/')) return <SocialSoonRoute />; // đường dẫn con chưa có: giữ "sắp có" (cũng giữ hình dạng chunk, gói đầu host không đổi)
  const friendshipId = /^\/tin-nhan\/ban-be\/([0-9a-f-]+)$/i.exec(path)?.[1];
  if (friendshipId) return <OpenDirectMessageScreen client={client} friendshipId={friendshipId} />;
  const id = params['*'];
  return id ? <ChatScreen key={`${revision}:${id}`} client={client} conversationId={id} /> : (
    <Suspense fallback={null}>
      <ChatListScreen key={revision} client={client} />
    </Suspense>
  );
}
