import { useEffect, useId, useState } from 'react';
import { Button } from '@vietlearning/ui';
import { FluentMediaRequestSchema, UploadMediaFieldsSchema } from '@vietlearning/contracts/api';
import { useI18n } from '../i18n';
import { OpsGlyph } from '../ops';
import { GATEWAY_URL } from '../session';
import { contentError, type ContentApi, type ItemDetail } from './api';
import { ContentEmpty } from './ContentArtwork';
import { useContentRequest } from './useContentRequest';

export function MediaPicker({ api, onSaved }: { api: ContentApi; onSaved(item: ItemDetail): void }) {
  const { t } = useI18n();
  const fileHint = useId();
  const [mode, setMode] = useState<'library' | 'upload'>('library');
  const [query, setQuery] = useState('');
  const [fluentName, setFluentName] = useState('');
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<string>();
  const [altVi, setAltVi] = useState('');
  const [altEn, setAltEn] = useState('');
  const [license, setLicense] = useState('');
  const [credit, setCredit] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ cause: unknown }>();
  const library = mode === 'library';
  const search = useContentRequest(() => library ? api.searchFluent(query.trim()) : undefined, [api, library, query], 200);
  const fluent = FluentMediaRequestSchema.safeParse({ fluentName, altVi, altEn });
  const upload = UploadMediaFieldsSchema.safeParse({ altVi, altEn, license, credit });
  const tooLarge = Boolean(file && file.size > 5 * 1024 * 1024);
  const ready = library ? fluent.success : upload.success && Boolean(file) && !tooLarge;

  useEffect(() => {
    if (!file || !URL.createObjectURL) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function save() {
    if (busy || !ready) return;
    setBusy(true);
    setError(undefined);
    try {
      if (library && fluent.success) onSaved(await api.createFluent(fluent.data));
      if (!library && file && upload.success) onSaved(await api.uploadImage(file, upload.data));
    } catch (cause) {
      setError({ cause });
    } finally {
      setBusy(false);
    }
  }

  return <div className="content-editor">
    <header className="content-editor-head">
      <span className="ops-event-mark" aria-hidden="true"><OpsGlyph name="book" /></span>
      <div className="content-editor-title"><h2>{t('mediaAdd')}</h2></div>
    </header>
    <div className="row gap media-modes" role="group" aria-label={t('fieldImageSource')}>
      {(['library', 'upload'] as const).map((value) => <Button key={value} type="button"
        variant={value === mode ? 'primary' : 'secondary'} aria-pressed={value === mode} disabled={busy}
        onClick={() => { setMode(value); setError(undefined); }}>
        {t(value === 'library' ? 'mediaLibrary' : 'mediaUpload')}
      </Button>)}
    </div>
    <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <fieldset className="content-fieldset" disabled={busy}>
        {library ? <div className="content-filter-box media-source">
          <label>{t('mediaSearch')}
            <input type="search" maxLength={100} value={query} placeholder={t('mediaSearchHint')}
              onChange={(event) => setQuery(event.target.value)} />
          </label>
          {fluentName && <p className="small">{t('mediaSelected', { name: fluentName })}</p>}
          {search.error !== undefined ? <div className="error" role="alert">
            <p>{contentError(t, search.error)}</p>
            <Button type="button" variant="secondary" onClick={search.retry}>{t('retry')}</Button>
          </div> : !search.data ? <p role="status">{t('loading')}</p> :
            search.data.items.length ? <ul className="media-grid">
              {search.data.items.map(({ fluentName: name }) => <li key={name}>
                <button type="button" className="item media-choice" aria-pressed={fluentName === name}
                  onClick={() => setFluentName(name)}>
                  <img src={`${GATEWAY_URL.replace(/\/+$/, '')}/media/fluent/${encodeURIComponent(name)}`}
                    alt="" width={40} height={40} loading="lazy" />
                  <span>{name}</span>
                </button>
              </li>)}
            </ul> : <ContentEmpty scene="library" title={t('mediaEmpty')} hint={t('mediaEmptyHint')} />}
          <p className="small muted">Microsoft Fluent Emoji · MIT</p>
        </div> : <div className="content-filter-box media-source">
          <label>{t('mediaFile')}
            <input type="file" accept="image/png,image/jpeg,image/webp" aria-describedby={fileHint}
              onChange={(event) => { setPreview(undefined); setFile(event.target.files?.[0]); setError(undefined); }} />
          </label>
          <p className="small muted" id={fileHint}>{t('mediaFileHint')}</p>
          {tooLarge && <p className="content-field-error" role="alert">{t('mediaTooLarge')}</p>}
          {file && preview && !tooLarge && <img className="content-media" src={preview} alt={t('mediaPreview')} />}
        </div>}
        <div className="content-fields">
          <label>{t('fieldAltVi')}<input value={altVi} maxLength={250} required onChange={(event) => setAltVi(event.target.value)} /></label>
          <label>{t('fieldAltEn')}<input value={altEn} maxLength={250} required onChange={(event) => setAltEn(event.target.value)} /></label>
          {!library && <>
            <label>{t('fieldLicense')}<input value={license} maxLength={250} required onChange={(event) => setLicense(event.target.value)} /></label>
            <label>{t('mediaCredit')}<input value={credit} maxLength={250} required onChange={(event) => setCredit(event.target.value)} /></label>
          </>}
        </div>
      </fieldset>
      {error && <p className="error" role="alert">{contentError(t, error.cause)}</p>}
      <div className="row gap content-actions">
        <Button type="submit" disabled={busy || !ready}>{t(busy ? 'loading' : 'contentCreate')}</Button>
      </div>
    </form>
  </div>;
}
