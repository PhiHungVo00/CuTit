import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { request } from '@vietlearning/api-client';
import {
  LearnerEventSchema, LearnerEventsSchema, type EventAction, type LearnerEvent
} from '@vietlearning/contracts/api/private-event';
import { defineMessages, useLearner } from '@vietlearning/state';
import { CuProp } from '@vietlearning/ui/cu';
import { EventStandings } from '../events/EventStandings';
import { VocabularyQuiz } from './VocabularyQuiz';

import { sharingEnabled } from '../events/gate';
const Board = sharingEnabled ? lazy(() => import('../events/EventBoard')) : null;

const { useT } = defineMessages({
  group: 'Sự kiện nhóm', vocabulary: 'Thử thách từ vựng', begin: 'Bắt đầu', end: 'Kết thúc',
  consent: 'Tôi đồng ý chia sẻ điểm bằng bí danh với người cùng thi trong các nhóm chat của tôi.',
  rules: '5 câu, 1 lượt, không cộng XP. Chỉ người đã nộp xem được bảng điểm sau khi kết thúc, trong 24 giờ.',
  join: 'Tham gia', update: 'Cập nhật', waiting: 'Đã tham gia. Chờ giờ mở đề.',
  submitted: 'Đã nộp. Đợi kết thúc để xem điểm.', withdrawn: 'Bạn đã rút khỏi sự kiện.',
  leave: 'Rút khỏi sự kiện', confirm: 'Xóa điểm và rút, không thể tham gia lại',
  cancel: 'Hủy', error: 'Chưa thể cập nhật sự kiện. Thử lại nhé.'
}, {
  group: 'Group events', vocabulary: 'Vocabulary challenge', begin: 'Starts', end: 'Ends',
  consent: 'I agree to share my score under an alias with other participants in my chat groups.',
  rules: '5 questions, one attempt, no XP. Only those who submit can see standings for 24 hours after the event ends.',
  join: 'Join event', update: 'Refresh', waiting: 'You joined. Waiting for the start.',
  submitted: 'Submitted. Scores will be available when the event ends.', withdrawn: 'You withdrew from the event.',
  leave: 'Withdraw from event', confirm: 'Delete score and withdraw permanently',
  cancel: 'Cancel', error: 'Could not update events. Please try again.'
});

const path = '/v1/private-events';
const dashedRule = '1px dashed var(--book-rim)';
const grid = { display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 12 };
const buttonSize = { minWidth: 44, minHeight: 44 };
const styles = {
  notebook: { minWidth: 0, overflowWrap: 'anywhere', background: 'var(--map-paper)', borderColor: 'var(--book-rim)' },
  header: { minHeight: 0, padding: '12px 16px', background: 'var(--zone-passport)' },
  eyebrow: { fontSize: 12, color: 'var(--ink)' },
  heading: { font: '800 26px/1.25 var(--display)', margin: 0 },
  sticker: { flex: '0 0 48px', padding: 4, border: '2px solid var(--card)', borderRadius: 12,
    background: 'var(--violet)', boxShadow: '0 2px var(--book-rim)', transform: 'rotate(7deg)' },
  content: { ...grid, padding: '12px 16px 8px' },
  page: { ...grid, borderTop: dashedRule, paddingTop: 12 },
  title: { font: '800 18px/1.25 var(--display)' },
  rules: { color: 'var(--muted)', fontSize: 13 },
  schedule: { marginTop: 4, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--muted)', fontSize: 13 },
  time: { display: 'inline-block' },
  status: { background: 'var(--moss)', borderRadius: 'var(--r-ctl)', padding: '8px 12px' },
  leave: { ...buttonSize, justifySelf: 'start', background: 'transparent', borderColor: 'transparent' },
  confirm: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  footer: { display: 'flex', justifyContent: 'flex-end', borderTop: dashedRule, paddingTop: 8 },
} satisfies Record<string, CSSProperties>;

function EventSchedule({ startsAt, endsAt }: Pick<LearnerEvent, 'startsAt' | 'endsAt'>) {
  const t = useT();
  const locale = useLearner(s => s.preferences.uiLanguage) === 'vi' ? 'vi-VN' : 'en-US';
  const start = new Date(startsAt), end = new Date(endsAt);
  const day = new Intl.DateTimeFormat(locale, {
    day: '2-digit', month: '2-digit', year: start.getFullYear() !== end.getFullYear() ? 'numeric' : undefined,
  });
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const firstDay = day.format(start).replace(/-/g, '/');
  const lastDay = day.format(end).replace(/-/g, '/');
  return <p style={styles.schedule}>
    <time dateTime={startsAt} style={styles.time}><span className="sr-only">{t('begin')} </span>{firstDay} · {clock.format(start)}</time>
    <span aria-hidden="true">{' → '}</span>
    <time dateTime={endsAt} style={styles.time}><span className="sr-only">{t('end')} </span>
      {lastDay !== firstDay && `${lastDay} · `}{clock.format(end)}
    </time>
  </p>;
}

function nextBoundary(events: LearnerEvent[], after: number) {
  return Math.min(...events.flatMap((e) => [Date.parse(e.startsAt), Date.parse(e.endsAt), Date.parse(e.endsAt) + 86_400_000])
    .filter((at) => at > after));
}

export default function PrivateEventsPanel() {
  const t = useT();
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
  return <section className="card route-mock" aria-label={t('group')} aria-busy={busy} style={styles.notebook}>
    <header className="mock-hero" style={styles.header}>
      <div>
        <p className="eyebrow" style={styles.eyebrow}>{t('vocabulary')}</p>
        <h2 style={styles.heading}>{t('group')}</h2>
      </div>
      <span style={styles.sticker} aria-hidden="true"><CuProp id="card-book" /></span>
    </header>
    <div style={styles.content}>
      <p style={styles.rules}>{t('rules')}</p>
      {failed && <p role="alert" style={{ ...styles.status, background: 'var(--error)', color: 'var(--rust)' }}>{t('error')}</p>}
      {events.map((e) => <article key={e.id} style={styles.page}>
        <div>
          <h3 style={styles.title}>{e.title}</h3>
          <EventSchedule startsAt={e.startsAt} endsAt={e.endsAt} />
        </div>
        {e.state === 'invited' && <>
          <label className="checkpref"><input style={{ flexShrink: 0 }} type="checkbox" checked={consent === e.id} disabled={busy}
            onChange={(ev) => setConsent(ev.target.checked ? e.id : '')} /> {t('consent')}</label>
          <button className="cta block" style={{ minHeight: 48 }} type="button" disabled={busy || consent !== e.id}
            onClick={() => void load(e.id, { action: 'join', consent: true })}>{t('join')}</button>
        </>}
        {e.state === 'play' && <VocabularyQuiz round={e} busy={busy} submit={(answers) => void load(e.id, { action: 'submit', answers })} />}
        {(e.state === 'waiting' || e.state === 'submitted' || e.state === 'withdrawn') && <p role="status" style={styles.status}>{t(e.state)}</p>}
        {e.state === 'finalized' && (Board ? <Suspense fallback={null}><Board id={e.id} /></Suspense> : <div><EventStandings rows={e.standings} /></div>)}
        {!['invited', 'withdrawn'].includes(e.state) && (confirm === e.id ? <div style={styles.confirm}>
          <button type="button" className="quiet" style={buttonSize} disabled={busy} onClick={() => void load(e.id, { action: 'withdraw' })}>{t('confirm')}</button>
          <button type="button" className="quiet" style={buttonSize} onClick={() => setConfirm('')}>{t('cancel')}</button>
        </div> : <button type="button" className="quiet" style={styles.leave} disabled={busy} onClick={() => setConfirm(e.id)}>{t('leave')}</button>)}
      </article>)}
      <footer style={styles.footer}>
        <button type="button" className="quiet" style={buttonSize} disabled={busy} onClick={() => void load()}>{t('update')}</button>
      </footer>
    </div>
  </section>;
}
