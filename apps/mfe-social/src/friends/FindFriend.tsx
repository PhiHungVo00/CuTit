import { useState } from 'react';
import { CU_CAST, shareInvite } from '@vietlearning/ui/cu';
import type { SocialClient, SocialMe } from '../client/types';
import { errCode, isOffline } from '../client/errors';
import { useT } from '../i18n';
import { useT as useFriendT } from './i18n';
import { Gate } from '../privacy/Gate';
import { isValidHandle, normalizeHandle } from '../privacy/HandleSetup';
import { ScreenFrame, card, input, linkBtn, Notice, primaryBtn } from '../ui';
import { FriendDiscovery, friendsChanged, SuggestMeSwitch } from './Discovery';

/** 'https://…/moi/ABCD2345' | 'abcd-2345' => mã mời; còn lại là tên bạn bè (tên không bao giờ có gạch ngang hay '/') */
function readCode(typed: string): string | null {
  const s = typed.trim();
  const code = /\/moi\/([a-z0-9-]+)/i.exec(s)?.[1] ?? (/^[a-z0-9]{4}[-\s][a-z0-9]{4}$/i.test(s) ? s : null);
  return code && code.replace(/[\s-]/g, '').toUpperCase();
}

function Find({ client, me }: { client: SocialClient; me: SocialMe }) {
  const t = useT();
  const tf = useFriendT();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState<'find' | 'link' | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [linkMsg, setLinkMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const joinByCode = async (code: string) => {
    const { friend } = await client.rest.acceptInvite(code);
    friendsChanged('find');
    return tf('invite.ok', { name: friend.displayName });
  };
  const add = async (): Promise<string> => {
    const code = readCode(value);
    if (code) return joinByCode(code);
    const handle = normalizeHandle(value);
    try {
      const { status } = await client.rest.createFriendRequest(handle);
      if (status === 'accepted') friendsChanged('find');
      return tf(status === 'accepted' ? 'find.matched' : 'find.sent');
    } catch (e) {
      // Mã mời gõ liền không gạch trông y như một tên: không có ai tên vậy thì thử như mã
      if (errCode(e) !== 'handle_not_found' || !/^[a-z0-9]{8}$/.test(handle)) throw e;
      return joinByCode(handle.toUpperCase()).catch((second) => Promise.reject(errCode(second) === 'invite_invalid' ? e : second));
    }
  };
  const submit = async () => {
    if (!readCode(value) && !isValidHandle(normalizeHandle(value))) return setMsg({ tone: 'error', text: tf('find.badHandle') });
    setBusy('find');
    setMsg(null);
    try {
      setMsg({ tone: 'info', text: await add() });
      setValue('');
    } catch (e) {
      const c = errCode(e);
      // Mọi trường hợp "không thấy" cùng MỘT câu trung tính (Gateway cũng trả cùng một lỗi: không dò người dùng)
      const known = ['find.err.handle_not_found', 'find.err.request_limit', 'find.err.already_friends', 'invite.err.invite_invalid', 'invite.err.self_invite', 'invite.err.display_name_required'] as const;
      const key = known.find((k) => k.endsWith('.' + c));
      setMsg({ tone: 'error', text: key ? tf(key) : isOffline(e) ? t('offline') : tf('find.err.other') });
    }
    setBusy(null);
  };
  const sendLink = async () => {
    setBusy('link');
    setLinkMsg(null);
    try {
      const { code } = await client.rest.myInvite();
      const how = await shareInvite(code, tf('find.link'), tf('find.linkText'));
      if (how !== 'shared') setLinkMsg({ tone: 'info', text: how === 'copied' ? tf('find.linkCopied') : tf('find.linkManual', { code }) });
    } catch (e) {
      setLinkMsg({ tone: 'error', text: isOffline(e) ? t('offline') : tf('find.err.other') });
    }
    setBusy(null);
  };
  const copyHandle = () => navigator.clipboard.writeText(me.handle!).then(() => setCopied(true), () => undefined);

  return (
    <ScreenFrame title={t('find.title')} back="/ban-be" headerArt={
      <span aria-hidden="true" style={{ position: 'relative', alignSelf: 'stretch', flex: '0 0 clamp(56px,12cqw,64px)' }}>
        <img src={CU_CAST.mai} alt="" width={64} height={64} style={{
          position: 'absolute', insetInline: 0, bottom: 'calc(-3px - clamp(8px,1.52cqw,18px))', width: '100%', height: 'auto'
        }} />
      </span>
    }>
      <FriendDiscovery client={client} chat={me.chatAvailable !== false} />
      <section className={card} aria-labelledby="friend-find-title">
        <h2 id="friend-find-title" className="m-0">{tf('find.missing')}</h2>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label htmlFor="friend-handle" className="lbl">
            {tf('find.label')}
          </label>
          <input id="friend-handle" className={input} value={value} autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-describedby="friend-handle-hint" onChange={(e) => setValue(e.target.value)} />
          <p id="friend-handle-hint" className="note">
            {tf('find.hint')}
          </p>
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <button type="submit" className={primaryBtn} disabled={busy !== null || !value.trim()}>
            {busy === 'find' ? tf('find.sending') : tf('find.submit')}
          </button>
        </form>
        <button type="button" className="quiet block" aria-describedby="friend-link-hint" disabled={busy !== null} onClick={() => void sendLink()}>
          {busy === 'link' ? tf('find.sending') : tf('find.link')}
        </button>
        <p id="friend-link-hint" className="note">{tf('find.linkHint')}</p>
        {linkMsg && <Notice tone={linkMsg.tone}>{linkMsg.text}</Notice>}
        {me.handle && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <p className="note" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{tf('find.mine', { handle: me.handle })}</p>
            <button type="button" className={linkBtn} onClick={() => void copyHandle()}>{tf(copied ? 'find.copied' : 'find.copy')}</button>
          </div>
        )}
      </section>
      <SuggestMeSwitch client={client} initial={me.settings.suggestible} />
    </ScreenFrame>
  );
}

/** Thêm bạn (`/ban-be/tim`): lời mời đến, gợi ý, rồi một ô nhận cả tên bạn bè lẫn mã mời, và link mời — đi qua cổng điều kiện chat trước. */
export function FindFriendScreen({ client }: { client: SocialClient }) {
  const t = useT();
  return (
    <Gate friendsOnly back="/ban-be" client={client} title={t('find.title')}>
      {(me) => <Find client={client} me={me} />}
    </Gate>
  );
}
