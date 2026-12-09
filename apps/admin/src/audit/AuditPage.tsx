import { useCallback, useEffect, useState } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminClient } from '@vietlearning/api-client/admin';
import type { AuditEntry } from '@vietlearning/contracts/api';
import { useI18n } from '../i18n.js';
import { actionLabel, metaSummary, targetLabel } from '../friendly.js';
import { OpsGlyph } from '../ops.js';
import { errorText } from '../session.js';

/** Nhật ký quản trị (chỉ owner): mới nhất lên đầu, "Tải thêm" theo con trỏ. `meta` chỉ hiện dạng văn bản thuần. */
export function AuditPage({ client }: { client: AdminClient }) {
  const { t } = useI18n();
  const [items, setItems] = useState<AuditEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (after: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const r = await client.audit({ cursor: after ?? undefined });
        setItems((prev) => (after ? [...prev, ...r.items] : r.items));
        setCursor(r.nextCursor);
      } catch (e) {
        setError(errorText(t, e));
      } finally {
        setLoading(false);
      }
    },
    [client, t]
  );
  useEffect(() => {
    void load(null);
  }, [load]);

  return (
    <section aria-labelledby="audit-h" className="ops-panel">
      <header className="ops-panel-title">
        <div>
          <p className="eyebrow">{t('panelAuditEyebrow')}</p>
          <h2 id="audit-h">{t('auditTitle')}</h2>
        </div>
      </header>
      {error ? (
        <div role="alert" className="error">
          {error} <button type="button" className="linklike" onClick={() => void load(null)}>{t('retry')}</button>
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
      ) : !loading && !error ? (
        <p className="muted">{t('auditEmpty')}</p>
      ) : null}
      {loading ? <p role="status" className="muted">{t('loading')}</p> : null}
      {cursor && !loading ? <Button variant="secondary" onClick={() => void load(cursor)}>{t('loadMore')}</Button> : null}
    </section>
  );
}
