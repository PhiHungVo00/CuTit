import { useState } from 'react';
import type { SocialClient } from '../client/types';
import { errCode } from '../client/errors';
import { useT } from '../i18n';
import { useGT } from './i18n';
import { Notice, primaryBtn, secondaryBtn } from '../ui';
import { FriendPicker, resolveUserIds } from './FriendPicker';

/** Thêm bạn vào nhóm (chủ/quản trị). Người đã trong nhóm được Gateway bỏ qua; người mới không thấy tin cũ. */
export function AddMembers({ client, cid, onDone, onCancel }: { client: SocialClient; cid: string; onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const g = useGT();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      await client.rest.addGroupMembers(cid, await resolveUserIds(client, picked));
      onDone();
    } catch (e) {
      setBusy(false);
      const c = errCode(e);
      setErr(c === 'group_full' ? g('group.err.group_full') : t('invite.err.other'));
    }
  };
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-surface-2 p-3">
      <p className="m-0 text-sm text-ink-soft">{g('group.addNote')}</p>
      <FriendPicker client={client} selected={picked} onChange={setPicked} />
      {err && <Notice tone="error">{err}</Notice>}
      <button type="button" className={primaryBtn} disabled={picked.size === 0 || busy} onClick={() => void go()}>
        {g('group.addConfirm')}
      </button>
      <button type="button" className={secondaryBtn} onClick={onCancel}>
        {t('safety.cancel')}
      </button>
    </div>
  );
}
