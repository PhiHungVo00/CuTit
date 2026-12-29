import { useState, type FormEvent } from 'react';
import { Button } from '@vietlearning/ui';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import type { AdminEvent, EventTransition } from '@vietlearning/contracts/api/private-event';
import { useI18n } from '../i18n';
import { errorText } from '../session';
import { useContentRequest } from './useContentRequest';
import { ContentEmpty } from './ContentArtwork';
import './private-events.css';

type Client = Pick<AdminClient, 'privateEvents' | 'createPrivateEvent' | 'reviewPrivateEvent'>;
const copy = {
  vi: {
    create: 'Tạo sự kiện', draft: 'Bản nháp', pending: 'Chờ duyệt', approved: 'Đã duyệt',
    scheduled: 'Đã lên lịch', live: 'Đang diễn ra', finalized: 'Đã kết thúc',
    title: 'Tên sự kiện', start: 'Bắt đầu', end: 'Kết thúc', source: 'Bộ câu hỏi', choose: 'Chọn bộ đã phát hành',
    set: '5 câu từ vựng · bản ', save: 'Lưu bản nháp', preview: 'Xem đề và đáp án', list: 'Lịch sự kiện',
    submit: 'Gửi duyệt', approve: 'Duyệt đề', publish: 'Phát hành cho mọi nhóm', refresh: 'Cập nhật', confirm: 'Xác nhận phát hành',
    schedule: 'Giờ địa phương của bạn. Tối đa 24 giờ, kết thúc trong 7 ngày tới.',
    expired: 'Đã quá giờ bắt đầu. Hãy tạo lịch khác.', invalid: 'Kiểm tra lại khoảng thời gian và tên sự kiện.',
    intro: 'Gửi tới mọi nhóm chat có 2–20 người. Người khác phải duyệt đề. Không cộng XP. Bảng điểm ẩn sau 24 giờ kể từ lúc kết thúc.',
    empty: 'Chưa có sự kiện', loading: 'Đang tải…', cancel: 'Hủy', done: 'Đã lưu thay đổi.'
  },
  en: {
    create: 'Create event', draft: 'Draft', pending: 'In review', approved: 'Approved',
    scheduled: 'Scheduled', live: 'Live', finalized: 'Ended', title: 'Event name', start: 'Starts', end: 'Ends',
    source: 'Question set', choose: 'Select published set', set: '5 vocabulary questions · v', save: 'Save draft',
    preview: 'Preview questions and answers', list: 'Event schedule', submit: 'Send for review',
    approve: 'Approve questions', publish: 'Publish to all groups', refresh: 'Refresh', confirm: 'Confirm publication',
    schedule: 'Local time. Up to 24 hours, ending within the next 7 days.',
    expired: 'Past the scheduled start. Create a new event.', invalid: 'Check the dates and event name.',
    intro: 'Sent to every chat group with 2–20 people. Another person must review. No XP. Standings disappear 24 hours after the end.',
    empty: 'No events yet', loading: 'Loading…', cancel: 'Cancel', done: 'Changes saved.'
  }
};

export function PrivateEventsPage({ client, canReview }: { client: Client; canReview: boolean }) {
  const { lang, t } = useI18n();
  const c = copy[lang];
  const feed = useContentRequest(client.privateEvents, [client]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saved, setSaved] = useState(false);
  const date = (iso: string) => new Date(iso).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en', { dateStyle: 'short', timeStyle: 'short' });
  async function run(change: () => Promise<unknown>) {
    if (working) return;
    setWorking(true);
    setError('');
    setConfirm('');
    setSaved(false);
    try {
      await change();
      setSaved(true);
      feed.retry();
    } catch (e) {
      // Không để đề, đáp án và nút duyệt cũ trên màn hình khi quyền hoặc trạng thái đã đổi.
      if (e instanceof AdminRequestError &&
        (e.kind === 'disabled' || [401, 403, 404, 409].includes(e.status ?? 0))) {
        feed.retry();
      } else {
        setError(errorText(t, e));
      }
    } finally {
      setWorking(false);
    }
  }
  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const title = String(data.get('name')).trim();
    const start = new Date(String(data.get('starts')));
    const end = new Date(String(data.get('ends')));
    const version = Number(data.get('version'));
    const now = Date.now();
    if (!title || !version || !(+start > now && end > start && +end - +start <= 86_400_000 && +end - now <= 7 * 86_400_000)) {
      setSaved(false);
      return setError(c.invalid);
    }
    const form = e.currentTarget;
    void run(async () => {
      await client.createPrivateEvent({ title, startsAt: start.toISOString(), endsAt: end.toISOString(), version });
      form.reset();
    });
  }
  function next(e: AdminEvent): EventTransition | undefined {
    if (e.mine && e.state === 'draft') return 'submit';
    if (!e.mine && canReview && e.state === 'pending') return 'approve';
    if (!e.mine && canReview && e.state === 'approved') return 'publish';
    return undefined;
  }
  return <>
    {error && <p role="alert" className="error">{error}</p>}
    {saved && <p role="status">{c.done}</p>}
    <div className="content-layout release-layout ops-pilots">
      <section className="ops-panel">
        <div className="ops-panel-title"><h2>{c.create}</h2></div>
        <p className="ops-pilot-rules">{c.intro}</p>
        <form onSubmit={create}>
          <fieldset disabled={working || !feed.data} className="content-fieldset">
            <div className="content-fields">
              <label>{c.title}<input name="name" required maxLength={60} /></label>
              <label>{c.source}<select name="version" required defaultValue="" key={feed.data?.version}>
                <option value="" disabled>{c.choose}</option>
                {!!feed.data?.version && <option value={feed.data.version}>{c.set}{feed.data.version}</option>}
              </select></label>
              <div className="ops-pilot-times">
                <label>{c.start}<input type="datetime-local" required name="starts" /></label>
                <label>{c.end}<input type="datetime-local" required name="ends" /></label>
              </div>
            </div>
            <p className="muted ops-pilot-hint">{c.schedule}</p>
            <Button type="submit" disabled={!feed.data?.version || working}>{c.save}</Button>
          </fieldset>
        </form>
      </section>
      <section className="ops-panel">
        <div className="ops-panel-title"><h2>{c.list}</h2>
          <Button type="button" variant="secondary" disabled={working} onClick={() => { setConfirm(''); feed.retry(); }}>{c.refresh}</Button>
        </div>
        {feed.error ? <p role="alert">{errorText(t, feed.error)}</p> : !feed.data ? <p role="status">{c.loading}</p> : null}
        {feed.data?.events.length === 0 && <ContentEmpty scene="library" title={c.empty} />}
        {feed.data?.events.map((e) => {
          const action = next(e);
          const advance = () => void run(() => client.reviewPrivateEvent(e.id, action!));
          return <article key={e.id} className="ops-pilot-record">
            <div className="ops-pilot-meta">
              <span className="ops-count" data-phase={e.state}>{c[e.state]}</span>
              <span>{c.set}{e.version}</span>
            </div>
            <h3>{e.title}</h3>
            <p className="muted ops-pilot-window">
              <time dateTime={e.startsAt}>{date(e.startsAt)}</time> → <time dateTime={e.endsAt}>{date(e.endsAt)}</time>
            </p>
            <details className="private-event-preview">
              <summary>{c.preview}</summary>
              <ol>
                {e.questions.map((q, i) => (
                  <li key={i}>
                    <b lang="vi">{i + 1}. {q.prompt}</b>
                    <div className="ops-pilot-answers" lang="en">
                      {q.options.map((o, n) => n === q.correct
                        ? <strong key={n}>✓ {o}</strong>
                        : <span key={n}>{o}</span>)}
                    </div>
                  </li>
                ))}
              </ol>
            </details>
            {action && (Date.parse(e.startsAt) <= Date.now() ? <p>{c.expired}</p> :
              <div className="content-actions">{confirm === e.id ? <>
                <Button type="button" disabled={working} onClick={advance}>{c.confirm}</Button>
                <Button type="button" variant="secondary" onClick={() => setConfirm('')}>{c.cancel}</Button>
              </> : <Button type="button" disabled={working} onClick={() => action === 'publish' ? setConfirm(e.id) : advance()}>{c[action]}</Button>}</div>)}
          </article>;
        })}
      </section>
    </div>
  </>;
}
