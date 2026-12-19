import { useEffect, useState } from 'react';
import { request } from '@vietlearning/api-client';
import { EventProfileList, EventProfilePreference, type ProfilePreference } from '@vietlearning/contracts/api/private-event-sharing';
import { defineMessages } from '@vietlearning/state';
import { PassportFrame } from '../common/PassportFrame';
import { useT as useSettings } from '../settings/i18n';
import { EventChibi } from './EventChibi';
import { useEventSession, type EventSession } from './useEventSession';

const { useT } = defineMessages({
  heading: 'Người khác thấy gì',
  intro: 'Khi bạn bật chia sẻ, chỉ người đã nộp bài và còn đủ điều kiện mới thấy tên và chibi trong Hồ sơ. Chibi tự cập nhật mỗi lần bạn lưu. Ảnh tải lên không hiện trên bảng điểm.',
  duration: 'Bảng điểm hiện trong 24 giờ sau khi kết thúc. Ẩn tên không làm mất điểm.',
  preview: 'Xem trước', hide: 'Ẩn tên và chibi', share: 'Chia sẻ tên và chibi', fallback: 'Cu Tít mặc định · Bảng điểm không dùng ảnh cũ hay ảnh tải lên.',
  shown: 'Đang chia sẻ', hidden: 'Đang dùng bí danh', legacy: 'Bản cũ vẫn hiện tên và chibi đã chọn. Bản mới đang dùng bí danh.',
  noName: 'Dùng bí danh. Hãy chọn tên hiển thị chỉ gồm chữ và khác tên đăng nhập trong Hồ sơ.',
  empty: 'Chưa có bài đã nộp để chọn cách hiển thị.', loading: 'Đang tải…',
  error: 'Chưa xác nhận được thay đổi. Hãy tải lại để kiểm tra.', reload: 'Tải lại',
  account: 'Cần tài khoản đang kết nối để xem các sự kiện.'
}, {
  heading: 'What others see',
  intro: 'If you share, only eligible participants who submitted in this event see your display name and Profile chibi. The chibi follows future saves. Uploaded photos never appear on the board.',
  duration: 'Standings last 24 hours after the event ends. Hiding your name keeps your score.',
  preview: 'Preview', hide: 'Hide name and chibi', share: 'Share name and chibi', fallback: 'Default Cu Tít · Older pictures and uploads are not used on this board.',
  shown: 'Sharing', hidden: 'Using an alias', legacy: 'Older apps still show the name and chibi you selected. This version uses an alias.',
  noName: 'Using an alias. Choose a letters-only display name different from your login in Profile.',
  empty: 'No submitted events to manage yet.', loading: 'Loading…',
  error: 'Change not confirmed. Reload to check.', reload: 'Reload', account: 'Connect with your account to view events.'
});

export default function EventPrivacy() {
  const t = useT();
  const s = useSettings();
  const session = useEventSession();
  return <PassportFrame title={t('heading')} eyebrow={s('settingsEyebrow')}
    backTo="/cai-dat/quyen-rieng-tu" backLabel={s('group.quyen-rieng-tu')} social>
    <div className="stack" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
      <p>{t('intro')}</p>
      {session ? <Preferences session={session} /> : <p className="note">{t('account')}</p>}
      <p className="note">{t('duration')}</p>
    </div>
  </PassportFrame>;
}

const base = '/v1/private-events/';
function Preferences({ session }: { session: EventSession }) {
  const t = useT();
  const [events, set] = useState<ProfilePreference[] | null>(null);
  const [error, fail] = useState(false);
  const [nonce, reload] = useState(0);
  useEffect(() => {
    let active = true;
    set(null);
    fail(false);
    request(base + 'sharing-v3', { ...session, schema: EventProfileList })
      .then(v => { if (active && !session.signal.aborted) set(v.events); })
      .catch(() => { if (active && !session.signal.aborted) fail(true); });
    return () => { active = false; };
  }, [session, nonce]);
  if (error) return <>
    <p role="alert">{t('error')}</p>
    <button type="button" className="quiet" onClick={() => reload(n => n + 1)}>{t('reload')}</button>
  </>;
  if (!events?.length) return <p role="status" className="note">{t(events ? 'empty' : 'loading')}</p>;
  return <>{events.map(event => <Preference key={event.id} value={event} session={session}
    onFailure={() => fail(true)} />)}</>;
}

function Preference({ value, session, onFailure }: { value: ProfilePreference; session: EventSession; onFailure: () => void }) {
  const t = useT();
  const [current, set] = useState(value);
  const [busy, wait] = useState(false);
  async function submit(showProfile: boolean) {
    if (busy || session.signal.aborted) return;
    wait(true);
    try {
      const next = await request(base + current.id + '/sharing-v3', { ...session, schema: EventProfilePreference,
        body: { revision: current.revision, showProfile } });
      if (session.signal.aborted) return;
      if (next.id !== current.id || next.mode !== (showProfile ? 'profile' : 'alias')) return onFailure();
      set(next);
      wait(false);
    } catch {
      if (!session.signal.aborted) onFailure();
    }
  }
  return <section className="card stack" aria-label={current.title} aria-busy={busy} style={{ minWidth: 0 }}>
    <h2>{current.title}</h2>
    {current.name ? <>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', background: 'var(--moss)', padding: 14,
        borderRadius: 'var(--r-ctl)' }}>
        <EventChibi avatar={current.avatar} size={50} />
        <div style={{ minWidth: 0 }}>
          <p className="eyebrow">{t('preview')}</p>
          <bdi style={{ font: '800 21px var(--display)' }}>{current.name}</bdi>
        </div>
      </div>
      {current.avatar === null && <p className="note">{t('fallback')}</p>}
      <p role="status" className="note">{t(current.mode === 'profile' ? 'shown' : current.mode === 'legacy' ? 'legacy' : 'hidden')}</p>
      {current.mode !== 'profile' && <button type="button" className="cta block" disabled={busy}
        onClick={() => void submit(true)}>{t('share')}</button>}
      {current.mode !== 'alias' && <button type="button" className="quiet block" disabled={busy}
        onClick={() => void submit(false)}>{t('hide')}</button>}
    </> : <p className="note">{t('noName')}</p>}
  </section>;
}
