import { useEffect, useState } from 'react';
import { getAuthSession } from '@vietlearning/api-client/session';
import { IncomingCall, type SocialClient } from '@vietlearning/mfe-social';
import { getSocialClient } from '../social/client';

/**
 * Cuộc gọi đến khi app ĐANG MỞ (Dự án 4, spec mục 9). Chunk LƯỜI (FeedbackDot nạp sau lần vẽ đầu, chỉ khi lối vào chat bật).
 * Chỉ người đủ điều kiện chat mới nối WebSocket: chưa đăng nhập / khách thì không hỏi gì (không tự tạo tài khoản khách);
 * tuổi, handle, khóa chat, chờ xóa do Gateway trả ở `me().ineligible`. Chặn do Gateway lọc: người bị chặn không phát được
 * `call.invite`. Lúc app ở nền, WebSocket tự đóng và thông báo đẩy lo phần đổ chuông.
 */
export interface IncomingAuth {
  info(): Promise<{ kind: 'guest' | 'account' } | null>;
  onUserChange(cb: () => void): () => void;
}

export default function IncomingCallHost(props: { client?: SocialClient; auth?: IncomingAuth }) {
  const [client] = useState(() => props.client ?? getSocialClient());
  const [auth] = useState<IncomingAuth>(() => props.auth ?? getAuthSession());
  const [on, setOn] = useState(false);

  useEffect(() => {
    let alive = true;
    let run = 0;
    let eligible = false;
    let refused = false; // máy chủ đã trả lời "không đủ điều kiện": đừng hỏi lại mỗi lần quay lại app
    const check = async () => {
      const mine = ++run;
      let ok = false;
      try {
        if ((await auth.info())?.kind === 'account') ok = !(await client.rest.me()).ineligible;
      } catch {
        return; // mất mạng / máy chủ lỗi: thử lại ở sự kiện kế tiếp
      }
      if (!alive || mine !== run) return;
      eligible = ok;
      refused = !ok;
      setOn(ok);
      if (ok) client.realtime.connect();
    };
    const retry = () => void (!eligible && !refused && check());
    const gatePassed = () => void (!eligible && check());
    const offUser = auth.onUserChange(() => {
      eligible = false;
      refused = false;
      setOn(false);
      client.realtime.close();
      void check();
    });
    window.addEventListener('online', retry);
    window.addEventListener('becutit:chat-eligible', gatePassed);
    document.addEventListener('visibilitychange', retry);
    void check();
    return () => {
      alive = false;
      offUser();
      window.removeEventListener('online', retry);
      window.removeEventListener('becutit:chat-eligible', gatePassed);
      document.removeEventListener('visibilitychange', retry);
      if (eligible) client.realtime.close();
    };
  }, [client, auth]);

  return on ? <IncomingCall client={client} /> : null;
}
