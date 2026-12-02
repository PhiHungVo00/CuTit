import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SocialClient } from '../client/types';
import { getActiveCall } from './activeCall';
import { useCT } from './i18n';
import { primaryBtn, secondaryBtn } from '../ui';

/** Bằng CALL_LIMITS.ringMs (contracts); không import giá trị để chunk gọi không kéo zod */
const RING_MS = 45_000;

interface Invite {
  callId: string;
  kind: 'voice' | 'video';
  name: string;
}

/**
 * Lời mời gọi đến (khung `call.invite`). Trả lời => vào `/goi/:id`; từ chối => `call.decline`; không ai bấm sau 45 giây
 * => tự tắt (Gateway cũng kết thúc `no_answer`). Đang ở trong cuộc gọi khác => tự từ chối ngay (Gateway ghi `busy`).
 * Host gắn thành phần này (nạp lười) khi có kết nối thật; xem hand-over Task 15.
 */
export function IncomingCall({ client }: { client: SocialClient }) {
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
    const off = client.realtime.on((f) => {
      if (f.t === 'call.invite') {
        if (getActiveCall()) {
          decline(f.callId);
          return;
        }
        clear();
        setInvite({ callId: f.callId, kind: f.kind, name: f.from.displayName });
        timer.current = setTimeout(() => setInvite(null), RING_MS);
      } else if (f.t === 'call.end') {
        setInvite((cur) => (cur && cur.callId === f.callId ? null : cur));
      }
    });
    return () => {
      off();
      clear();
    };
  }, [client]);

  if (!invite) return null;
  const done = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setInvite(null);
  };
  return (
    <div role="alertdialog" aria-modal="false" aria-label={t('call.incoming')} className="fixed inset-x-3 top-[calc(12px+env(safe-area-inset-top))] z-50 flex flex-col gap-3 rounded-2xl border border-line-strong bg-surface p-4 text-ink shadow-card">
      <p className="m-0 text-base font-extrabold">{t(invite.kind === 'video' ? 'call.incomingVideo' : 'call.incomingVoice', { name: invite.name })}</p>
      <div className="flex gap-2">
        <button
          type="button"
          className={secondaryBtn}
          onClick={() => {
            decline(invite.callId);
            done();
          }}
        >
          {t('call.decline')}
        </button>
        <button
          type="button"
          className={primaryBtn}
          onClick={() => {
            const id = invite.callId;
            const v = invite.kind === 'video' ? 1 : 0;
            done();
            navigate(`/goi/${encodeURIComponent(id)}?video=${v}`);
          }}
        >
          {t('call.accept')}
        </button>
      </div>
    </div>
  );
}
