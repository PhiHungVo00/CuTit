import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminClient } from '@vietlearning/api-client/admin';
import { FEEDBACK_LIMITS, type AdminFeedbackDetail, type FeedbackStatus, type StaffRoleValue } from '@vietlearning/contracts/api';
import { useI18n } from '../i18n.js';
import { appChannelLabel } from '../appClients.js';
import { localeLabel, platformLabel, screenLabel } from '../friendly.js';
import { CaseDialog, OpsGlyph } from '../ops.js';
import { can, errorText } from '../session.js';

const STATUSES: FeedbackStatus[] = ['received', 'in_progress', 'done'];

/** Chi tiết một góp ý: nội dung (văn bản thuần), bối cảnh, tệp đính kèm (URL ký), lịch sử, đổi trạng thái + lời nhắn. */
export function DetailPanel({ client, id, roles, onUpdated, onDeleted }: {
  client: AdminClient;
  id: string;
  roles: readonly StaffRoleValue[];
  onUpdated: (d: AdminFeedbackDetail) => void;
  onDeleted?: (id: string) => void;
}) {
  const { t } = useI18n();
  const deleteTitleId = useId();
  const [detail, setDetail] = useState<AdminFeedbackDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // đổi ngôn ngữ không được kích hoạt tải lại chi tiết (và càng không xin lại URL tệp: mỗi lần xin ghi một dòng nhật ký)
  const tRef = useRef(t);
  tRef.current = t;

  const load = useCallback(() => {
    let live = true;
    setError(null);
    client
      .detail(id)
      .then((d) => live && setDetail(d))
      .catch((e) => live && setError(errorText(tRef.current, e)));
    return () => {
      live = false;
    };
  }, [client, id]);
  useEffect(() => load(), [load]);

  if (error)
    return (
      <div role="alert" className="error">
        {error} <button type="button" className="linklike" onClick={() => load()}>{t('retry')}</button>
      </div>
    );
  if (!detail) return <p role="status" className="muted">{t('loading')}</p>;

  const allowDelete = can.deleteFeedback(roles) && Boolean(client.deleteFeedback);
  const liveFiles = detail.files.filter((f) => !f.purged).length;
  async function handleDelete() {
    if (!allowDelete || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await client.deleteFeedback(detail!.id);
      setConfirmDelete(false);
      onDeleted?.(detail!.id);
    } catch (e) {
      setDeleteError(errorText(tRef.current, e));
    } finally {
      setDeleting(false);
    }
  }

  const ctx = detail.context;
  return (
    <article aria-labelledby="detail-h" className="card">
      <p className="eyebrow">{t('panelQueueEyebrow')}</p>
      <h2 id="detail-h">{t('detailTitle')}</h2>
      <p className="row gap">
        <span className={`chip kind-${detail.kind}`}>{t(`kind_${detail.kind}`)}</span>
        <span className={`chip st-${detail.status}`}>{t(`status_${detail.status}`)}</span>
        <span className="muted small">{t('fromUser', { id: detail.userIdShort })} · {new Date(detail.createdAt).toLocaleString()}</span>
        {detail.accountPendingDeletion ? <span className="chip st-warn">{t('deletionPending')}</span> : null}
      </p>
      {/* văn bản thuần, giữ xuống dòng bằng CSS (white-space: pre-wrap); KHÔNG dùng dangerouslySetInnerHTML */}
      <p className="body-text">{detail.body}</p>

      <section className="ops-block ops-block-ctx" aria-labelledby="ctx-h">
        <h3 id="ctx-h"><OpsGlyph name="book" />{t('context')}</h3>
        <dl className="ctx">
          <dt>{t('ctxVersion')}</dt>
          <dd>{detail.appChannel ? `${appChannelLabel(t, detail.appChannel)} · ` : ''}{ctx.appVersion}</dd>
          {platformLabel(t, ctx.platform, ctx.osVersion) ? (
            <>
              <dt>{t('ctxPlatform')}</dt>
              <dd>{platformLabel(t, ctx.platform, ctx.osVersion)}{localeLabel(t, ctx.locale) ? ` · ${localeLabel(t, ctx.locale)}` : ''}</dd>
            </>
          ) : null}
          {screenLabel(t, ctx.route) ? (
            <>
              <dt>{t('ctxRoute')}</dt>
              <dd>{screenLabel(t, ctx.route)}</dd>
            </>
          ) : null}
          {ctx.error ? (
            <>
              <dt>{t('ctxError')}</dt>
              <dd>{t('ctxFatal')}</dd>
            </>
          ) : null}
        </dl>
      </section>

      {detail.files.length > 0 ? (
        <section className="ops-block ops-block-files" aria-labelledby="files-h">
          <h3 id="files-h"><OpsGlyph name="stamp" />{t('attachments')}</h3>
          <div className="files">
            {detail.files.map((f, i) => (
              <FileView key={f.id} client={client} feedbackId={detail.id} file={f} index={i + 1} allowed={can.viewFiles(roles)} />
            ))}
          </div>
        </section>
      ) : null}

      {detail.events.length > 0 ? (
        <>
          <h3>{t('timeline')}</h3>
          <ol className="timeline">
            {detail.events.map((e, i) => (
              <li key={i}>
                <span className="muted small">{new Date(e.at).toLocaleString()}</span>{' '}
                {e.status ? <span className={`chip st-${e.status}`}>{t(`status_${e.status}`)}</span> : null}{' '}
                {e.message ? <span className="body-text">{e.message}</span> : null}
              </li>
            ))}
          </ol>
        </>
      ) : null}

      <StatusForm key={detail.id} client={client} detail={detail} canChange={can.changeStatus(roles)} onSaved={(d) => (setDetail(d), onUpdated(d))} />
      {allowDelete ? (
        <div className="row gap content-actions">
          <Button type="button" variant="secondary" disabled={deleting} onClick={() => { setDeleteError(null); setConfirmDelete(true); }}>
            {t('feedbackDeleteBtn')}
          </Button>
        </div>
      ) : null}
      {allowDelete ? (
        <CaseDialog open={confirmDelete} labelledBy={deleteTitleId} closeLabel={t('feedbackDeleteCancel')} closeDisabled={deleting} onClose={() => setConfirmDelete(false)} className="release-confirm">
          <h3 id={deleteTitleId}>{t('feedbackDeleteTitle')}</h3>
          <p><strong>{t('feedbackDeleteTarget', { id: detail.id.slice(0, 8) })}</strong></p>
          <p className="muted">{t('feedbackDeleteHint')}</p>
          {liveFiles > 0 ? <p>{t('feedbackDeleteFiles', { n: liveFiles })}</p> : null}
          {deleteError ? <p role="alert" className="error">{deleteError}</p> : null}
          <div className="row gap content-actions">
            <Button type="button" variant="secondary" disabled={deleting} onClick={() => setConfirmDelete(false)}>{t('feedbackDeleteCancel')}</Button>
            <Button type="button" variant="danger" busy={deleting} onClick={() => void handleDelete()}>{t('feedbackDeleteConfirm')}</Button>
          </div>
        </CaseDialog>
      ) : null}
    </article>
  );
}

type FileInfo = AdminFeedbackDetail['files'][number];
type Url = { s: 'loading' } | { s: 'ready'; url: string } | { s: 'error'; message: string };

/**
 * Tệp đính kèm: xin URL ký (5 phút) rồi hiện bằng `<img>` hoặc `<video controls>` TRỰC TIẾP từ URL đó.
 * Không bao giờ tải nội dung về để chèn vào trang, không `<iframe>/<object>/<embed>`, không HTML/SVG người dùng:
 * Gateway chỉ phát đúng 3 loại ảnh raster + 3 loại video và trang quản trị (CSP) chỉ cho `img-src`/`media-src` tới Gateway.
 * Hết hạn / lỗi tải ⇒ nút "Tải lại tệp" xin URL mới.
 */
function FileView({ client, feedbackId, file, index, allowed }: { client: AdminClient; feedbackId: string; file: FileInfo; index: number; allowed: boolean }) {
  const { t } = useI18n();
  const [u, setU] = useState<Url>({ s: 'loading' });
  const [nonce, setNonce] = useState(0);
  const tRef = useRef(t);
  tRef.current = t;
  const label = file.media === 'image' ? t('fileImage', { n: index }) : t('fileVideo', { n: index });

  useEffect(() => {
    if (file.purged || !allowed) return;
    let live = true;
    setU({ s: 'loading' });
    client
      .fileUrl(feedbackId, file.id)
      .then((r) => live && setU({ s: 'ready', url: r.url }))
      .catch((e) => live && setU({ s: 'error', message: errorText(tRef.current, e) }));
    return () => {
      live = false;
    };
  }, [client, feedbackId, file.id, file.purged, allowed, nonce]);

  if (file.purged) return <p className="muted">{label}: {t('filePurged')}</p>;
  if (!allowed) return <p className="muted">{label}: {t('errForbidden')}</p>;
  if (u.s === 'loading') return <p role="status" className="muted">{label}: {t('fileLoading')}</p>;
  if (u.s === 'error')
    return (
      <p role="alert" className="error">
        {label}: {u.message} <button type="button" className="linklike" onClick={() => setNonce((n) => n + 1)}>{t('fileReload')}</button>
      </p>
    );
  const reload = (
    <button type="button" className="linklike" onClick={() => setNonce((n) => n + 1)}>{t('fileReload')}</button>
  );
  return (
    <figure className="file">
      {file.media === 'image' ? (
        <img src={u.url} alt={label} referrerPolicy="no-referrer" loading="lazy" onError={() => setU({ s: 'error', message: t('errFile') })} />
      ) : (
        <video src={u.url} controls preload="metadata" playsInline onError={() => setU({ s: 'error', message: t('errFile') })} aria-label={label} />
      )}
      <figcaption className="muted small">{label} · {reload}</figcaption>
    </figure>
  );
}

function StatusForm({ client, detail, canChange, onSaved }: { client: AdminClient; detail: AdminFeedbackDetail; canChange: boolean; onSaved: (d: AdminFeedbackDetail) => void }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<FeedbackStatus>(detail.status);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const trimmed = message.trim();
  const unchanged = status === detail.status && !trimmed;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (unchanged || !canChange) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const d = await client.setStatus(detail.id, { status, ...(trimmed ? { message: trimmed } : {}) });
      setMessage('');
      setSaved(true);
      onSaved(d);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="status-form" noValidate>
      {!canChange ? <p className="muted">{t('readOnly')}</p> : null}
      <label>
        {t('statusLabel')}
        <select value={status} onChange={(e) => setStatus(e.target.value as FeedbackStatus)} disabled={!canChange || busy}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>{t(`status_${s}`)}</option>
          ))}
        </select>
      </label>
      <label>
        {t('messageLabel')}
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={FEEDBACK_LIMITS.replyMax} rows={3} disabled={!canChange || busy} />
        <span className="muted small">{t('messageCount', { n: [...message].length, max: FEEDBACK_LIMITS.replyMax })}</span>
      </label>
      {error ? <p role="alert" className="error">{error}</p> : null}
      {saved ? <p role="status" className="ok">{t('saved')}</p> : null}
      <Button type="submit" busy={busy} disabled={!canChange || unchanged}>{t('saveBtn')}</Button>
    </form>
  );
}
