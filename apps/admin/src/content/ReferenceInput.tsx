import { useEffect, useId, useState } from 'react';
import { Button } from '@vietlearning/ui';
import type { ContentKind } from '@vietlearning/contracts/course';
import { useI18n } from '../i18n';
import { contentError, type ContentApi, type ItemSummary } from './api';

export function ReferenceInput({ api, kinds, label, value, onChange, onPending, error, required, hint }: {
  api: ContentApi;
  kinds: ContentKind | readonly ContentKind[];
  label: string;
  value?: string | null;
  onChange(value: string | undefined): void;
  onPending?(pending: boolean): void;
  error?: string;
  required?: boolean;
  hint?: string;
}) {
  const { t } = useI18n();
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
      const filters = kindKey.split(',') as ContentKind[];
      void Promise.all(filters.map((kind) => api.list({ kind, q: query.trim(), limit: 8 }))).then(
        (pages) => { if (active) setResult({ query, items: pages.flatMap((page) => page.items) }); },
        (error: unknown) => { if (active) setResult({ query, error }); },
      );
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [api, kindKey, open, query]);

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
          'error' in result ? <p role="alert" className="error">{contentError(t, result.error)}</p> :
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
