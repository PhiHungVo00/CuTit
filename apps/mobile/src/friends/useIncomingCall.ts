import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { createRealtime } from '@vietlearning/api-client/social';
import { CALL_LIMITS } from '@vietlearning/contracts/api/calls';
import type { WsServerFrame } from '@vietlearning/contracts/api/chat-social';
import { session } from '../auth/session';
import { appRealtimeDefaults } from '../update/realtime';
import { social } from './SocialRoutes';
import { invalidateInboxFromRealtime } from './useInboxRealtime';

type Invite = Extract<WsServerFrame, { t: 'call.invite' }>;

export function useIncomingCall(enabled: boolean) {
  const [invite, setInvite] = useState<Invite>();
  const [revision, setRevision] = useState(0);
  useEffect(() => session.onUserChange(() => setRevision(current => current + 1)), []);

  useEffect(() => {
    setInvite(undefined);
    if (!enabled) return;
    const controller = new AbortController();
    let socket: ReturnType<typeof createRealtime> | undefined;
    let expire: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    const read = async () => {
      if (running || socket || controller.signal.aborted) return;
      running = true;
      try {
        const user = await session.info();
        if (user?.kind !== 'account' || controller.signal.aborted) return;
        const me = await social.getSocialMe(controller.signal);
        if (controller.signal.aborted || me.chatAvailable === false || me.ineligible) return;
        socket = createRealtime({
          ...appRealtimeDefaults(),
          getToken: () => session.getAccountToken(user.userId),
          visibility: {
            isVisible: () => AppState.currentState === 'active',
            subscribe: callback => {
              const sub = AppState.addEventListener('change', state => callback(state === 'active'));
              return () => sub.remove();
            },
          },
        });
        // Cùng socket đã xác thực chủ phiên; hộp thư nhận tín hiệu đọc lại,
        // không sao chép payload/tăng số chưa đọc ở phía call.
        let previous = socket.state;
        socket.onState(state => {
          if (state === 'online' && previous !== 'online' &&
              !controller.signal.aborted && AppState.currentState === 'active') {
            invalidateInboxFromRealtime(user.userId);
          }
          previous = state;
        });
        socket.on(frame => {
          if (!controller.signal.aborted && AppState.currentState === 'active') {
            invalidateInboxFromRealtime(user.userId, frame);
          }
          if (frame.t === 'call.invite') {
            clearTimeout(expire);
            setInvite(frame);
            expire = setTimeout(() => setInvite(undefined), CALL_LIMITS.ringMs);
          } else if (frame.t === 'call.end') {
            setInvite(current => current?.callId === frame.callId ? undefined : current);
          }
        });
        socket.connect();
      } catch {
        // Kiểm lại ở lần tiếp theo khi ứng dụng trở lại.
      } finally {
        running = false;
      }
    };
    const app = AppState.addEventListener('change', state => {
      if (state === 'active') void read();
      else setInvite(undefined);
    });
    void read();
    return () => { controller.abort(); app.remove(); socket?.close(); clearTimeout(expire); };
  }, [enabled, revision]);

  return { invite, clear: () => setInvite(undefined), refreshEligibility: () => setRevision(current => current + 1) };
}
