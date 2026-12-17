import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { WsServerFrame } from '@vietlearning/contracts/api';
import type { SocialClient } from '../client/types';
import { getActiveCall } from './activeCall';
import { useCT } from './i18n';
import { CallStage, Ctl, Ico } from './CallStage';

/** Bằng CALL_LIMITS.ringMs (contracts); không import giá trị để chunk gọi không kéo zod */
const RING_MS = 45_000;

interface Invite {
  callId: string;
  cid: string;
  from: string;
  kind: 'voice' | 'video';
  name: string;
  expiresAt: number;
}

/**
 * Lời mời gọi đến (khung `call.invite`). Trả lời => vào `/goi/:id`; từ chối => `call.decline`; không ai bấm sau 45 giây
 * => tự tắt (Gateway cũng kết thúc `no_answer`). Đang ở trong cuộc gọi khác => tự từ chối ngay (Gateway ghi `busy`).
 * Host gắn thành phần này (nạp lười) khi có kết nối thật; xem hand-over Task 15.
 */
export function IncomingCall({ client, onAnswer, subscribe = client.realtime.on }: {
  client: SocialClient;
  onAnswer?: (callId: string, conversationId: string) => void;
  subscribe?: (fn: (frame: WsServerFrame, receivedAt?: number) => void) => () => void;
}) {
  const t = useCT();
  const navigate = useNavigate();
  const [invite, setInvite] = useState<Invite | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Từ chối: WebSocket trước, và luôn báo thêm qua REST (idempotent) phòng WebSocket đã đứt */
  const decline = (callId: string) => {
    client.realtime.send({ t: 'call.decline', callId });
    void client.rest.declineCall(callId).catch(() => undefined);
  };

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
        setInvite({ callId: f.callId, cid: f.cid, from: f.from.id, kind: f.kind, name: f.from.displayName, expiresAt: Date.now() + remaining });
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

  useEffect(() => {
    if (!invite || navigator.userActivation?.hasBeenActive === false) return;
    // Nạp âm thanh theo lời mời; nếu đã hủy khi chờ chunk thì không mở loa.
    let active = true;
    let stop: (() => void) | undefined;
    void import('./ringtone').then(({ startRingtone }) => {
      if (active) stop = startRingtone(client.realtime, invite.expiresAt);
    }).catch(() => undefined);
    return () => { active = false; stop?.(); };
  }, [client, invite]);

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
    if (accept) {
      onAnswer?.(id, invite.cid);
      navigate(`/goi/${encodeURIComponent(id)}?video=${v}`);
    }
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
