import { useEffect, useState } from 'react';
import type { SystemEvent } from '@vietlearning/contracts/api';
import type { SocialClient } from '../client/types';
import { useGT, gMsg } from './i18n';
import { systemText } from './systemText';

export { ReadBy } from './ReadBy';

/** Dòng tin hệ thống của nhóm (chữ dựng từ `system_event`). Nạp lười cùng chuỗi group.* để chunk chat gọn. */
export function SystemLine({ ev, names }: { ev: SystemEvent; names: ReadonlyMap<string, string> }) {
  useGT(); // đăng ký đổi ngôn ngữ giao diện
  return <li className="self-center px-3 text-center text-sm text-ink-muted">{systemText(ev, names, gMsg)}</li>;
}

const TYPING_MS = 4000;

/** "X đang gõ…" cho nhóm ≤ 50 người: lắng nghe khung `typing`, tự tắt sau 4 giây. */
export function Typing({ client, cid, names }: { client: SocialClient; cid: string; names: ReadonlyMap<string, string> }) {
  const g = useGT();
  const [until, setUntil] = useState<Record<string, number>>({});
  const [, tick] = useState(0);
  useEffect(
    () =>
      client.realtime.on((f) => {
        if (f.t === 'typing' && f.cid === cid) setUntil((u) => ({ ...u, [f.userId]: Date.now() + TYPING_MS }));
      }),
    [client, cid]
  );
  useEffect(() => {
    if (Object.keys(until).length === 0) return;
    const id = setTimeout(() => tick((n) => n + 1), TYPING_MS + 50);
    return () => clearTimeout(id);
  }, [until]);
  const who = Object.keys(until)
    .filter((u) => (until[u] ?? 0) > Date.now())
    .map((u) => names.get(u))
    .filter((n): n is string => !!n);
  if (who.length === 0) return null;
  return (
    <p role="status" className="m-0 px-4 pb-1 text-sm text-ink-muted">
      {g('group.typing', { name: who.join(', ') })}
    </p>
  );
}
