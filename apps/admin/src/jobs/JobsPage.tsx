import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminClient } from '@vietlearning/api-client/admin';
import {
  ContentJobKindSchema,
  ContentJobStatusSchema,
  type AdminContentJobItem
} from '@vietlearning/contracts/api';
import { useI18n } from '../i18n.js';
import { errorText } from '../session.js';

type Kind = AdminContentJobItem['kind'];
type Status = AdminContentJobItem['status'];

const statusChip = (s: Status) =>
  s === 'ready' || s === 'accepted' ? 'chip st-done' : s === 'failed' ? 'chip st-warn' : 'chip st-in_progress';

/** Danh sách việc nền content_jobs (chỉ đọc, chỉ chủ app): loại, trạng thái, lỗi rút gọn, thời gian. */
export function JobsPage({ client }: { client: AdminClient }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<Kind | ''>('');
  const [status, setStatus] = useState<Status | ''>('');
  const [items, setItems] = useState<AdminContentJobItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<{ text: string; after: string | null } | null>(null);
  const seq = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;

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
        if (mine === seq.current) setFailed({ text: errorText(tRef.current, e), after });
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

  return (
    <section aria-labelledby="jobs-h" className="ops-panel">
      <header className="ops-panel-title">
        <div>
          <p className="eyebrow">{t('panelJobsEyebrow')}</p>
          <h2 id="jobs-h">{t('jobsTitle')}</h2>
        </div>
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
              </tr>
            </thead>
            <tbody>
              {items.map((job) => (
                <tr key={job.id}>
                  <td>
                    <span>{t(`jobKind_${job.kind}`)}</span>
                    {job.format ? <> <span className="badge">{job.format.toUpperCase()}</span></> : null}
                  </td>
                  <td>
                    <span className={statusChip(job.status)}>{t(`jobStatus_${job.status}`)}</span>
                  </td>
                  <td className="excerpt">{job.error ?? '—'}</td>
                  <td className="small">
                    <div><time dateTime={job.createdAt}>{new Date(job.createdAt).toLocaleString()}</time></div>
                    {job.updatedAt !== job.createdAt ? (
                      <div className="muted">
                        {t('jobsUpdatedAt')}: <time dateTime={job.updatedAt}>{new Date(job.updatedAt).toLocaleString()}</time>
                      </div>
                    ) : null}
                  </td>
                  <td className="small muted">{job.createdByShort ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !loading && !failed ? (
        <p className="muted">{t('jobsEmpty')}</p>
      ) : null}
      {loading ? <p role="status" className="muted">{t('loading')}</p> : null}
      {cursor && !loading && !failed ? <Button variant="secondary" onClick={() => void load(cursor)}>{t('loadMore')}</Button> : null}
    </section>
  );
}
