import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { CallScreen } from '@vietlearning/mfe-social';
import { getSocialClient } from '../social/client';
import { callNative } from '../native/call';

/**
 * Màn gọi bạn bè (Dự án 4, Task 15): `/goi/:callId`. Chunk riêng "FriendCallRoute" (khác `CallRoute` = gọi thoại với Cu Tít).
 * `/goi/moi?cid=<cuộc trò chuyện>&video=0|1` = bắt đầu cuộc gọi mới; `/goi/<id>?video=0|1` = vào cuộc gọi sẵn có.
 * `selfId` lấy từ phiên tài khoản (quyết định bên nhường khi hai bên cùng gửi offer). Cầu nối native (dịch vụ nền, loa, quyền) ở ../native/call.
 */
export default function FriendCallRoute() {
  const { callId } = useParams();
  const [q] = useSearchParams();
  const [native] = useState(callNative);
  const [selfId, setSelfId] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    // import lười: không thêm chunk phụ thuộc vào bản đồ tải trước của gói đầu
    void import('@vietlearning/api-client/session')
      .then((m) => m.getAuthSession().info())
      .then((i) => alive && setSelfId(i?.userId ?? ''))
      .catch(() => alive && setSelfId(''));
    return () => {
      alive = false;
    };
  }, []);
  if (selfId === null) return null;
  const video = q.get('video') === '1';
  const cid = q.get('cid');
  return (
    <CallScreen
      // Deep link sang cuộc gọi khác khi đang ở màn gọi: dựng lại màn (dọn cuộc cũ)
      key={`${callId}:${cid ?? ''}`}
      native={native}
      client={getSocialClient()}
      selfId={selfId}
      {...(callId === 'moi' && cid ? { start: { conversationId: cid, kind: video ? ('video' as const) : ('voice' as const) } } : { callId, video })}
    />
  );
}
