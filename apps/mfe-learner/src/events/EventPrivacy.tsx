import { useEffect, useState } from 'react';
import { request } from '@vietlearning/api-client';
import { eventChibi, EventSharingList, EventSharingPreference, type SharingPreference } from '@vietlearning/contracts/api/private-event-sharing';
import { defineMessages } from '@vietlearning/state';
import { PassportFrame } from '../common/PassportFrame';
import { useT as useSettings } from '../settings/i18n';
import { EventChibi } from './EventChibi';
import { useEventSession, type EventSession } from './useEventSession';

const { useT } = defineMessages({
  heading: 'Người khác thấy gì',
  intro: 'Chỉ người đã nộp bài và còn đủ điều kiện trong sự kiện này mới thấy tên hiển thị và chibi bạn chọn. Không dùng ảnh tải lên.',
  duration: 'Bảng điểm hiện trong 24 giờ sau khi kết thúc. Ẩn tên không làm mất điểm.',
  preview: 'Xem trước', select: 'Chibi', hide: 'Ẩn tên và chibi', share: 'Chia sẻ tên và chibi', save: 'Đổi chibi',
  shown: 'Đang chia sẻ', hidden: 'Đang dùng bí danh', hat: 'Nón lá', bob: 'Tóc ngắn', braids: 'Hai bím', pony: 'Buộc cao',
  noName: 'Dùng bí danh. Hãy chọn tên hiển thị chỉ gồm chữ và khác tên đăng nhập trong Hồ sơ.',
  empty: 'Chưa có bài đã nộp để chọn cách hiển thị.', loading: 'Đang tải…',
  error: 'Chưa xác nhận được thay đổi. Hãy tải lại để kiểm tra.', reload: 'Tải lại',
  account: 'Cần tài khoản đang kết nối để xem các sự kiện.'
}, {
  heading: 'What others see',
  intro: 'Only eligible participants who submitted in this event can see your display name and chosen chibi. Uploaded photos are never used.',
  duration: 'Standings last 24 hours after the event ends. Hiding your name keeps your score.',
  preview: 'Preview', select: 'Chibi', hide: 'Hide name and chibi', share: 'Share name and chibi', save: 'Update chibi',
  shown: 'Sharing', hidden: 'Using an alias', hat: 'Conical hat', bob: 'Bob', braids: 'Braids', pony: 'Ponytail',
  noName: 'Using an alias. Choose a letters-only display name different from your login in Profile.',
  empty: 'No submitted events to manage yet.', loading: 'Loading…',
  error: 'Change not confirmed. Reload to check.', reload: 'Reload', account: 'Connect with your account to view events.'
});

export default function EventPrivacy() {
  const t = useT();
  const s = useSettings();
  const session = useEventSession();
  return <PassportFrame title={t('heading')} eyebrow={s('settingsEyebrow')}
    backTo="/cai-dat/quyen-rieng-tu" backLabel={s('group.quyen-rieng-tu')}>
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
  const [events, set] = useState<SharingPreference[] | null>(null);
  const [error, fail] = useState(false);
  const [nonce, reload] = useState(0);
  useEffect(() => {
    let active = true;
    set(null);
    fail(false);
    request(base + 'sharing', { ...session, schema: EventSharingList })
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

function Preference({ value, session, onFailure }: { value: SharingPreference; session: EventSession; onFailure: () => void }) {
  const t = useT();
  const [current, set] = useState(value);
  const [choice, choose] = useState(current.chibi ?? 'hat');
  const [busy, wait] = useState(false);
  async function submit(chibi: SharingPreference['chibi']) {
    if (busy || session.signal.aborted) return;
    wait(true);
    try {
      const next = await request(base + current.id + '/sharing', { ...session, schema: EventSharingPreference,
        body: { revision: current.revision, chibi } });
      if (session.signal.aborted) return;
      if (next.id !== current.id || next.chibi !== chibi) return onFailure();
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
        <EventChibi choice={choice} size={50} />
        <div style={{ minWidth: 0 }}>
          <p className="eyebrow">{t('preview')}</p>
          <bdi style={{ font: '800 21px var(--display)' }}>{current.name}</bdi>
        </div>
      </div>
      <label style={{ minWidth: 0, fontWeight: 700 }}>{t('select')}
        <select className="field" value={choice} disabled={busy} style={{ marginTop: 6 }}
          onChange={e => choose(eventChibi.parse(e.target.value))}>
          {eventChibi.options.map(c => <option key={c} value={c}>{t(c)}</option>)}
        </select>
      </label>
      <p role="status" className="note">{current.chibi ? t('shown') + ' · ' + t(current.chibi) : t('hidden')}</p>
      {choice !== current.chibi && <button type="button" className="cta block" disabled={busy}
        onClick={() => void submit(choice)}>{t(current.chibi ? 'save' : 'share')}</button>}
      {current.chibi && <button type="button" className="quiet block" disabled={busy}
        onClick={() => void submit(null)}>{t('hide')}</button>}
    </> : <p className="note">{t('noName')}</p>}
  </section>;
}
