import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SocialClient } from '../client/types';
import { errCode } from '../client/errors';
import { useT } from '../i18n';
import { Gate } from '../privacy/Gate';
import { ScreenFrame, card, input, Notice, primaryBtn } from '../ui';
import { FriendPicker, resolveUserIds } from './FriendPicker';

const TITLE_MAX = 60;

function Create({ client }: { client: SocialClient }) {
  const t = useT();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const name = title.trim();
  const valid = name.length >= 1 && name.length <= TITLE_MAX && picked.size > 0;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const memberIds = await resolveUserIds(client, picked);
      const c = await client.rest.createGroup({ title: name, memberIds });
      navigate(`/tin-nhan/${c.id}`);
    } catch (e) {
      setBusy(false);
      const code = errCode(e);
      setErr(code === 'chat_rate' ? t('group.err.chat_rate') : code === 'group_full' ? t('group.err.group_full') : t('group.err.other'));
    }
  };

  return (
    <ScreenFrame title={t('group.createTitle')} back="/tin-nhan">
      <form
        className={card}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="flex flex-col gap-1 font-bold">
          {t('group.name')}
          <input className={input} value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} aria-describedby="grp-name-hint" />
        </label>
        <p id="grp-name-hint" className="m-0 text-sm text-ink-soft">
          {t('group.nameHint')}
        </p>
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1 p-0 font-bold">{t('group.pickFriends')}</legend>
          <FriendPicker client={client} selected={picked} onChange={setPicked} />
        </fieldset>
        {err && <Notice tone="error">{err}</Notice>}
        <button type="submit" className={primaryBtn} disabled={!valid || busy}>
          {busy ? t('group.creating') : t('group.create')}
        </button>
      </form>
    </ScreenFrame>
  );
}

/** Tạo nhóm (`/tin-nhan/moi`): đi qua cổng tuổi/handle trước (dưới 18 bị đóng hẳn). */
export function CreateGroupScreen({ client }: { client: SocialClient }) {
  const t = useT();
  return (
    <Gate client={client} title={t('group.createTitle')}>
      <Create client={client} />
    </Gate>
  );
}
