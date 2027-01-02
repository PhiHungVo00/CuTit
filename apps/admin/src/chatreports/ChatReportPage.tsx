import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminClient } from '@vietlearning/api-client/admin';
import type { AdminChatReportDetail, ChatReportQueueItem, ChatReportSnapshotItem, StaffRoleValue } from '@vietlearning/contracts/api';
import { useI18n, type T } from '../i18n.js';
import { CaseDialog } from '../ops.js';
import { errorText } from '../session.js';

type Status = ChatReportQueueItem['status'];
type TargetType = NonNullable<ChatReportQueueItem['targetType']>;
const STATUSES: Status[] = ['open', 'reviewing', 'actioned', 'dismissed'];
const TARGET_TYPES: TargetType[] = ['message', 'profile', 'group', 'call'];
const DAY = 86_400_000;
/** thời hạn khóa: số ngày, null = vĩnh viễn (BUỘC chọn rõ, có xác nhận) */
const DURATIONS: Array<number | null> = [1, 7, 30, null];

function queueSummaryText(t: T, item: ChatReportQueueItem): string {
  const target = item.targetType ?? 'message';
  if (target === 'profile') return item.targetField ? `${t('chatTarget_profile')} · ${t(`chatField_${item.targetField}`)}` : t('chatMetaProfile');
  if (target === 'group') return t('chatMetaGroup');
  if (target === 'call') return t('chatMetaCall');
  return t('chatCounts', { m: item.messageCount, f: item.fileCount });
}

/**
 * Hàng chờ báo cáo an toàn: tin nhắn, hồ sơ, nhóm chat và cuộc gọi. Chủ app CHỈ thấy snapshot trong báo cáo (≤ 30 tin
 * chụp lúc báo cáo hoặc thông tin công khai của đối tượng), không có chỗ duyệt cuộc trò chuyện hay dữ liệu riêng khác.
 * Nội dung là văn bản thuần; ảnh/giọng nói lấy bằng URL ký 5 phút (mỗi lần xin ghi một dòng nhật ký).
 */
export function ChatReportPage({ client, roles }: { client: AdminClient; roles: readonly StaffRoleValue[] }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<Status | ''>('');
  const [targetType, setTargetType] = useState<TargetType | ''>('');
  const [items, setItems] = useState<ChatReportQueueItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const seq = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;

  const load = useCallback(
    async (after: string | null) => {
      const mine = ++seq.current;
      setLoading(true);
      setError(null);
      try {
        const r = await client.chatQueue({ status: status || undefined, targetType: targetType || undefined, cursor: after ?? undefined });
        if (mine !== seq.current) return;
        setItems((prev) => (after ? [...prev, ...r.items.filter((i) => !prev.some((p) => p.id === i.id))] : r.items));
        setCursor(r.nextCursor);
        setPending(r.pendingCount);
      } catch (e) {
        if (mine === seq.current) setError(errorText(tRef.current, e));
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [client, status, targetType]
  );
  useEffect(() => {
    setItems([]);
    setCursor(null);
    void load(null);
  }, [load]);

  return (
    <div className="split">
      <section aria-labelledby="chatq-h" className="ops-panel list">
        <h2 id="chatq-h" className="sr-only">{t('chatQueueTitle')}</h2>
        {pending !== null ? (
          <header className="ops-panel-actions">
            <span className="ops-count" role="status">{t('chatPending', { n: pending })}</span>
          </header>
        ) : null}
        <label>
          {t('statusLabel')}
          <select value={status} onChange={(e) => setStatus(e.target.value as Status | '')}>
            <option value="">{t('all')}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{t(`chatStatus_${s}`)}</option>
            ))}
          </select>
        </label>
        <label>
          {t('chatTargetFilter')}
          <select value={targetType} onChange={(e) => setTargetType(e.target.value as TargetType | '')}>
            <option value="">{t('all')}</option>
            {TARGET_TYPES.map((k) => (
              <option key={k} value={k}>{t(`chatTarget_${k}`)}</option>
            ))}
          </select>
        </label>
        {error ? (
          <p role="alert" className="error">
            {error} <button type="button" className="linklike" onClick={() => void load(null)}>{t('retry')}</button>
          </p>
        ) : null}
        {!loading && !error && items.length === 0 ? <p className="muted">{t('chatEmpty')}</p> : null}
        <ul className="items">
          {items.map((i) => (
            <li key={i.id}>
              <button type="button" className="item" aria-current={selected === i.id ? 'true' : undefined} onClick={() => setSelected(i.id)}>
                <span className="row gap">
                  <span className={`chip st-${i.status === 'open' ? 'received' : i.status === 'reviewing' ? 'in_progress' : 'done'}`}>{t(`chatStatus_${i.status}`)}</span>{' '}
                  <span className="chip">{t(`chatTarget_${i.targetType ?? 'message'}`)}</span>{' '}
                  <strong className="excerpt">{t(`reason_${i.reason}`)}</strong>
                </span>
                <span className="muted small">
                  {queueSummaryText(t, i)} · {new Date(i.createdAt).toLocaleString()}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {loading ? <p role="status" className="muted">{t('loading')}</p> : null}
        {cursor && !loading ? <Button onClick={() => void load(cursor)}>{t('loadMore')}</Button> : null}
      </section>
      <CaseDialog open={selected !== null} onClose={() => setSelected(null)}>
        {selected ? (
          <ReportDetail
            key={selected}
            client={client}
            id={selected}
            canAct={roles.includes('owner')}
            onChanged={(d) => setItems((prev) => prev.map((i) => (i.id === d.id ? { ...i, status: d.status } : i)))}
          />
        ) : null}
      </CaseDialog>
    </div>
  );
}

function ReportDetail({ client, id, canAct, onChanged }: { client: AdminClient; id: string; canAct: boolean; onChanged: (d: AdminChatReportDetail) => void }) {
  const { t } = useI18n();
  const [detail, setDetail] = useState<AdminChatReportDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tRef = useRef(t);
  tRef.current = t;
  useEffect(() => {
    let live = true;
    client
      .chatReport(id)
      .then((d) => {
        if (!live) return;
        setDetail(d);
        onChanged(d);
      })
      .catch((e) => live && setError(errorText(tRef.current, e)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, id]);

  if (error) return <p role="alert" className="error">{error}</p>;
  if (!detail) return <p role="status" className="muted">{t('loading')}</p>;
  return (
    <article className="card" aria-labelledby="chatd-h">
      <p className="eyebrow">{t('panelChatEyebrow')}</p>
      <h2 id="chatd-h">{t('chatDetailTitle')}</h2>
      <p className="row gap">
        <span className="chip">{t(`chatTarget_${detail.targetType ?? 'message'}`)}</span>
        {detail.targetField ? <span className="chip">{t(`chatField_${detail.targetField}`)}</span> : null}
        <span className="chip">{t(`reason_${detail.reason}`)}</span>
        <span className="chip">{t(`chatStatus_${detail.status}`)}</span>
        {detail.reportedRestricted ? <span className="chip st-warn">{t('chatRestrictedNow')}</span> : null}
        <span className="muted small">
          {t('chatReporter')}: {detail.reporterIdShort ?? '—'} · {t('chatReported')}: {detail.reportedUserIdShort ?? '—'} · {new Date(detail.createdAt).toLocaleString()}
        </span>
      </p>
      {detail.note ? <p className="body-text">{detail.note}</p> : null}
      {detail.targetInfo ? <TargetInfoBlock detail={detail} /> : null}
      {(detail.targetType ?? 'message') === 'message' || detail.snapshot.length > 0 ? (
        <>
          <h3>{t('chatSnapshot')}</h3>
          <ol className="timeline">
            {detail.snapshot.map((m) => (
              <SnapshotRow key={m.seq} client={client} reportId={detail.id} m={m} />
            ))}
          </ol>
        </>
      ) : (
        <p className="muted small">{t('chatNoSnapshot')}</p>
      )}
      {canAct ? <DeleteReportedMessage client={client} detail={detail} /> : null}
      <ResolveForm
        client={client}
        detail={detail}
        canAct={canAct}
        onDone={(d) => {
          setDetail(d);
          onChanged(d);
        }}
      />
    </article>
  );
}

function DeleteReportedMessage({ client, detail }: { client: AdminClient; detail: AdminChatReportDetail }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const titleId = useId();
  const [deleted, setDeleted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function remove() {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await client.chatDeleteReportedMessage(detail.id);
      setDeleted(true);
      setConfirming(false);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  if (deleted) return <p role="status">{t('chatMessageDeleted')}</p>;
  if (!detail.canDeleteMessage) return null;
  return (
    <div className="status-form">
      <Button variant="secondary" onClick={() => setConfirming(true)}>{t('chatDeleteMessage')}</Button>
      <CaseDialog open={confirming} labelledBy={titleId} onClose={() => setConfirming(false)} closeDisabled={busy} className="release-confirm">
          <h2 id={titleId}>{t('chatDeleteMessageTitle')}</h2>
          <p><strong>{t('chatDeleteMessageTarget', { id: detail.id.slice(0, 8) })}</strong></p>
          <p>{t('chatDeleteMessageBody')}</p>
          {error ? <p className="error" role="alert">{errorText(t, error)}</p> : null}
          <div className="row gap">
            <Button variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>{t('chatModerationCancel')}</Button>
            <Button variant="danger" busy={busy} onClick={() => void remove()}>{t('chatDeleteMessage')}</Button>
          </div>
      </CaseDialog>
    </div>
  );
}

function TargetInfoBlock({ detail }: { detail: AdminChatReportDetail }) {
  const { t } = useI18n();
  const info = detail.targetInfo;
  if (!info) return null;
  return (
    <section aria-labelledby="chat-ti-h">
      <h3 id="chat-ti-h">{t('chatTargetInfoTitle')}</h3>
      {info.kind === 'profile' ? (
        <dl className="muted small">
          {info.displayName ? (<><dt>{t('chatInfoDisplayName')}</dt><dd>{info.displayName}</dd></>) : null}
          {info.handle ? (<><dt>{t('chatInfoHandle')}</dt><dd>@{info.handle}</dd></>) : null}
          <dt>{t('chatField_photo')}</dt>
          <dd>{info.hasAvatar ? t('chatInfoHasAvatar') : t('chatInfoNoAvatar')}</dd>
        </dl>
      ) : info.kind === 'group' ? (
        <dl className="muted small">
          <dt>{t('chatInfoGroupTitle')}</dt><dd>{info.title ?? '—'}</dd>
          <dt>{t('chatInfoGroupMembers')}</dt><dd>{info.memberCount}</dd>
        </dl>
      ) : (
        <dl className="muted small">
          {detail.callIdShort ? (<><dt>{t('chatInfoCallId')}</dt><dd>{detail.callIdShort}</dd></>) : null}
          <dt>{t('chatInfoCallKind')}</dt><dd>{info.callKind === 'video' ? t('chatInfoCallVideo') : t('chatInfoCallVoice')}</dd>
          <dt>{t('chatInfoCallTime')}</dt><dd>{new Date(info.startedAt).toLocaleString()}</dd>
          {info.endedAt ? (<><dt>{t('chatInfoCallEnd')}</dt><dd>{new Date(info.endedAt).toLocaleString()}</dd></>) : null}
          {info.endReason ? (<><dt>{t('chatInfoCallEndReason')}</dt><dd>{info.endReason}</dd></>) : null}
          <dt>{t('chatInfoCallParticipants')}</dt><dd>{info.participantCount}</dd>
        </dl>
      )}
    </section>
  );
}

function SnapshotRow({ client, reportId, m }: { client: AdminClient; reportId: string; m: ChatReportSnapshotItem }) {
  const { t } = useI18n();
  return (
    <li className={m.target ? 'target' : undefined}>
      <span className="muted small">
        #{m.seq} · {m.fromReported ? t('chatFromReported') : t('chatFromOther', { id: m.senderIdShort ?? '—' })} · {new Date(m.createdAt).toLocaleTimeString()}
      </span>{' '}
      {m.target ? <span className="chip st-warn">{t('chatTarget')}</span> : null}{' '}
      {m.deleted ? <em className="muted">{t('chatDeleted')}</em> : m.kind === 'system' ? <em className="muted">{t('chatSystem')}</em> : null}
      {m.body ? <span className="body-text">{m.body}</span> : null}
      {m.attachment ? <Evidence client={client} reportId={reportId} att={m.attachment} /> : null}
    </li>
  );
}

type Att = NonNullable<ChatReportSnapshotItem['attachment']>;
type Url = { s: 'idle' } | { s: 'loading' } | { s: 'ready'; url: string } | { s: 'error'; message: string };

/** Bằng chứng: chỉ xin URL khi người xử lý bấm "Xem" (mỗi lần xin ghi nhật ký), rồi hiện bằng <img>/<audio> trực tiếp từ URL ký. */
function Evidence({ client, reportId, att }: { client: AdminClient; reportId: string; att: Att }) {
  const { t } = useI18n();
  const [u, setU] = useState<Url>({ s: 'idle' });
  const [zoom, setZoom] = useState(false);
  const label = att.media === 'image' ? t('fileImage', { n: 1 }) : t('chatVoice');
  if (att.purged) return <p className="muted">{label}: {t('filePurged')}</p>;
  const open = async () => {
    setU({ s: 'loading' });
    try {
      setU({ s: 'ready', url: (await client.chatFileUrl(reportId, att.id)).url });
    } catch (e) {
      setU({ s: 'error', message: errorText(t, e) });
    }
  };
  if (u.s === 'idle') return <button type="button" className="linklike" onClick={() => void open()}>{t('chatViewEvidence', { what: label })}</button>;
  if (u.s === 'loading') return <span role="status" className="muted">{t('fileLoading')}</span>;
  if (u.s === 'error')
    return (
      <span role="alert" className="error">
        {u.message} <button type="button" className="linklike" onClick={() => void open()}>{t('fileReload')}</button>
      </span>
    );
  if (att.media === 'voice') return <audio src={u.url} controls preload="metadata" aria-label={label} onError={() => setU({ s: 'error', message: t('errFile') })} />;
  return (
    <figure className="file">
      <button type="button" className="linklike" aria-pressed={zoom} onClick={() => setZoom((z) => !z)}>
        <img src={u.url} alt={label} referrerPolicy="no-referrer" style={{ maxWidth: zoom ? '100%' : 160 }} onError={() => setU({ s: 'error', message: t('errFile') })} />
      </button>
      <figcaption className="muted small">{zoom ? t('chatZoomOut') : t('chatZoomIn')}</figcaption>
    </figure>
  );
}

function ResolveForm({ client, detail, canAct, onDone }: { client: AdminClient; detail: AdminChatReportDetail; canAct: boolean; onDone: (d: AdminChatReportDetail) => void }) {
  const { t } = useI18n();
  const closed = detail.status === 'actioned' || detail.status === 'dismissed';
  const [days, setDays] = useState<number | null>(7);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');

  async function run(action: 'dismiss' | 'warn' | 'restrict') {
    setBusy(true);
    setError(null);
    try {
      const until = action === 'restrict' && days !== null ? new Date(Date.now() + days * DAY).toISOString() : undefined;
      const trimmed = note.trim();
      onDone(await client.chatResolve(detail.id, { action, ...(trimmed && action === 'restrict' ? { note: trimmed } : {}), ...(until ? { until } : {}) }));
      setConfirming(false);
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setBusy(false);
    }
  }

  if (closed) return <p className="muted">{t('chatClosed', { action: detail.action ? t(`chatAction_${detail.action}`) : '—' })}</p>;
  const hasReportedUser = Boolean(detail.reportedUserIdShort);
  const durationLabel = days === null ? t('chatForever') : t('chatDays', { n: days });
  return (
    <div className="status-form">
      {!canAct ? <p className="muted">{t('readOnly')}</p> : null}
      {!hasReportedUser ? <p className="muted small">{t('chatNoTargetUser')}</p> : null}
      <label>
        {t('chatRestrictFor')}
        <select value={days === null ? 'x' : String(days)} onChange={(e) => (setDays(e.target.value === 'x' ? null : Number(e.target.value)), setConfirming(false))} disabled={!canAct || busy || !hasReportedUser}>
          {DURATIONS.map((d) => (
            <option key={String(d)} value={d === null ? 'x' : String(d)}>{d === null ? t('chatForever') : t('chatDays', { n: d })}</option>
          ))}
        </select>
      </label>
      <label>
        {t('chatReasonNote')}
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} disabled={!canAct || busy || !hasReportedUser} />
      </label>
      {error ? <p role="alert" className="error">{error}</p> : null}
      {confirming ? (
        <p role="alertdialog" aria-label={t('chatConfirmTitle')}>
          <strong>{t('chatConfirm', { dur: durationLabel })}</strong>{' '}
          <Button busy={busy} onClick={() => void run('restrict')}>{t('chatConfirmYes')}</Button>{' '}
          <button type="button" className="linklike" onClick={() => setConfirming(false)}>{t('chatConfirmNo')}</button>
        </p>
      ) : (
        <p className="row gap">
          <Button disabled={!canAct || busy} onClick={() => void run('dismiss')}>{t('chatDismiss')}</Button>
          <Button disabled={!canAct || busy || ((detail.targetType ?? 'message') !== 'message' && !hasReportedUser)} onClick={() => void run('warn')}>{t('chatWarn')}</Button>
          <Button disabled={!canAct || busy || !hasReportedUser} onClick={() => setConfirming(true)}>{t('chatRestrict')}</Button>
        </p>
      )}
    </div>
  );
}
