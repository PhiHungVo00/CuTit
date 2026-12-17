import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { request } from '@vietlearning/api-client';
import {
  LearnerEventSchema, LearnerEventsSchema, type EventAction, type LearnerEvent
} from '@vietlearning/contracts/api/private-event';
import { defineMessages, useLearner } from '@vietlearning/state';
import { VocabularyQuiz } from './VocabularyQuiz';

import { sharingEnabled } from '../events/gate';
const Board = sharingEnabled ? lazy(() => import('../events/EventBoard')) : null;

const { useT } = defineMessages({
  group: 'Sự kiện nhóm', begin: 'Bắt đầu', end: 'Kết thúc',
  consent: 'Tôi đồng ý chia sẻ điểm bằng bí danh với thành viên cùng thi.',
  rules: '5 câu, 1 lượt, không cộng XP. Chỉ người đã nộp xem được bảng điểm sau khi kết thúc, trong 24 giờ.',
  join: 'Tham gia', update: 'Cập nhật', waiting: 'Đã tham gia. Chờ giờ mở đề.',
  submitted: 'Đã nộp. Đợi kết thúc để xem điểm.', withdrawn: 'Bạn đã rút khỏi sự kiện.',
  standings: 'Bảng điểm nhóm', me: 'Bạn', leave: 'Rút khỏi sự kiện', confirm: 'Xóa điểm và rút, không thể tham gia lại',
  cancel: 'Hủy', error: 'Chưa thể cập nhật sự kiện. Thử lại nhé.', rank: 'Hạng {n}', player: 'Bạn chơi'
}, {
  group: 'Group events', begin: 'Starts', end: 'Ends',
  consent: 'I agree to share my score under an alias with other participants.',
  rules: '5 questions, one attempt, no XP. Only those who submit can see standings for 24 hours after the event ends.',
  join: 'Join event', update: 'Refresh', waiting: 'You joined. Waiting for the start.',
  submitted: 'Submitted. Scores will be available when the event ends.', withdrawn: 'You withdrew from the event.',
  standings: 'Group standings', me: 'You', leave: 'Withdraw from event', confirm: 'Delete score and withdraw permanently',
  cancel: 'Cancel', error: 'Could not update events. Please try again.', rank: 'Rank {n}', player: 'Player'
});

const path = '/v1/private-events';

function nextBoundary(events: LearnerEvent[], after: number) {
  return Math.min(...events.flatMap((e) => [Date.parse(e.startsAt), Date.parse(e.endsAt), Date.parse(e.endsAt) + 86_400_000])
    .filter((at) => at > after));
}

export default function PrivateEventsPanel() {
  const t = useT();
  const lang = useLearner((s) => s.preferences.uiLanguage);
  const date = (iso: string) => new Date(iso).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en');
  const [events, setEvents] = useState<LearnerEvent[]>([]);
  const [consent, setConsent] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef<{ controller: AbortController; startedAt: number; reread: boolean } | null>(null);
  async function load(id?: string, body?: EventAction) {
    if (pending.current) {
      // Gộp các lần hẹn giờ/hiện lại trang thành một GET. Không bao giờ xếp lại thao tác ghi.
      if (!body) pending.current.reread = true;
      return;
    }
    const task = { controller: new AbortController(), startedAt: Date.now(), reread: false };
    pending.current = task;
    const { signal } = task.controller;
    function fresh(rows: LearnerEvent[]) {
      if (signal.aborted || document.hidden) return false;
      // Có thể đã qua mốc ngay lần tải đầu hoặc trong 200 ms trước khi bộ hẹn giờ chạy.
      if (nextBoundary(rows, task.startedAt) <= Date.now()) task.reread = true;
      return !task.reread;
    }
    setBusy(true);
    setFailed(false);
    setConfirm('');
    try {
      if (id && body) {
        const next = await request(path + '/' + id, { signal, body, schema: LearnerEventSchema });
        if (fresh(events)) setEvents((all) => all.map((e) => e.id === id ? next : e));
      } else {
        const response = await request(path, { signal, schema: LearnerEventsSchema });
        if (fresh(response.events)) setEvents(response.events);
      }
    } catch (err) {
      if (signal.aborted) return;
      const { status } = err as { status?: number };
      if (status === 401 || status === 403 || status === 404) {
        task.reread = false;
        setConsent('');
        setEvents([]);
      } else {
        setFailed(true);
        setEvents((all) => all.filter((e) => e.state !== 'finalized'));
      }
    } finally {
      if (pending.current === task) {
        pending.current = null;
        if (task.reread) void load();
        else setBusy(false);
      }
    }
  }
  useEffect(() => {
    void load();
    const recheck = () => {
      if (document.hidden) setEvents((all) => all.filter((e) => e.state !== 'finalized'));
      else void load();
    };
    document.addEventListener('visibilitychange', recheck);
    return () => {
      document.removeEventListener('visibilitychange', recheck);
      pending.current?.controller.abort();
      pending.current = null;
    };
  }, []);
  useEffect(() => {
    const now = Date.now();
    const next = nextBoundary(events, now);
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => {
      setEvents((all) => all.filter((e) => Date.parse(e.endsAt) + 86_400_000 > Date.now()));
      // Nếu đã có GET sau mốc thì không xếp thêm một lần đọc cho cùng mốc đó.
      if (!pending.current || pending.current.startedAt < next) void load();
    // Đồng hồ thiết bị có thể lệch nhiều năm. Timer vượt 2^31 ms sẽ chạy lặp tức thì.
    }, Math.min(next - now + 200, 86_400_000));
    return () => clearTimeout(timer);
  }, [events]);
  // Chỉ khi bảng điểm đang hiển thị: rút điểm, đổi quyền hay tắt cổng không chờ đến hết 24 giờ.
  // Không thăm dò màn hình ẩn hoặc lúc đang làm bài; không thử lại thao tác ghi.
  useEffect(() => {
    if (!events.some((e) => e.state === 'finalized')) return;
    const timer = setInterval(() => {
      if (!document.hidden && !pending.current) void load();
    }, 30_000);
    return () => clearInterval(timer);
  }, [events]);
  if (!failed && !events.length) return null;
  return <section className="card stack" aria-label={t('group')} aria-busy={busy} style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
    <h2>{t('group')}</h2>
    <p className="note">{t('rules')}</p>
    {failed && <p role="alert">{t('error')}</p>}
    {events.map((e) => <article key={e.id} className="stack" style={{ minWidth: 0 }}>
      <h3>{e.title}</h3>
      <p className="note">{t('begin')}: {date(e.startsAt)}<br />{t('end')}: {date(e.endsAt)}</p>
      {e.state === 'invited' && <>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}><input style={{ flexShrink: 0, width: 20, height: 20 }} type="checkbox" checked={consent === e.id} disabled={busy}
          onChange={(ev) => setConsent(ev.target.checked ? e.id : '')} /> {t('consent')}</label>
        <button className="cta block" type="button" disabled={busy || consent !== e.id}
          onClick={() => void load(e.id, { action: 'join', consent: true })}>{t('join')}</button>
      </>}
      {e.state === 'play' && <VocabularyQuiz round={e} busy={busy} submit={(answers) => void load(e.id, { action: 'submit', answers })} />}
      {(e.state === 'waiting' || e.state === 'submitted' || e.state === 'withdrawn') && <p role="status">{t(e.state)}</p>}
      {e.state === 'finalized' && (Board ? <Suspense fallback={null}><Board id={e.id} /></Suspense> : <>
        <h4>{t('standings')}</h4>
        {e.standings.map((r, i) => <p key={r.alias + '-' + i}>{t('rank', { n: r.rank })} · {r.mine ? t('me') : t('player') + ' ' + r.alias} · <strong>{r.score}/5</strong></p>)}
      </>)}
      {!['invited', 'withdrawn'].includes(e.state) && (confirm === e.id ? <>
        <button type="button" className="quiet block" disabled={busy} onClick={() => void load(e.id, { action: 'withdraw' })}>{t('confirm')}</button>
        <button type="button" className="quiet block" onClick={() => setConfirm('')}>{t('cancel')}</button>
      </> : <button type="button" className="quiet block" disabled={busy} onClick={() => setConfirm(e.id)}>{t('leave')}</button>)}
    </article>)}
    <button type="button" className="quiet block" disabled={busy} onClick={() => void load()}>{t('update')}</button>
  </section>;
}
