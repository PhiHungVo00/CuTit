import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { createRealtime } from '@vietlearning/api-client/social';
import { CALL_LIMITS } from '@vietlearning/contracts/api/calls';
import type { WsServerFrame } from '@vietlearning/contracts/api/chat-social';
import { isAudioBusy } from '@vietlearning/shared/audio/focus';
import { playSfx } from '../audio/appAudio';
import { session } from '../auth/session';
import { realtimeTokens } from '../auth/realtimeTokens';
import { getDeviceSettings } from '../more/deviceSettings';
import { appRealtimeDefaults } from '../update/realtime';
import { social } from './SocialRoutes';
import {
  invalidateInboxFromRealtime,
  publishRealtimeConnectionState,
} from './useInboxRealtime';

type Invite = Extract<WsServerFrame, { t: 'call.invite' }>;

/** Nhịp lặp chuông gọi đến (0,5s âm thông báo + 2,5s nghỉ, khớp web `ringtone.ts`). */
const RING_INTERVAL_MS = 3000;
/** Thử lại có giới hạn khi đọc phiên / quyền chat lỗi tạm thời. */
const RETRY_DELAYS_MS = [2000, 5000, 15000] as const;

export function useIncomingCall(enabled: boolean) {
  const [invite, setInvite] = useState<Invite>();
  const [revision, setRevision] = useState(0);
  const stopRingRef = useRef<() => void>(() => undefined);
  useEffect(() => session.onUserChange(() => setRevision(current => current + 1)), []);

  useEffect(() => {
    setInvite(undefined);
    if (!enabled) return;
    const controller = new AbortController();
    let socket: ReturnType<typeof createRealtime> | undefined;
    let expire: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retryCount = 0;
    let appActive = AppState.currentState === 'active';
    let ringTimer: ReturnType<typeof setInterval> | undefined;
    let activeUserId: string | undefined;
    let activeInviteId: string | undefined;
    let running = false;

    const clearRetry = () => {
      if (retryTimer !== undefined) {
        clearTimeout(retryTimer);
        retryTimer = undefined;
      }
    };

    const scheduleRetry = () => {
      if (
        controller.signal.aborted ||
        socket ||
        !appActive ||
        retryTimer !== undefined ||
        retryCount >= RETRY_DELAYS_MS.length
      ) {
        return;
      }
      const delay = RETRY_DELAYS_MS[retryCount];
      retryCount += 1;
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        void read();
      }, delay);
    };

    const stopRing = () => {
      if (ringTimer !== undefined) {
        clearInterval(ringTimer);
        ringTimer = undefined;
      }
    };
    stopRingRef.current = stopRing;

    const canRing = () =>
      !controller.signal.aborted &&
      appActive &&
      socket?.state === 'online' &&
      getDeviceSettings().sfx &&
      !isAudioBusy();

    const startRing = (expiresAt: number) => {
      stopRing();
      if (!canRing() || Date.now() >= expiresAt) return;
      playSfx('thong_bao');
      ringTimer = setInterval(() => {
        if (!canRing() || Date.now() >= expiresAt) {
          stopRing();
          return;
        }
        playSfx('thong_bao');
      }, RING_INTERVAL_MS);
    };

    const read = async () => {
      if (running || socket || controller.signal.aborted || session.blockedReason?.()) return;
      clearRetry();
      running = true;
      try {
        const user = await session.info();
        if (user?.kind !== 'account' || controller.signal.aborted) return;
        activeUserId = user.userId;
        const me = await social.getSocialMe(controller.signal);
        if (controller.signal.aborted || !appActive || socket || me.chatAvailable === false || me.ineligible) return;
        retryCount = 0;
        clearRetry();
        socket = createRealtime({
          ...appRealtimeDefaults(),
          ...realtimeTokens(
            rejected => session.getAccountToken(user.userId, rejected),
            () => !controller.signal.aborted && !session.blockedReason?.(),
          ),
          visibility: {
            isVisible: () => AppState.currentState === 'active',
            subscribe: callback => {
              const sub = AppState.addEventListener('change', state => callback(state === 'active'));
              return () => sub.remove();
            },
          },
        });
        // Cùng socket đã xác thực chủ phiên; hộp thư nhận tín hiệu đọc lại và trạng thái kết nối,
        // không sao chép payload/tăng số chưa đọc ở phía call.
        let previous = socket.state;
        publishRealtimeConnectionState(user.userId, socket.state);
        socket.onState(state => {
          publishRealtimeConnectionState(user.userId, state);
          if (state !== 'online') stopRing();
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
            activeInviteId = frame.callId;
            setInvite(frame);
            const expiresAt = Date.now() + CALL_LIMITS.ringMs;
            startRing(expiresAt);
            expire = setTimeout(() => {
              activeInviteId = undefined;
              stopRing();
              setInvite(undefined);
            }, CALL_LIMITS.ringMs);
          } else if (frame.t === 'call.end') {
            if (activeInviteId === frame.callId) {
              activeInviteId = undefined;
              clearTimeout(expire);
              stopRing();
            }
            setInvite(current => (current?.callId === frame.callId ? undefined : current));
          }
        });
        socket.connect();
      } catch {
        scheduleRetry();
      } finally {
        running = false;
      }
    };
    const app = AppState.addEventListener('change', state => {
      appActive = state === 'active';
      if (appActive) {
        retryCount = 0;
        clearRetry();
        void read();
      } else {
        clearRetry();
        stopRing();
        setInvite(undefined);
      }
    });
    void read();
    return () => {
      controller.abort();
      clearRetry();
      app.remove();
      stopRing();
      stopRingRef.current = () => undefined;
      if (activeUserId) publishRealtimeConnectionState(activeUserId, 'closed');
      socket?.close();
      clearTimeout(expire);
    };
  }, [enabled, revision]);

  return {
    invite,
    clear: () => {
      stopRingRef.current();
      setInvite(undefined);
    },
    refreshEligibility: () => setRevision(current => current + 1),
  };
}
