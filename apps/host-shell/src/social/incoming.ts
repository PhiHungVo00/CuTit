import type { WsServerFrame } from '@vietlearning/contracts/api';
import type { SocialRealtime } from '@vietlearning/mfe-social';

type Invite = Extract<WsServerFrame, { t: 'call.invite' }>;
type Receive = (frame: WsServerFrame, receivedAt?: number) => void;
const inboxes = new WeakMap<SocialRealtime, ReturnType<typeof listen>>();

// Màn chat có thể mở cùng socket trước khi giao diện gọi hoặc REST kiểm quyền sẵn sàng.
// Chỉ giữ một lời mời trong RAM, không phát lại cho các bộ nghe tin nhắn hay báo hiệu.
export function incomingCalls(rt: SocialRealtime) {
  let inbox = inboxes.get(rt);
  if (!inbox) {
    inbox = listen(rt);
    inboxes.set(rt, inbox);
  }
  return inbox;
}

function listen(rt: SocialRealtime) {
  let receive: Receive | undefined;
  let pending: { frame: Invite; at: number } | undefined;
  let lastId: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function clear() {
    clearTimeout(timer);
    pending = undefined;
  }
  const off = rt.on((frame) => {
    if (frame.t === 'call.end') {
      if (pending?.frame.callId === frame.callId) clear();
      receive?.(frame);
    } else if (frame.t === 'call.invite' && frame.callId !== lastId) {
      clear();
      lastId = frame.callId;
      if (receive) receive(frame);
      else {
        pending = { frame, at: Date.now() };
        timer = setTimeout(clear, 45_000);
      }
    }
  });
  const offState = rt.onState((state) => { if (state !== 'online') clear(); });
  return {
    clear,
    subscribe(fn: Receive) {
      receive = fn;
      const saved = pending;
      clear();
      if (saved) fn(saved.frame, saved.at);
      return () => { if (receive === fn) receive = undefined; };
    },
    dispose() {
      clear();
      off();
      offState();
      inboxes.delete(rt);
    }
  };
}
