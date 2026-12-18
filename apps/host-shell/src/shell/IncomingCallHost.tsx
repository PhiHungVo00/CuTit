import { clearCallHint, rememberCallHint } from '../native/callHint';
import { useEffect, useState } from 'react';
import { getAuthSession } from '@vietlearning/api-client/session';
import { installAvatarLoader } from '../social/avatarLoader';
import { IncomingCall, type SocialClient } from '@vietlearning/mfe-social';
import { incomingCalls } from '../social/incoming';
import { useChatEnabled } from '../social/chatAvailability';
import { getSocialClient } from '../social/client';

/**
 * Cuộc gọi đến khi app ĐANG MỞ (Dự án 4, spec mục 9). Chunk LƯỜI (App nạp riêng, chỉ khi lối vào chat bật).
 * Chỉ người đủ điều kiện chat mới nối WebSocket: chưa đăng nhập / khách thì không hỏi gì (không tự tạo tài khoản khách);
 * handle, khóa chat, chờ xóa do Gateway trả ở `me().ineligible`. Chặn do Gateway lọc: người bị chặn không phát được
 * `call.invite`. Lúc app ở nền, WebSocket tự đóng và thông báo đẩy lo phần đổ chuông.
 */
export interface IncomingAuth {
  info(): Promise<{ kind: 'guest' | 'account'; userId: string } | null>;
  onUserChange(cb: () => void): () => void;
}

installAvatarLoader();

export default function IncomingCallHost(props: { client?: SocialClient; auth?: IncomingAuth }) {
  const enabled = useChatEnabled();
  const [client] = useState(() => props.client ?? getSocialClient());
  const [auth] = useState<IncomingAuth>(() => props.auth ?? getAuthSession());
  const [inbox, setInbox] = useState<{ calls: ReturnType<typeof incomingCalls>; owner: string } | null>(null);

  useEffect(() => {
    const calls = incomingCalls(client.realtime);
    let alive = true;
    let run = 0;
    let eligible = false;
    // máy chủ đã trả lời "không đủ điều kiện" vì lý do chỉ đổi qua cổng chat: đừng hỏi lại mỗi lần quay lại app.
    // (khóa chat có hạn, chờ xóa đã khôi phục thì tự hết mà không báo sự kiện nào => vẫn hỏi lại)
    let refused = false;
    // Chia sẻ dấu hiệu Android đã có với WebSocket; WebView có thể còn báo visible sau Home.
    const foreground = () => !document.hidden && !document.documentElement.hasAttribute('data-app-background');
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const check = async (retryOnce = true) => {
      clearTimeout(retryTimer);
      const mine = ++run;
      let ok = false;
      let owner = '';
      let why: string | null | undefined;
      try {
        const info = await auth.info();
        if (info?.kind === 'account') {
          owner = info.userId;
          if (!alive || mine !== run) return;
          const me = await client.rest.me();
          why = me.ineligible;
          if (why === 'minor' || why === 'age_unknown') why = me.handle ? null : 'no_handle';
          ok = me.chatAvailable !== false && !why;
        }
      } catch {
        // Nếu có mạng lại ngay trong khoảng hãm 3 giây, thử một lần sau đó; không lặp vô hạn.
        if (retryOnce && alive && mine === run && navigator.onLine && foreground())
          retryTimer = setTimeout(() => { if (foreground() && navigator.onLine) void check(false); }, 3200);
        return;
      }
      if (!alive || mine !== run) return;
      if (!ok && eligible) client.realtime.close();
      eligible = ok;
      refused = why === 'no_handle';
      if (!ok) {
        calls.clear();
        clearCallHint();
      }
      setInbox(ok ? { calls, owner } : null);
      if (ok) client.realtime.connect();
    };
    const retry = () => void (foreground() && !refused && check());
    const gatePassed = () => void (!eligible && check());
    const offUser = auth.onUserChange(() => {
      clearCallHint();
      eligible = false;
      refused = false;
      calls.clear();
      setInbox(null);
      client.realtime.close();
      void check();
    });
    window.addEventListener('online', retry);
    window.addEventListener('becutit:chat-eligible', gatePassed);
    document.addEventListener('visibilitychange', retry);
    document.addEventListener('becutit:app-visibility', retry);
    void check();
    return () => {
      alive = false;
      clearTimeout(retryTimer);
      calls.dispose();
      offUser();
      window.removeEventListener('online', retry);
      window.removeEventListener('becutit:chat-eligible', gatePassed);
      document.removeEventListener('visibilitychange', retry);
      document.removeEventListener('becutit:app-visibility', retry);
      if (eligible) client.realtime.close();
    };
  }, [client, auth]);

  return enabled && inbox ? (
    <IncomingCall client={client} subscribe={inbox.calls.subscribe}
      onAnswer={(callId, cid) => rememberCallHint(callId, cid, inbox.owner)} />
  ) : null;
}
