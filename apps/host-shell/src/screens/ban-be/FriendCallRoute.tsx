import { takeCallHint } from '../../native/callHint';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { CallScreen, type CallSession } from '@vietlearning/mfe-social';
import { getSocialClient } from '../../social/client';
import { callNative } from '../../native/call';
import { installAvatarLoader } from '../../social/avatarLoader';

installAvatarLoader();

/**
 * Màn gọi bạn bè (Dự án 4, Task 15): `/goi/:callId`. Chunk riêng "FriendCallRoute" (khác `CallRoute` = gọi thoại với Cu Tít).
 * `/goi/moi?cid=<cuộc trò chuyện>&video=0|1` = bắt đầu cuộc gọi mới; `/goi/<id>?video=0|1` = vào cuộc gọi sẵn có.
 * `selfId` lấy từ phiên tài khoản (quyết định bên nhường khi hai bên cùng gửi offer). Cầu nối native (dịch vụ nền, loa, quyền) ở ../native/call.
 */
export default function FriendCallRoute() {
  const { callId } = useParams();
  const [q, setQuery] = useSearchParams();
  // Liên kết cũ vẫn tới đúng cuộc. Tuyệt đối không dùng danh tính từ URL để vẽ tên hay tải ảnh.
  useEffect(() => {
    if (!q.has('name') && !q.has('uid')) return;
    const safe = new URLSearchParams(q);
    safe.delete('name');
    safe.delete('uid');
    setQuery(safe, { replace: true });
  }, [q, setQuery]);
  const [native] = useState(callNative);
  const [user, setUser] = useState<{ callId?: string; selfId: string; conversationId?: string }>();
  const [session, setSession] = useState<CallSession>();
  useEffect(() => {
    let alive = true;
    // import lười: không thêm chunk phụ thuộc vào bản đồ tải trước của gói đầu
    void import('@vietlearning/api-client/session')
      .then((m) => {
        const auth = m.getAuthSession();
        if (alive) setSession(auth);
        return auth.info();
      })
      .then((i) => {
        if (alive) setUser({ callId, selfId: i?.userId ?? '', conversationId: takeCallHint(callId, i?.kind === 'account' ? i.userId : null) });
      })
      .catch(() => alive && setUser({ callId, selfId: '' }));
    return () => {
      alive = false;
    };
  }, [callId]);
  if (!user || user.callId !== callId) return null;
  const video = q.get('video') === '1';
  const cid = q.get('cid');
  return (
    <CallScreen
      // Deep link sang cuộc gọi khác khi đang ở màn gọi: dựng lại màn (dọn cuộc cũ)
      key={`${callId}:${cid ?? ''}:${video ? 1 : 0}`}
      native={native}
      session={session}
      client={getSocialClient()}
      selfId={user.selfId}
      invitedConversationId={user.conversationId}
      {...(callId === 'moi' && cid ? { start: { conversationId: cid, kind: video ? ('video' as const) : ('voice' as const) } } : { callId, video })}
    />
  );
}
