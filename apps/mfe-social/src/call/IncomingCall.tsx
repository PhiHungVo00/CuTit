import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { WsServerFrame } from '@vietlearning/contracts/api';
import type { SocialClient } from '../client/types';
import { getActiveCall, leaveOrphanCall } from './activeCall';
import { useCT } from './i18n';
import { CallStage, Ctl, Ico } from './CallStage';
import { startRingtone } from './ringtone';

/** Bằng CALL_LIMITS.ringMs (contracts); không import giá trị để chunk gọi không kéo zod */
const RING_MS = 45_000;

interface Invite {
  callId: string;
  from: string;
  kind: 'voice' | 'video';
  name: string;
}

/**
 * Lời mời gọi đến (khung `call.invite`). Trả lời => vào `/goi/:id`; từ chối => `call.decline`; không ai bấm sau 45 giây
 * => tự tắt (Gateway cũng kết thúc `no_answer`). Đang ở trong cuộc gọi khác => tự từ chối ngay (Gateway ghi `busy`).
 * Host gắn thành phần này (nạp lười) khi có kết nối thật; xem hand-over Task 15.
 */
/** `ring`: bắt đầu đổ chuông, trả hàm tắt (test thay bằng bản giả) */
export function IncomingCall({ client, ring = startRingtone, subscribe = client.realtime.on }: {
  client: SocialClient;
  ring?: () => () => void;
  subscribe?: (fn: (frame: WsServerFrame, receivedAt?: number) => void) => () => void;
}) {
  const t = useCT();
  const navigate = useNavigate();
  const onCallRoute = useLocation().pathname.startsWith('/goi/');
  const [invite, setInvite] = useState<Invite | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Từ chối: WebSocket trước, và luôn báo thêm qua REST (idempotent) phòng WebSocket đã đứt */
  const decline = (callId: string) => {
    client.realtime.send({ t: 'call.decline', callId });
    void client.rest.declineCall(callId).catch(() => undefined);
  };

  // Lần chạy trước bị tắt giữa cuộc gọi (lỗi #8): rời cuộc mồ côi để người khác gọi tới không bị báo bận.
  // Đang mở màn gọi (mở lại app vào thẳng cuộc gọi cũ) thì để màn gọi tự lo: nó biết cuộc nào đang vào lại.
  useEffect(() => {
    if (!onCallRoute) void leaveOrphanCall((id) => client.rest.leaveCall(id));
    // chỉ lúc gắn: đổi trang sau đó không dọn lại
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  useEffect(() => {
    const clear = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    const off = subscribe((f, receivedAt) => {
      if (f.t === 'call.invite') {
        // Tính từ lúc nhận trên socket, không cộng thêm thời gian đợi tải giao diện/kiểm quyền.
        const remaining = RING_MS - (receivedAt == null ? 0 : Math.max(0, Date.now() - receivedAt));
        if (remaining <= 0) return;
        if (getActiveCall()) {
          decline(f.callId);
          return;
        }
        clear();
        setInvite({ callId: f.callId, from: f.from.id, kind: f.kind, name: f.from.displayName });
        timer.current = setTimeout(() => setInvite(null), remaining);
      } else if (f.t === 'call.end') {
        setInvite((cur) => (cur && cur.callId === f.callId ? null : cur));
      }
    });
    return () => {
      off();
      clear();
    };
  }, [client, subscribe]);

  // Đổ chuông suốt lúc lời mời còn hiện (lỗi #7): nhấc, từ chối, người gọi dập máy hay hết 45 giây đều tắt
  const ringing = invite?.callId ?? null;
  const ringRef = useRef(ring);
  ringRef.current = ring;
  useEffect(() => {
    if (!ringing) return;
    return ringRef.current();
  }, [ringing]);

  if (!invite) return null;
  const done = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setInvite(null);
  };
  const answer = (accept: boolean) => {
    const id = invite.callId;
    const v = invite.kind === 'video' ? 1 : 0;
    if (!accept) decline(id);
    done();
    if (accept) navigate(`/goi/${encodeURIComponent(id)}?video=${v}&name=${encodeURIComponent(invite.name)}&uid=${invite.from}`);
  };
  return (
    <CallStage
      role="alertdialog"
      label={t('call.incoming')}
      title={invite.name}
      status={t(invite.kind === 'video' ? 'call.incomingKindVideo' : 'call.incomingKindVoice')}
      blue
      avatar={invite.name}
      avatarId={invite.from}
      bar={
        <>
          <Ctl big caption={t('call.decline')}>
            <button type="button" className="no" onClick={() => answer(false)}>
              <Ico n="phone" hang />
              <span className="sr-only">{t('call.decline')}</span>
            </button>
          </Ctl>
          <Ctl big caption={t('call.accept')}>
            <button type="button" className="go" onClick={() => answer(true)}>
              <Ico n="phone" />
              <span className="sr-only">{t('call.accept')}</span>
            </button>
          </Ctl>
        </>
      }
    />
  );
}
