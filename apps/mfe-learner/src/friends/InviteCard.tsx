import { useId, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import type { FriendInvite } from '@vietlearning/contracts/api';
import { defineMessages, useLearner } from '@vietlearning/state';
import { shareInvite } from '@vietlearning/ui/cu';
import { BusyLabel } from '../common/ui';
import type { FriendsApi } from './FriendsPanel';

/** Chuỗi chỉ thẻ này dùng, nằm cùng chunk lười để tab Bạn bè không nặng thêm */
const { useT } = defineMessages(
  {
    title: 'Rủ bạn học cùng',
    share: 'Gửi link mời',
    shareText: 'Học tiếng Việt cùng mình trên Bé Cu Tít nhé!',
    linkCopied: '✓ Đã chép link, dán vào tin nhắn nhé',
    codeLabel: 'Mã',
    expires: 'Hết hạn: {when}',
    singleUse: 'Dùng một lần',
    renew: 'Tạo mã mới',
    enter: 'Nhập mã mời',
    enterShort: 'Có mã mời?',
    label: 'Mã mời của bạn bè',
    accept: 'Kết bạn',
    working: 'Đang gửi…',
    'err.offline': 'Phần bạn học cần mạng. Hãy thử lại khi có mạng.',
    'err.rate': 'Bạn thử hơi nhiều lần. Đợi một phút rồi thử lại nhé.',
    'err.invite_invalid': 'Mã không đúng, đã dùng hoặc đã hết hạn. Hãy xin bạn một mã mới.',
    'err.self_invite': 'Đây là mã của chính bạn. Hãy gửi nó cho bạn bè.',
    'err.already_friends': 'Hai bạn đã là bạn học rồi.',
    'err.other': 'Chưa làm được, hãy thử lại.'
  },
  {
    title: 'Invite a study buddy',
    share: 'Send invite link',
    shareText: 'Learn Vietnamese with me on Bé Cu Tít!',
    linkCopied: '✓ Link copied, paste it in a message',
    codeLabel: 'Code',
    expires: 'Expires: {when}',
    singleUse: 'Single use',
    renew: 'Create a new code',
    enter: 'Enter an invite code',
    enterShort: 'Have an invite code?',
    label: 'Friend’s invite code',
    accept: 'Add friend',
    working: 'Sending…',
    'err.offline': 'Study buddies need the internet. Please try again when you are online.',
    'err.rate': 'Too many tries. Wait a minute and try again.',
    'err.invite_invalid': 'That code is wrong, already used or expired. Ask your friend for a new one.',
    'err.self_invite': 'That’s your own code. Send it to a friend.',
    'err.already_friends': 'You are already study buddies.',
    'err.other': 'That didn’t work, please try again.'
  }
);
type T = ReturnType<typeof useT>;

const textBtn: CSSProperties = {
  border: 0,
  background: 'transparent',
  minHeight: 44,
  padding: '6px 8px',
  fontSize: 14,
  color: 'var(--green)'
};

const pairBtn: CSSProperties = {
  flex: '1 1 130px',
  minHeight: 44
};

/** Mã lỗi Gateway => câu dễ hiểu (không lộ chi tiết kỹ thuật) */
function errText(e: unknown, t: T): string {
  const x = e as { kind?: string; code?: string; status?: number };
  if (x?.kind === 'offline' || x?.kind === 'timeout') return t('err.offline');
  if (x?.status === 429) return t('err.rate');
  const known = ['invite_invalid', 'self_invite', 'already_friends'] as const;
  const code = known.find((k) => k === x?.code);
  return t(code ? `err.${code}` : 'err.other');
}

/**
 * Rủ người chưa có trong CuTit: một lần bấm là có link để gửi. `lead` = tab chưa có bạn nào, đây là việc chính của màn.
 * Dùng được cả với khách, nên vẫn nằm ở tab Bạn bè chứ không chỉ ở màn Thêm bạn (cần tài khoản).
 */
export default function InviteCard({ invite, api, today, lead, onChanged, onAdded }: {
  invite: FriendInvite | null;
  api: FriendsApi;
  today: () => string;
  lead: boolean;
  onChanged: () => Promise<void>;
  onAdded: (name: string) => void;
}) {
  const t = useT();
  const lang = useLearner((s) => s.preferences.uiLanguage);
  const codeId = useId();
  const headingId = useId();
  const [entering, setEntering] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'share' | 'renew' | 'accept' | null>(null);
  const running = useRef(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  /** Ref chặn đồng bộ: hai lần chạm trước khi kịp vẽ lại vẫn chỉ gửi một yêu cầu */
  const run = async (what: 'share' | 'renew' | 'accept', work: () => Promise<string | null>) => {
    if (running.current) return;
    running.current = true;
    setBusy(what);
    setMsg(null);
    try {
      const text = await work();
      if (text) setMsg({ kind: 'ok', text });
    } catch (e) {
      setMsg({ kind: 'error', text: errText(e, t) });
    }
    running.current = false;
    setBusy(null);
  };

  const share = () =>
    run('share', async () => {
      const ready = invite ?? (await api.invite());
      if (!invite) void onChanged(); // mã hiện ngay dưới nút, kể cả khi bảng chia sẻ không mở được
      return (await shareInvite(ready.code, t('title'), t('shareText'))) === 'copied' ? t('linkCopied') : null;
    });
  const accept = (e: FormEvent) => {
    e.preventDefault();
    void run('accept', async () => {
      const f = await api.accept(code.trim(), today());
      setCode('');
      setEntering(false);
      onAdded(f.displayName);
      await onChanged();
      return null;
    });
  };

  const codeBlock = invite && (
    <div className="stack" style={{ gap: 2 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 15 }}>
          {t('codeLabel')}{' '}
          <span data-testid="friend-invite-code" className="font-mono font-extrabold" style={{ letterSpacing: '.08em', userSelect: 'all' }}>
            {invite.code}
          </span>
        </span>
        <button type="button" className="quiet" style={textBtn} disabled={busy !== null} onClick={() => void run('renew', async () => (await api.invite(), await onChanged(), null))}>
          <BusyLabel busy={busy === 'renew'} label={t('renew')} busyLabel={t('working')} />
        </button>
      </div>
      <span className="note" style={{ fontSize: 12 }}>
        {t('expires', { when: new Date(invite.expiresAt).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) })}
        {' · '}
        {t('singleUse')}
      </span>
    </div>
  );

  return (
    <section className={lead ? 'invite-card' : 'card invite-card'} aria-labelledby={headingId} style={{ minWidth: 0 }}>
      <h2 id={headingId} className="sr-only">{t('title')}</h2>
      {lead ? (
        <>
          <button type="button" data-tour="friends-invite" className="cta block" disabled={busy !== null} onClick={() => void share()}>
            <BusyLabel busy={busy === 'share'} label={t('share')} busyLabel={t('working')} />
          </button>
          {codeBlock}
          <button type="button" className="quiet" style={{ ...textBtn, justifySelf: 'center' }} aria-expanded={entering} onClick={() => setEntering((v) => !v)}>
            {t('enterShort')}
          </button>
        </>
      ) : (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" data-tour="friends-invite" className="quiet" style={pairBtn} disabled={busy !== null} onClick={() => void share()}>
              <BusyLabel busy={busy === 'share'} label={t('share')} busyLabel={t('working')} />
            </button>
            <button type="button" className="quiet" style={pairBtn} aria-expanded={entering} onClick={() => setEntering((v) => !v)}>
              {t('enter')}
            </button>
          </div>
          {codeBlock}
        </>
      )}
      {entering && (
        <form className="stack" onSubmit={accept}>
          <label htmlFor={codeId} className="lbl">{t('label')}</label>
          <input id={codeId} autoFocus className="field font-mono uppercase" value={code} maxLength={20} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX" onChange={(e) => setCode(e.target.value)} />
          <button type="submit" className="quiet block" disabled={busy !== null || code.trim().length < 8}>
            <BusyLabel busy={busy === 'accept'} label={t('accept')} busyLabel={t('working')} />
          </button>
        </form>
      )}
      {msg && <p role={msg.kind === 'error' ? 'alert' : 'status'} className={`msg ${msg.kind}`}>{msg.text}</p>}
    </section>
  );
}
