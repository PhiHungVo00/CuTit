import { useEffect, useState } from 'react';
import { request } from '@vietlearning/api-client';
import { getAuthSession } from '@vietlearning/api-client/session';
import { BLOCKED_LIST_MAX, BlockedUserListSchema, UnblockResponseSchema, type BlockedUser } from '@vietlearning/contracts/api/blocks';
import { defineMessages } from '@vietlearning/state';
import { PassportFrame } from '../common/PassportFrame';
import { useT as useSettings } from '../settings/i18n';
import { useEventSession, type EventSession } from '../events/useEventSession';

const { useT } = defineMessages({
  heading: 'Người đã chặn',
  intro: 'Người bị chặn không nhắn, gọi hay gửi lời mời cho bạn được. Bỏ chặn không tự kết bạn lại.',
  unblock: 'Bỏ chặn', unblockName: 'Bỏ chặn {name}', nameless: 'Người dùng', done: 'Đã bỏ chặn {name}.',
  empty: 'Bạn chưa chặn ai.', loading: 'Đang tải…', reload: 'Tải lại',
  loadError: 'Chưa tải được danh sách.', unblockError: 'Chưa bỏ chặn được. Thử lại nhé.',
  account: 'Cần tài khoản đang kết nối để xem danh sách này.'
}, {
  heading: 'Blocked people',
  intro: 'Blocked people cannot message you, call you or send you requests. Unblocking does not make you friends again.',
  unblock: 'Unblock', unblockName: 'Unblock {name}', nameless: 'User', done: 'Unblocked {name}.',
  empty: 'You have not blocked anyone.', loading: 'Loading…', reload: 'Reload',
  loadError: 'Could not load the list.', unblockError: 'Could not unblock. Please try again.',
  account: 'Connect with your account to see this list.'
});

export default function BlockedList() {
  const t = useT();
  const s = useSettings();
  const session = useEventSession();
  // `session` cũng là null trong lúc đang mở: chỉ nói "cần tài khoản" khi đã biết chắc là khách
  const [guest, setGuest] = useState(false);
  useEffect(() => {
    let active = true;
    getAuthSession().info()
      .then((info) => { if (active) setGuest(info?.kind !== 'account'); })
      .catch(() => { if (active) setGuest(true); });
    return () => { active = false; };
  }, []);
  const waiting = guest ? 'account' : navigator.onLine ? 'loading' : 'loadError';
  return <PassportFrame title={t('heading')} eyebrow={s('settingsEyebrow')}
    backTo="/cai-dat/quyen-rieng-tu" backLabel={s('group.quyen-rieng-tu')} social>
    <div className="stack" style={{ minWidth: 0, overflowWrap: 'anywhere', marginTop: 12 }}>
      <p className="note">{t('intro')}</p>
      {session ? <List session={session} /> : <p role="status" className="note">{t(waiting)}</p>}
    </div>
  </PassportFrame>;
}

function List({ session }: { session: EventSession }) {
  const t = useT();
  const [people, setPeople] = useState<BlockedUser[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState('');
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadError(false);
    request('/v1/chat/blocks', { ...session, schema: BlockedUserListSchema })
      .then((v) => { if (active && !session.signal.aborted) setPeople(v.blocked); })
      .catch(() => { if (active && !session.signal.aborted) setLoadError(true); });
    return () => { active = false; };
  }, [session, nonce]);

  async function unblock(person: BlockedUser, name: string) {
    if (busy || session.signal.aborted) return;
    setBusy(person.userId);
    setFailed(false);
    setDone('');
    try {
      await request(`/v1/chat/blocks/${encodeURIComponent(person.userId)}`, { ...session, method: 'DELETE', schema: UnblockResponseSchema });
      if (session.signal.aborted) return;
      setDone(t('done', { name }));
      setPeople((list) => list?.filter((p) => p.userId !== person.userId) ?? null);
      // Danh sách đang đầy thì còn người phía sau: đọc lại
      if (people?.length === BLOCKED_LIST_MAX) setNonce((n) => n + 1);
    } catch {
      if (!session.signal.aborted) setFailed(true);
    } finally {
      setBusy(null);
    }
  }

  if (loadError) return <>
    <p role="alert">{t('loadError')}</p>
    <button type="button" className="quiet" onClick={() => setNonce((n) => n + 1)}>{t('reload')}</button>
  </>;
  if (!people) return <p role="status" className="note">{t('loading')}</p>;
  return <>
    <p role="status" className="note">{done}</p>
    {failed && <p role="alert">{t('unblockError')}</p>}
    {people.length === 0 ? <p className="note">{t('empty')}</p> : <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {people.map((person) => {
        const name = person.displayName || t('nameless');
        return <li key={person.userId} className="card" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <bdi style={{ flex: 1, minWidth: 0, fontWeight: 800 }}>{name}</bdi>
          <button type="button" className="quiet" style={{ flexShrink: 0 }} aria-label={t('unblockName', { name })}
            disabled={busy !== null} onClick={() => void unblock(person, name)}>{t('unblock')}</button>
        </li>;
      })}
    </ul>}
  </>;
}
