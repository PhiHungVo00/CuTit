import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@vietlearning/ui';
import type { SocialClient } from '../client/types';
import { errCode, isOffline } from '../client/errors';
import { useT } from '../i18n';
import { useT as useFriendT } from './i18n';
import { MaiHero, ScreenFrame, card, ctaLink, input, linkBtn, Notice, primaryBtn } from '../ui';

const CODE_RE = /^[A-Z0-9]{8}$/;
const clean = (s: string) => s.replace(/[\s-]/g, '').toUpperCase();

/**
 * Nhập mã mời (`/moi/:code`): điền sẵn mã từ link `becutit://moi/<MÃ>`. Luồng mã mời có sẵn (kết bạn ngay) mở cả cho khách.
 */
export function InviteScreen({ client, code }: { client: SocialClient; code?: string }) {
  const t = useT();
  const tf = useFriendT();
  const [value, setValue] = useState(clean(code ?? ''));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** null = chưa cần; Gateway báo thiếu tên hiển thị thì hỏi ngay tại đây, không bắt rời màn rồi nhập lại mã */
  const [name, setName] = useState<string | null>(null);
  const [friend, setFriend] = useState<string | null>(null);

  const submit = async () => {
    const c = clean(value);
    if (!CODE_RE.test(c)) return setErr(tf('invite.err.invite_invalid'));
    setBusy(true);
    setErr(null);
    try {
      if (name !== null) await client.rest.setDisplayName(name.trim());
      const r = await client.rest.acceptInvite(c);
      setFriend(r.friend.displayName);
    } catch (e) {
      const k = errCode(e);
      if (k === 'display_name_required') setName((n) => n ?? '');
      const known = ['invite_invalid', 'self_invite', 'already_friends', 'friend_limit', 'display_name_required'];
      setErr(known.includes(k ?? '') ? tf(`invite.err.${k}` as 'invite.err.invite_invalid') : isOffline(e) ? t('offline') : name !== null && (e as { status?: number })?.status === 400 ? tf('invite.nameBad') : t('invite.err.other'));
    }
    setBusy(false);
  };

  if (friend)
    return (
      <ScreenFrame title={t('invite.title')} back="/ban-be">
        <EmptyState
          mood="khen"
          title={tf('invite.ok', { name: friend })}
          action={
            <Link to="/ban-be" className={ctaLink}>
              {tf('invite.toFriends')}
            </Link>
          }
        />
      </ScreenFrame>
    );

  return (
    <ScreenFrame title={t('invite.title')} back="/ban-be">
      <MaiHero eyebrow={t('hero.invite')} title={t('invite.title')} prop="letter-note-prop" />
      <form
        className={card}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor="invite-code" className="lbl">
          {tf('invite.label')}
        </label>
        <input id="invite-code" className={input + ''} value={value} maxLength={12} autoCapitalize="characters" autoCorrect="off" spellCheck={false} aria-describedby="invite-hint" onChange={(e) => setValue(e.target.value)} />
        <p id="invite-hint" className="note">
          {tf('invite.hint')}
        </p>
        {name !== null && (
          <>
            <label htmlFor="invite-name" className="lbl">
              {tf('invite.name')}
            </label>
            <input id="invite-name" className={input} value={name} maxLength={24} autoComplete="nickname" aria-describedby="invite-name-hint" onChange={(e) => setName(e.target.value)} />
            <p id="invite-name-hint" className="note">
              {tf('invite.nameHint')}
            </p>
          </>
        )}
        {err && <Notice tone="error">{err}</Notice>}
        <button type="submit" className={primaryBtn} disabled={busy || !value.trim() || (name !== null && !name.trim())}>
          {busy ? tf('invite.working') : tf('invite.submit')}
        </button>
      </form>
    </ScreenFrame>
  );
}
