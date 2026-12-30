import { useEffect, useId, useState } from 'react';
import { Button } from '@vietlearning/ui';
import type { AuthoringContentKind } from '@vietlearning/contracts/course';
import { useI18n } from '../i18n';
import { contentError, type ContentApi, type ItemSummary } from './api';
import { unitLessonError } from './unitLessonCopy';

const APPROVED_PAGE_SIZE = 8;
const APPROVED_MAX_PAGES = 3;
const APPROVED_MAX_DETAILS = 12;

export function ReferenceInput({ api, kinds, label, value, onChange, onPending, error, required, hint, approvedOnly, dialectRegion }: {
  api: ContentApi;
  kinds: AuthoringContentKind | readonly AuthoringContentKind[];
  label: string;
  value?: string | null;
  onChange(value: string | undefined): void;
  onPending?(pending: boolean): void;
  error?: string;
  required?: boolean;
  hint?: string;
  approvedOnly?: boolean;
  dialectRegion?: 'central' | 'south';
}) {
  const { t, lang } = useI18n();
  const id = useId();
  const [selected, setSelected] = useState<ItemSummary>();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ query: string; items: ItemSummary[] } | { query: string; error: unknown }>();
  const kindKey = typeof kinds === 'string' ? kinds : kinds.join(',');

  useEffect(() => {
    if (!open) return;
    let active = true;
    const timer = setTimeout(() => {
      const filters = kindKey.split(',') as AuthoringContentKind[];
      void Promise.all(filters.map(async (kind) => {
        const items: ItemSummary[] = [];
        let offset = 0;
        let pages = 0;
        let detailsFetched = 0;
        while (active && items.length < APPROVED_PAGE_SIZE && pages < APPROVED_MAX_PAGES && detailsFetched < APPROVED_MAX_DETAILS) {
          const page = await api.list({ kind, q: query.trim(), limit: APPROVED_PAGE_SIZE, offset });
          pages++;
          if (!active || !approvedOnly) return page.items;
          const remainingDetails = APPROVED_MAX_DETAILS - detailsFetched;
          const candidates = page.items
            .filter((item: ItemSummary) => item.hasApproved && !item.deprecated)
            .slice(0, remainingDetails);
          detailsFetched += candidates.length;
          const approved = await Promise.all(candidates.map(async (item) => {
            const { approved } = await api.detail(item.id);
            if (!approved || approved.deprecated || approved.kind !== kind ||
                !approved.doc || typeof approved.doc !== 'object') return [];
            const doc = approved.doc as Record<string, unknown>;
            if (dialectRegion) {
              const regional = doc[dialectRegion];
              if (typeof doc.north !== 'string' || typeof regional !== 'string' || !regional || regional === doc.north) return [];
              return [{ ...item, label: `${doc.north} → ${regional}` }];
            }
            if (kind === 'honorific_pair') {
              if (typeof doc.speaker !== 'string' || typeof doc.listener !== 'string') return [];
              return [{ ...item, label: `${doc.speaker} – ${doc.listener}` }];
            }
            const title = doc[lang === 'en' ? 'titleEn' : 'title'];
            return [{ ...item, label: typeof title === 'string' ? title : item.label }];
          }));
          items.push(...approved.flat());
          offset += page.items.length;
          if (!page.items.length || offset >= page.total) break;
        }
        return items.slice(0, APPROVED_PAGE_SIZE);
      })).then(
        (pages) => { if (active) setResult({ query, items: pages.flat() }); },
        (error: unknown) => { if (active) setResult({ query, error }); },
      );
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [api, approvedOnly, dialectRegion, kindKey, lang, open, query]);

  function close() {
    setOpen(false);
    setQuery('');
    setResult(undefined);
    onPending?.(false);
  }

  const describedBy = [hint ? id + '-hint' : undefined, error ? id + '-error' : undefined].filter(Boolean).join(' ') || undefined;

  return (
    <div className="content-reference">
      <label htmlFor={id}>{t('contentFindRef', { label })}</label>
      {hint && <p id={id + '-hint'} className="small muted content-field-hint">{hint}</p>}
      <input id={id} type="search" maxLength={100} autoComplete="off" value={query}
        aria-invalid={Boolean(error)} aria-describedby={describedBy}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => { if (event.key === 'Escape' && open) { event.stopPropagation(); close(); } }}
        onChange={(event) => {
          const next = event.target.value;
          setQuery(next);
          setResult(undefined);
          setOpen(true);
          onPending?.(Boolean(next.trim()));
        }} />
      {value && <div className="row gap content-selection">
        <span className="badge">{selected?.id === value ? selected.label : value}</span>
        {!required && <button type="button" className="linklike" onClick={() => { close(); onChange(undefined); }}>{t('contentClearRef')}</button>}
      </div>}
      {open && <div className="content-results">
        {result?.query !== query ? <p role="status">{t('loading')}</p> :
          'error' in result ? <p role="alert" className="error">{approvedOnly ? unitLessonError(t, lang, result.error) : contentError(t, result.error)}</p> :
          result.items.length === 0 ? <p>{t('contentEmpty')}</p> :
          <ul className="items">{result.items.map((item) => <li key={item.id}>
            <button type="button" className="item" onClick={() => { setSelected(item); onChange(item.id); close(); }}>
              <span className="excerpt">{item.label}</span><span className="small muted">{item.id}</span>
            </button>
          </li>)}</ul>}
        <Button type="button" variant="secondary" onClick={close}>{t('contentCloseSearch')}</Button>
      </div>}
      {error && <p id={id + '-error'} className="content-field-error">{error}</p>}
    </div>
  );
}
