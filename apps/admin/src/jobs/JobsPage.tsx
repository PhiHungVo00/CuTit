import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@vietlearning/ui';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import {
  CONTENT_JOB_CANCELLED_ERROR,
  ContentJobKindSchema,
  ContentJobStatusSchema,
  type AdminContentJobItem
} from '@vietlearning/contracts/api';
import { useI18n } from '../i18n.js';
import { CaseDialog } from '../ops.js';
import { errorText } from '../session.js';

type Kind = AdminContentJobItem['kind'];
type Status = AdminContentJobItem['status'];

const statusChip = (s: Status) =>
  s === 'ready' || s === 'accepted' ? 'chip st-done' : s === 'failed' ? 'chip st-warn' : 'chip st-in_progress';

const retryCopy = {
  vi: {
    action: 'Thao tác', retry: 'Chạy lại', file: 'Chọn lại tệp nguồn cùng định dạng',
    queued: 'Đã xếp lượt chạy lại vào hàng chờ.', unsupported: 'Máy chủ chưa hỗ trợ.',
    conflict: 'Việc này đã được chạy lại hoặc không còn ở trạng thái lỗi.',
    mismatch: 'Hãy chọn tệp cùng định dạng với việc bị lỗi.', gone: 'Không tìm thấy việc nền.',
    cancel: 'Hủy việc nền', cancelTitle: 'Hủy việc nền đang chờ?',
    cancelHint: 'Việc này sẽ dừng xử lý và được giữ trong lịch sử với trạng thái Đã hủy. Thao tác không thể hoàn tác.',
    cancelConfirm: 'Hủy việc nền', cancelClose: 'Đóng',
    cancelledDone: 'Đã hủy việc nền đang chờ.', cancelledStatus: 'Đã hủy',
    notCancellable: 'Việc này không còn ở trạng thái đang chờ nên không thể hủy.'
  },
  en: {
    action: 'Action', retry: 'Retry job', file: 'Select the source file in the same format',
    queued: 'The retry has been queued.', unsupported: 'The server does not support this yet.',
    conflict: 'This job has already been retried or is no longer failed.',
    mismatch: 'Select a file in the same format as the failed job.', gone: 'The job was not found.',
    cancel: 'Cancel job', cancelTitle: 'Cancel queued job?',
    cancelHint: 'This job will stop waiting and remain in history as Cancelled. This cannot be undone.',
    cancelConfirm: 'Cancel job', cancelClose: 'Close',
    cancelledDone: 'Queued job cancelled.', cancelledStatus: 'Cancelled',
    notCancellable: 'This job is no longer queued and cannot be cancelled.'
  }
};

export function JobsPage({ client }: { client: AdminClient }) {
  const { lang, t } = useI18n();
  const copy = retryCopy[lang];
  const cancelTitleId = useId();
  const [kind, setKind] = useState<Kind | ''>('');
  const [status, setStatus] = useState<Status | ''>('');
  const [items, setItems] = useState<AdminContentJobItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<{ text: string; after: string | null } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<AdminContentJobItem | null>(null);
  const [retryNotice, setRetryNotice] = useState<{ success: boolean; text: string } | null>(null);
  const [retryUnsupported, setRetryUnsupported] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const selectedJob = useRef<AdminContentJobItem | null>(null);
  const submitting = useRef(false);
  const seq = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;
  const copyRef = useRef(copy);
  copyRef.current = copy;

  const load = useCallback(
    async (after: string | null) => {
      const mine = ++seq.current;
      setLoading(true);
      setFailed(null);
      try {
        const r = await client.contentJobs({
          kind: kind || undefined,
          status: status || undefined,
          cursor: after ?? undefined
        });
        if (mine !== seq.current) return;
        setItems((prev) => {
          if (!after) return r.items;
          const seen = new Set(prev.map((i) => i.id));
          return [...prev, ...r.items.filter((i) => !seen.has(i.id))];
        });
        setCursor(r.nextCursor);
      } catch (e) {
        if (mine === seq.current) {
          const text = e instanceof AdminRequestError && e.status === 404 ? copyRef.current.unsupported : errorText(tRef.current, e);
          setFailed({ text, after });
        }
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [client, kind, status]
  );

  useEffect(() => {
    setItems([]);
    setCursor(null);
    void load(null);
  }, [load]);

  async function retryJob(file: File) {
    const job = selectedJob.current;
    if (!job || submitting.current) return;
    submitting.current = true;
    setRetrying(true);
    setRetryNotice(null);
    try {
      await client.retryContentJob(job.id, file);
      setItems((old) => old.map((item) => item.id === job.id ? { ...item, retried: true } : item));
      setRetryNotice({ success: true, text: copy.queued });
    } catch (e) {
      let message = errorText(tRef.current, e);
      if (e instanceof AdminRequestError) {
        if (e.code === 'job_not_found') message = copy.gone;
        else if (e.status === 404) {
          message = copy.unsupported;
          setRetryUnsupported(true);
        } else if (e.code === 'job_not_retryable') message = copy.conflict;
        else if (e.code === 'retry_format_mismatch') message = copy.mismatch;
      }
      setRetryNotice({ success: false, text: message });
    } finally {
      submitting.current = false;
      setRetrying(false);
    }
  }

  async function confirmCancelJob() {
    const job = cancelTarget;
    if (!job || !client.cancelContentJob || cancelling) return;
    setCancelling(true);
    setRetryNotice(null);
    try {
      const res = await client.cancelContentJob(job.id);
      setItems((old) => old.map((item) => item.id === job.id
        ? { ...item, status: res.status, error: res.error, updatedAt: res.updatedAt }
        : item));
      setCancelTarget(null);
      setRetryNotice({ success: true, text: copy.cancelledDone });
    } catch (e) {
      let message = errorText(tRef.current, e);
      if (e instanceof AdminRequestError) {
        if (e.code === 'job_not_found') message = copy.gone;
        else if (e.code === 'job_not_cancellable') message = copy.notCancellable;
        else if (e.status === 404) message = copy.unsupported;
      }
      setCancelTarget(null);
      setRetryNotice({ success: false, text: message });
    } finally {
      setCancelling(false);
    }
  }

  const hasRetry = Boolean(client.retryContentJob);
  const hasCancel = Boolean(client.cancelContentJob);
  const hasActionCol = hasRetry || hasCancel;
  return (
    <section aria-labelledby="jobs-h" className="ops-panel">
      <h2 id="jobs-h" className="sr-only">{t('jobsTitle')}</h2>
      <header className="ops-panel-actions">
        <Button variant="secondary" disabled={loading} onClick={() => void load(null)}>{t('metricsRefresh')}</Button>
      </header>
      <div className="filters">
        <label>
          {t('filterKind')}
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind | '')}>
            <option value="">{t('all')}</option>
            {ContentJobKindSchema.options.map((k) => <option key={k} value={k}>{t(`jobKind_${k}`)}</option>)}
          </select>
        </label>
        <label>
          {t('filterStatus')}
          <select value={status} onChange={(e) => setStatus(e.target.value as Status | '')}>
            <option value="">{t('all')}</option>
            {ContentJobStatusSchema.options.map((s) => <option key={s} value={s}>{t(`jobStatus_${s}`)}</option>)}
          </select>
        </label>
      </div>
      {failed ? (
        <div role="alert" className="error">
          {failed.text} <button type="button" className="linklike" onClick={() => void load(failed.after)}>{t('retry')}</button>
        </div>
      ) : null}
      {retryNotice && <p role={retryNotice.success ? 'status' : 'alert'} className={retryNotice.success ? 'muted' : 'error'}>{retryNotice.text}</p>}
      {hasRetry && (
        <input hidden ref={fileInput} type="file" aria-label={copy.file} onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void retryJob(file);
        }} />
      )}
      {items.length > 0 ? (
        <div className="scroll-x">
          <table>
            <thead>
              <tr>
                <th scope="col">{t('jobsColKind')}</th>
                <th scope="col">{t('jobsColStatus')}</th>
                <th scope="col">{t('jobsColError')}</th>
                <th scope="col">{t('jobsColTime')}</th>
                <th scope="col">{t('jobsColActor')}</th>
                {hasActionCol && <th scope="col">{copy.action}</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((job) => {
                const isCancelled = job.status === 'failed' && job.error === CONTENT_JOB_CANCELLED_ERROR;
                return (
                <tr key={job.id}>
                  <td>
                    <span>{t(`jobKind_${job.kind}`)}</span>
                    {job.format ? <> <span className="badge">{job.format.toUpperCase()}</span></> : null}
                  </td>
                  <td>
                    <span className={statusChip(job.status)}>{isCancelled ? copy.cancelledStatus : t(`jobStatus_${job.status}`)}</span>
                  </td>
                  <td className="excerpt">{isCancelled ? '—' : (job.error ?? '—')}</td>
                  <td className="small">
                    <div><time dateTime={job.createdAt}>{new Date(job.createdAt).toLocaleString()}</time></div>
                    {job.updatedAt !== job.createdAt ? (
                      <div className="muted">
                        {t('jobsUpdatedAt')}: <time dateTime={job.updatedAt}>{new Date(job.updatedAt).toLocaleString()}</time>
                      </div>
                    ) : null}
                  </td>
                  <td className="small muted">{job.createdByShort ?? '—'}</td>
                  {hasActionCol && (
                    <td>
                      {hasRetry && job.status === 'failed' && job.kind === 'import' && job.format && !job.retried && !isCancelled && (
                        <button type="button" className="linklike" title={copy.file} disabled={retrying || retryUnsupported} onClick={() => {
                          selectedJob.current = job;
                          if (fileInput.current) {
                            fileInput.current.accept = `.${job.format}`;
                            fileInput.current.click();
                          }
                        }}>{copy.retry}</button>
                      )}
                      {hasCancel && job.status === 'queued' && (
                        <button type="button" className="linklike" disabled={cancelling} onClick={() => setCancelTarget(job)}>
                          {copy.cancel}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : !loading && !failed ? (
        <p className="muted">{t('jobsEmpty')}</p>
      ) : null}
      {loading ? <p role="status" className="muted">{t('loading')}</p> : null}
      {cursor && !loading && !failed ? <Button variant="secondary" onClick={() => void load(cursor)}>{t('loadMore')}</Button> : null}
      <CaseDialog open={cancelTarget !== null} labelledBy={cancelTitleId} closeLabel={copy.cancelClose} closeDisabled={cancelling} onClose={() => setCancelTarget(null)} className="release-confirm">
        {cancelTarget && (
          <>
            <h3 id={cancelTitleId}>{copy.cancelTitle}</h3>
            <p>
              <strong>{t(`jobKind_${cancelTarget.kind}`)}</strong>
              {cancelTarget.format ? <> <span className="badge">{cancelTarget.format.toUpperCase()}</span></> : null}
            </p>
            <p className="muted">{copy.cancelHint}</p>
            <div className="row gap content-actions">
              <Button type="button" variant="secondary" disabled={cancelling} onClick={() => setCancelTarget(null)}>{copy.cancelClose}</Button>
              <Button type="button" variant="danger" busy={cancelling} onClick={() => void confirmCancelJob()}>{copy.cancelConfirm}</Button>
            </div>
          </>
        )}
      </CaseDialog>
    </section>
  );
}
