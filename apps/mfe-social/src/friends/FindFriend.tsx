import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CU_CAST } from '@vietlearning/ui/cu';
import type { SocialClient, SocialMe } from '../client/types';
import { errCode, isOffline } from '../client/errors';
import { useT } from '../i18n';
import { useT as useFriendT } from './i18n';
import { Gate } from '../privacy/Gate';
import { isValidHandle, normalizeHandle } from '../privacy/HandleSetup';
import { ScreenFrame, card, input, Notice, primaryBtn } from '../ui';
import { FriendDiscovery, friendsChanged, SuggestMeSwitch } from './Discovery';

function Find({ client, me }: { client: SocialClient; me: SocialMe }) {
  const t = useT();
  const tf = useFriendT();
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const submit = async () => {
    const h = normalizeHandle(handle);
    if (!isValidHandle(h)) return setMsg({ tone: 'error', text: tf('find.badHandle') });
    setBusy(true);
    setMsg(null);
    try {
      const { status } = await client.rest.createFriendRequest(h);
      setHandle('');
      if (status === 'accepted') friendsChanged('find');
      setMsg({ tone: 'info', text: tf(status === 'accepted' ? 'find.matched' : 'find.sent') });
    } catch (e) {
      const c = errCode(e);
      // Mọi trường hợp "không thấy" cùng MỘT câu trung tính (Gateway cũng trả cùng một lỗi: không dò người dùng)
      const text = c === 'handle_not_found' ? tf('find.err.handle_not_found') : c === 'request_limit' ? tf('find.err.request_limit') : c === 'already_friends' ? tf('find.err.already_friends') : isOffline(e) ? t('offline') : tf('find.err.other');
      setMsg({ tone: 'error', text });
    }
    setBusy(false);
  };

  return (
    <ScreenFrame title={t('find.title')} back="/ban-be" headerArt={
      <span aria-hidden="true" style={{ position: 'relative', alignSelf: 'stretch', flex: '0 0 clamp(56px,12cqw,64px)' }}>
        <img src={CU_CAST.mai} alt="" width={64} height={64} style={{
          position: 'absolute', insetInline: 0, bottom: 'calc(-3px - clamp(8px,1.52cqw,18px))', width: '100%', height: 'auto'
        }} />
      </span>
    }>
      <FriendDiscovery client={client} />
      <form
        className={card}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor="friend-handle" className="lbl">
          {tf('find.label')}
        </label>
        <input id="friend-handle" className={input} value={handle} autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-describedby="friend-handle-hint" onChange={(e) => setHandle(e.target.value)} />
        <p id="friend-handle-hint" className="note">
          {tf('find.hint')}
        </p>
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        <button type="submit" className={primaryBtn} disabled={busy || !handle.trim()}>
          {busy ? tf('find.sending') : tf('find.submit')}
        </button>
      </form>
      {me.handle && <p className="note">{tf('find.mine', { handle: me.handle })}</p>}
      <Link to="/moi" className="quiet block">
        {tf('find.orCode')} {tf('find.enterCode')}
      </Link>
      <SuggestMeSwitch client={client} initial={me.settings.suggestible} />
    </ScreenFrame>
  );
}

/** Thêm bạn (`/ban-be/tim`): lời mời đến, gợi ý, rồi nhập tên (handle) — đi qua cổng điều kiện chat trước. */
export function FindFriendScreen({ client }: { client: SocialClient }) {
  const t = useT();
  return (
    <Gate friendsOnly back="/ban-be" client={client} title={t('find.title')}>
      {(me) => <Find client={client} me={me} />}
    </Gate>
  );
}
