import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminClient } from '@vietlearning/api-client/admin';
import { AuditEntrySchema, type AdminAuditQuery, type AuditEntry } from '@vietlearning/contracts/api';
import { useI18n } from '../i18n.js';
import { actionLabel, metaSummary, targetLabel } from '../friendly.js';
import { OpsGlyph } from '../ops.js';
import { errorText } from '../session.js';
import { auditText } from './auditMessages.js';
import './audit.css';

const ACTION_OPTIONS = AuditEntrySchema.shape.action.options;
const ACTOR_DEBOUNCE_MS = 350;
const ACTOR_MAX_LENGTH = 64;
type ActionFilter = AuditEntry['action'] | '';

function hasActorField(entry: AuditEntry): boolean {
  return Object.prototype.hasOwnProperty.call(entry, 'actorUsername') && entry.actorUsername !== undefined;
}

function formatTarget(typeText: string | null, targetName: string | null | undefined): string | null {
  const cleanName = targetName?.trim() || null;
  if (typeText && cleanName) return `${typeText}: ${cleanName}`;
  return typeText ?? cleanName;
}

/** Nhật ký quản trị (chỉ owner): mới nhất lên đầu, lọc theo loại thao tác, người làm (khi Gateway hỗ trợ) và khoảng ngày UTC, "Tải thêm" theo con trỏ. `meta` chỉ hiện dạng văn bản thuần. */
export function AuditPage({ client }: { client: AdminClient }) {
  const { lang, t } = useI18n();
  const [action, setAction] = useState<ActionFilter>('');
  const [actorInput, setActorInput] = useState('');
  const [actorQuery, setActorQuery] = useState('');
  const [actorSupported, setActorSupported] = useState<boolean | null>(null);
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
  const showActorFilter = actorSupported === true;
  const activeActor = showActorFilter && actorQuery ? actorQuery : undefined;
  const hasFilters = Boolean(action || from || to || (showActorFilter && (actorInput.trim() || actorQuery)));

  useEffect(() => {
    if (!showActorFilter) return;
    const next = actorInput.trim();
    if (next === actorQuery) return;
    const timer = setTimeout(() => setActorQuery(next), ACTOR_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [actorInput, actorQuery, showActorFilter]);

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
        const query: AdminAuditQuery = {
          action: action || undefined,
          from: from || undefined,
          to: to || undefined,
          cursor: after ?? undefined
        };
        if (activeActor) query.actor = activeActor;
        const r = await client.audit(query);
        if (mine !== seq.current) return;
        if (r.items.length > 0) {
          const supported = r.items.some(hasActorField);
          setActorSupported((prev) => (supported ? true : prev === true ? true : false));
        }
        setItems((prev) => (after ? [...prev, ...r.items] : r.items));
        setCursor(r.nextCursor);
      } catch (e) {
        if (mine === seq.current) setFailed({ text: errorText(tRef.current, e), after });
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [client, action, activeActor, from, to, badRange]
  );

  useEffect(() => {
    setItems([]);
    setCursor(null);
    void load(null);
  }, [load]);

  const clearFilters = () => {
    setAction('');
    setActorInput('');
    setActorQuery('');
    setFrom('');
    setTo('');
  };

  const onActorKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      setActorQuery(actorInput.trim());
    }
  };

  return (
    <section aria-labelledby="audit-h" className="ops-panel">
      <header className="ops-panel-title audit-head">
        <div>
          <p className="eyebrow">{t('panelAuditEyebrow')}</p>
          <h2 id="audit-h">{t('auditTitle')}</h2>
        </div>
        {hasFilters ? <Button variant="secondary" onClick={clearFilters}>{t('auditClearFilters')}</Button> : null}
      </header>
      <div className={showActorFilter ? 'filters audit-filters has-actor' : 'filters audit-filters'}>
        <label>
          {t('auditFilterAction')}
          <select value={action} onChange={(e) => setAction(e.target.value as ActionFilter)}>
            <option value="">{t('all')}</option>
            {ACTION_OPTIONS.map((a) => <option key={a} value={a}>{actionLabel(t, a)}</option>)}
          </select>
        </label>
        {showActorFilter ? (
          <label>
            {auditText(lang, 'filterActor')}
            <input
              type="search"
              value={actorInput}
              maxLength={ACTOR_MAX_LENGTH}
              autoComplete="off"
              placeholder={auditText(lang, 'filterActorPlaceholder')}
              onChange={(e) => setActorInput(e.target.value)}
              onKeyDown={onActorKeyDown}
            />
          </label>
        ) : null}
        <label>
          {t('auditFilterFrom')}
          <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          {t('auditFilterTo')}
          <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      <p className="muted small audit-date-hint">{t('auditDateHint')}</p>
      {badRange ? <p role="alert" className="error">{t('auditDateRangeError')}</p> : null}
      {failed ? (
        <div role="alert" className="error">
          {failed.text} <button type="button" className="linklike" onClick={() => void load(failed.after)}>{t('retry')}</button>
        </div>
      ) : null}
      {items.length > 0 ? (
        <ol className="ops-events">
          {items.map((e) => {
            const actorName = e.actorUsername?.trim() || null;
            const actorText = e.actorKind === 'cli' ? t('cli') : actorName ?? t('auditAdmin');
            const targetText = formatTarget(targetLabel(t, e.targetType), e.targetName);
            const metaText = metaSummary(t, e.meta);
            return (
              <li key={e.id} className="ops-event">
                <span className="ops-event-mark" aria-hidden="true"><OpsGlyph name="stamp" /></span>
                <div className="ops-event-body">
                  <h3>{actionLabel(t, e.action)}</h3>
                  <p>
                    <time dateTime={e.at}>{new Date(e.at).toLocaleString()}</time> · {t('auditBy')}{' '}
                    <span className={e.actorKind !== 'cli' && actorName ? 'audit-actor' : undefined}>{actorText}</span>
                  </p>
                  {targetText ? <p className="ops-event-target">{targetText}</p> : null}
                  {metaText ? <p className="ops-event-meta">{metaText}</p> : null}
                </div>
              </li>
            );
          })}
        </ol>
      ) : !loading && !failed && !badRange ? (
        <div className="audit-empty" role="status">
          <p className="audit-empty-title">
            {auditText(lang, hasFilters ? 'emptyFilteredTitle' : 'emptyNoFilterTitle')}
          </p>
          <p className="muted small">
            {auditText(lang, hasFilters ? 'emptyFilteredHint' : 'emptyNoFilterHint')}
          </p>
        </div>
      ) : null}
      {loading ? <p role="status" className="muted">{t('loading')}</p> : null}
      {cursor && !loading && !failed && !badRange ? <Button variant="secondary" onClick={() => void load(cursor)}>{t('loadMore')}</Button> : null}
    </section>
  );
}
