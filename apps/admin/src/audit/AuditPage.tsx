import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminClient } from '@vietlearning/api-client/admin';
import { AuditEntrySchema, type AuditEntry } from '@vietlearning/contracts/api';
import { useI18n } from '../i18n.js';
import { actionLabel, metaSummary, targetLabel } from '../friendly.js';
import { OpsGlyph } from '../ops.js';
import { errorText } from '../session.js';

const ACTION_OPTIONS = AuditEntrySchema.shape.action.options;
type ActionFilter = AuditEntry['action'] | '';

/** Nhật ký quản trị (chỉ owner): mới nhất lên đầu, lọc theo loại thao tác và khoảng ngày UTC, "Tải thêm" theo con trỏ. `meta` chỉ hiện dạng văn bản thuần. */
export function AuditPage({ client }: { client: AdminClient }) {
  const { t } = useI18n();
  const [action, setAction] = useState<ActionFilter>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [items, setItems] = useState<AuditEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<{ text: string; after: string | null } | null>(null);
  const seq = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;
  const badRange = Boolean(from && to && from > to);
  const hasFilters = Boolean(action || from || to);

  const load = useCallback(
    async (after: string | null) => {
      if (badRange) {
        seq.current++;
        setLoading(false);
        setFailed(null);
        return;
      }
      const mine = ++seq.current;
      setLoading(true);
      setFailed(null);
      try {
        const r = await client.audit({
          action: action || undefined,
          from: from || undefined,
          to: to || undefined,
          cursor: after ?? undefined
        });
        if (mine !== seq.current) return;
        setItems((prev) => (after ? [...prev, ...r.items] : r.items));
        setCursor(r.nextCursor);
      } catch (e) {
        if (mine === seq.current) setFailed({ text: errorText(tRef.current, e), after });
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [client, action, from, to, badRange]
  );

  useEffect(() => {
    setItems([]);
    setCursor(null);
    void load(null);
  }, [load]);

  const clearFilters = () => {
    setAction('');
    setFrom('');
    setTo('');
  };

  return (
    <section aria-labelledby="audit-h" className="ops-panel">
      <header className="ops-panel-title">
        <div>
          <p className="eyebrow">{t('panelAuditEyebrow')}</p>
          <h2 id="audit-h">{t('auditTitle')}</h2>
        </div>
        {hasFilters ? <Button variant="secondary" onClick={clearFilters}>{t('auditClearFilters')}</Button> : null}
      </header>
      <div className="filters">
        <label>
          {t('auditFilterAction')}
          <select value={action} onChange={(e) => setAction(e.target.value as ActionFilter)}>
            <option value="">{t('all')}</option>
            {ACTION_OPTIONS.map((a) => <option key={a} value={a}>{actionLabel(t, a)}</option>)}
          </select>
        </label>
        <label>
          {t('auditFilterFrom')}
          <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          {t('auditFilterTo')}
          <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      <p className="muted small">{t('auditDateHint')}</p>
      {badRange ? <p role="alert" className="error">{t('auditDateRangeError')}</p> : null}
      {failed ? (
        <div role="alert" className="error">
          {failed.text} <button type="button" className="linklike" onClick={() => void load(failed.after)}>{t('retry')}</button>
        </div>
      ) : null}
      {items.length > 0 ? (
        <ol className="ops-events">
          {items.map((e) => (
            <li key={e.id} className="ops-event">
              <span className="ops-event-mark" aria-hidden="true"><OpsGlyph name="stamp" /></span>
              <div className="ops-event-body">
                <h3>{actionLabel(t, e.action)}</h3>
                <p>
                  <time dateTime={e.at}>{new Date(e.at).toLocaleString()}</time> · {t('auditBy')} {e.actorKind === 'cli' ? t('cli') : t('auditAdmin')}
                </p>
                {targetLabel(t, e.targetType) ? <p className="ops-event-target">{targetLabel(t, e.targetType)}</p> : null}
                {metaSummary(t, e.meta) ? <p className="ops-event-meta">{metaSummary(t, e.meta)}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      ) : !loading && !failed && !badRange ? (
        <p className="muted">{t('auditEmpty')}</p>
      ) : null}
      {loading ? <p role="status" className="muted">{t('loading')}</p> : null}
      {cursor && !loading && !failed && !badRange ? <Button variant="secondary" onClick={() => void load(cursor)}>{t('loadMore')}</Button> : null}
    </section>
  );
}
