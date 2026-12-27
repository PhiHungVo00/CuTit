import { useEffect, useRef, useState } from 'react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import type { ContentImportJob, ContentImportResult, ContentImportTableFormat, ContentImportTemplate } from '@vietlearning/contracts/api/content-import';
import { CONTENT_KINDS, SentenceBankSchema, type ContentKind } from '@vietlearning/contracts/course';
import { Button } from '@vietlearning/ui';
import { useI18n } from '../../i18n';
import { OpsGlyph, type OpsIcon } from '../../ops';
import { contentError } from '../api';
import { ContentEmpty } from '../ContentArtwork';
import { kindLabels } from '../labels';
import { importCopy } from './copy';
import { downloadFile, downloadJson } from './download';
import { ExportPanel } from './ExportPanel';

export type ImportApi = Pick<AdminClient, 'contentImport' | 'contentImportJob' | 'contentImportAccept' | 'contentImportTemplate' | 'contentExport'>;
const PASTED_NAME = 'van-ban-dan.txt';
const example = [{ kind: 'word', doc: { vi: 'quả cà', en: 'eggplant' } }];

const kindIcons: Record<ContentKind, OpsIcon> = {
  course: 'book', unit: 'book', word: 'book', sentence: 'chat', letter: 'book', rime: 'book',
  syllable: 'book', media: 'stamp', situation: 'chat', story: 'book', dialogue: 'chat',
};

function itemName(id: string, doc: Record<string, unknown>) {
  const sentence = sentenceTextSchema.safeParse(doc);
  if (sentence.success) {
    const { tokens, accepted } = sentence.data;
    const ordered = accepted[0]?.map((index) => tokens[index]?.text).filter(Boolean);
    const text = (ordered?.length ? ordered : tokens.map((token) => token.text)).join(' ').trim();
    if (text) return text;
  }
  for (const key of ['vi', 'title', 'text', 'glyph', 'altVi', 'scene', 'translation']) {
    const value = doc[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return id;
}

const sentenceTextSchema = SentenceBankSchema.pick({ tokens: true, accepted: true });
type SavedItem = { row: number; kind: ContentKind; name: string; approved: boolean };

export function ImportPage({ api, openContent }: { api: ImportApi; openContent(): void }) {
  const { lang, t } = useI18n();
  const copy = importCopy(lang);
  const [file, setFile] = useState<File>();
  const [pasted, setPasted] = useState('');
  const [jobId, setJobId] = useState<string>();
  const [job, setJob] = useState<ContentImportJob>();
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState<'upload' | 'accept'>();
  const [error, setError] = useState<unknown>();
  const [pollError, setPollError] = useState<unknown>();
  const [retry, setRetry] = useState(0);
  const [savedItems, setSavedItems] = useState<SavedItem[]>();
  const [template, setTemplate] = useState<ContentImportTemplate>('word');
  const [templateBusy, setTemplateBusy] = useState<ContentImportTableFormat>();
  const [templateError, setTemplateError] = useState('');
  const savedTitle = useRef<HTMLHeadingElement>(null);
  const accepted = job?.status === 'accepted';

  useEffect(() => {
    if (accepted) savedTitle.current?.focus({ preventScroll: true });
  }, [accepted]);

  const checked = new Set(selected);
  const selectedItems = job?.status === 'ready' ? [...job.result.added,
    ...job.result.changed.map((item) => ({ ...item, doc: item.after })),
  ].filter(({ row }) => checked.has(row)) : [];

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await api.contentImportJob(jobId);
        if (!active) return;
        setJob(next);
        if (next.status === 'ready') setSelected([...next.result.added, ...next.result.changed].map(({ row }) => row));
        if (next.status === 'queued' || next.status === 'running') timer = setTimeout(() => void poll(), 2_000);
      } catch (err) {
        if (active) setPollError(err);
      }
    };
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [api, jobId, retry]);

  function choose(next?: File) {
    setFile(next);
    setJobId(undefined);
    setJob(undefined);
    setPollError(undefined);
    setError(undefined);
    setSelected([]);
    setSavedItems(undefined);
  }

  async function preview(source = file) {
    if (!source) return;
    setBusy('upload');
    choose(source);
    try {
      const result = await api.contentImport(source);
      setJob({ status: 'queued' });
      setJobId(result.jobId);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(undefined);
    }
  }

  async function accept() {
    if (!jobId || !selectedItems.length || job?.status !== 'ready') return;
    setBusy('accept');
    setError(undefined);
    try {
      const items = [...selectedItems].sort((a, b) => a.row - b.row);
      const images = new Set(job.result.images);
      setSavedItems(items.map(({ row, id, kind, doc }) => ({ row, kind, name: itemName(id, doc), approved: images.has(row) })));
      const result = await api.contentImportAccept(jobId, items.map(({ row }) => row));
      setJob({ status: 'accepted', result });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(undefined);
    }
  }

  async function downloadTemplate(format: ContentImportTableFormat) {
    setTemplateBusy(format);
    setTemplateError('');
    try {
      downloadFile(`${template}.${format}`, await api.contentImportTemplate(template, format));
    } catch (err) {
      setTemplateError(contentError(t, err));
    } finally {
      setTemplateBusy(undefined);
    }
  }

  const maxMb = file && /\.zip$/i.test(file.name) ? 100 : 20;
  const pastedFile = () => new File([pasted.trim()], PASTED_NAME, { type: 'text/plain' });
  const fileError = file && (!/\.(json|xlsx|csv|zip|docx|pdf|txt)$/i.test(file.name) ? copy.format : file.size > maxMb * 1024 * 1024 ? copy.size(maxMb) : undefined);
  const approvedMedia = job?.status === 'accepted' ? job.result.approvedMedia ?? [] : [];
  const savedAudio = job?.status === 'accepted' ? job.result.audio ?? [] : [];
  const checking = busy === 'upload' || (!pollError && (job?.status === 'queued' || job?.status === 'running'));
  let feedback = error ? contentError(t, error) : undefined;
  if (error instanceof AdminRequestError) {
    if (error.code === 'import_missing_ref') feedback = copy.missingRef;
    if (error.code === 'bad_state') feedback = copy.alreadyAccepted;
    if (error.code === 'file_too_large') feedback = copy.size(maxMb);
    if (error.code === 'import_unsupported_format') feedback = copy.format;
    if (error.code === 'import_expired') feedback = copy.failed.import_expired;
    if (error.code === 'ai_import_disabled') feedback = copy.aiDisabled;
    if (error.code === 'import_queue_full') feedback = copy.queueFull;
    if (error.code === 'ai_import_quota') feedback = copy.aiQuota;
  }
  return <div className="content-import">
    <section className="ops-panel">
      <div className="ops-panel-title"><h2>{copy.upload}</h2></div>
      <form className="content-group" onSubmit={(event) => { event.preventDefault(); void preview(); }}>
        <label>{copy.file}
          <span className="content-import-file">
            <input type="file" accept=".json,.xlsx,.csv,.zip,.docx,.pdf,.txt" disabled={Boolean(busy)} aria-label={copy.file} aria-describedby="import-file-hint"
              onChange={(event) => choose(event.currentTarget.files?.[0])} />
            <span aria-hidden="true" className="content-import-browse">{copy.browse}</span>
            <span aria-hidden="true" className="content-import-filename">{file?.name === PASTED_NAME ? copy.pasteName : file?.name ?? copy.noFile}</span>
          </span>
        </label>
        <p className="small muted" id="import-file-hint">{copy.constraints}</p>
        {fileError && <p role="alert" className="error">{fileError}</p>}
        <div className="row gap content-import-actions">
          <Button type="submit" disabled={!file || Boolean(fileError || busy || checking)}>{copy.preview}</Button>
          <Button type="button" variant="secondary" onClick={() => downloadJson('cutit-mau-nhap.json', example)}>{copy.template}</Button>
        </div>
        <div className="row gap content-import-actions content-import-templates">
          <label>{copy.templateKind}
            <select value={template} disabled={!!templateBusy}
              onChange={({ target }) => setTemplate(target.value === 'sentence' ? 'sentence' : 'word')}>
              <option value="word">{t(kindLabels.word)}</option>
              <option value="sentence">{t(kindLabels.sentence)}</option>
            </select>
          </label>
          {(['xlsx', 'csv'] as const).map((format) => <Button key={format} type="button" variant="secondary"
            disabled={!!templateBusy} onClick={() => void downloadTemplate(format)}>
            {templateBusy === format ? copy.downloading : copy.templateFormat(format.toUpperCase())}
          </Button>)}
        </div>
        {templateError && <p role="alert" className="error">{templateError}</p>}
        <p className="small muted">{copy.zipHint}</p>
        <p className="small muted">{copy.aiHint}</p>
        <p className="small muted">{copy.license}</p>
      </form>
      <form className="content-group content-import-paste" onSubmit={(event) => { event.preventDefault(); void preview(pastedFile()); }}>
        <label>{copy.paste}
          <textarea rows={5} value={pasted} disabled={Boolean(busy)} aria-describedby="import-paste-hint"
            onChange={(event) => setPasted(event.target.value)} />
        </label>
        <p className="small muted" id="import-paste-hint">{copy.pasteHint}</p>
        <div className="row gap content-import-actions">
          <Button type="submit" variant="secondary" disabled={!pasted.trim() || Boolean(busy || checking)}>{copy.pastePreview}</Button>
        </div>
      </form>
    </section>
    {job?.status === 'accepted' ? <section className="ops-panel content-import-result" aria-labelledby="import-saved-title">
      <div className="ops-panel-title">
        <span className="ops-event-mark" aria-hidden="true"><OpsGlyph name="check" /></span>
        <h2 id="import-saved-title" ref={savedTitle} tabIndex={-1}>
          {approvedMedia.length || savedAudio.length ? copy.acceptedAssets : copy.accepted(job.result.drafts.length)}
        </h2>
      </div>
      {job.result.drafts.length > 0 && <p className="muted">{copy.acceptedHint}</p>}
      <ul className="content-import-saved" role="list">
        {savedItems?.length === job.result.drafts.length + approvedMedia.length ? savedItems.map(({ row, kind, name, approved }) =>
          <li className="content-order-row" key={row}>
            <span className="ops-event-mark" aria-hidden="true"><OpsGlyph name={kindIcons[kind]} /></span>
            <span className="content-card-copy">{t(kindLabels[kind])}: {name}</span>
            <span className="badge">{t(approved ? 'statusApproved' : 'statusDraft')}</span>
          </li>) : [...job.result.drafts, ...approvedMedia].map((id) => <li className="content-order-row" key={id}>
            <span className="content-card-copy">{copy.itemCode}: {id}</span>
            <span className="badge">{t(approvedMedia.includes(id) ? 'statusApproved' : 'statusDraft')}</span>
          </li>)}
        {savedAudio.map(({ id, text }) => <li className="content-order-row" key={id}>
          <span className="content-card-copy">{copy.audio}: {text}</span>
          <span className="badge">{t('statusReview')}</span>
        </li>)}
      </ul>
      <Button type="button" onClick={openContent}>{copy.openContent}</Button>
    </section> : <section className="ops-panel">
      <div className="ops-panel-title"><h2>{copy.table}</h2></div>
      <div className="content-group">
        {!job && !checking && <ContentEmpty scene="library" title={copy.empty} hint={copy.emptyHint} />}
        {checking && <p role="status">{copy.checking}</p>}
        {job?.status === 'failed' && <p role="alert" className="error">{copy.failed[job.error]} {job.detail}</p>}
        {Boolean(pollError) && <p role="alert" className="error">{contentError(t, pollError)}</p>}
        {(Boolean(pollError) || (error instanceof AdminRequestError && error.code === 'bad_state')) && <Button type="button" variant="secondary"
          onClick={() => { setPollError(undefined); setError(undefined); setRetry((value) => value + 1); }}>{copy.retry}</Button>}
        {feedback && <p role="alert" className="error">{feedback}</p>}
        {job?.status === 'ready' && <>
          <PreviewSummary items={selectedItems} />
          <PreviewTable result={job.result} checked={checked} busy={!!busy} toggle={(row) => setSelected((values) =>
            values.includes(row) ? values.filter((value) => value !== row) : [...values, row])} />
          {Boolean(job.result.added.length || job.result.changed.length) &&
            <Button type="button" disabled={!selected.length || Boolean(busy)} onClick={() => void accept()}>{busy ? copy.saving : copy.accept}</Button>}
        </>}
      </div>
    </section>}
    <section className="ops-panel">
      <div className="ops-panel-title"><h2>{copy.exportAll}</h2></div>
      <ExportPanel unit="all" request={api.contentExport} />
    </section>
  </div>;
}

function PreviewSummary({ items }: { items: { kind: ContentKind }[] }) {
  const { lang, t } = useI18n();
  const copy = importCopy(lang);
  const counts = new Map<ContentKind, number>();
  for (const { kind } of items) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const groups = CONTENT_KINDS.flatMap((kind) => {
    const count = counts.get(kind);
    return count ? [copy.kindCount(kind, t(kindLabels[kind]), count)] : [];
  });
  return <p className="notice content-import-summary" role="status">{copy.willSave(items.length, groups.join(', '))}</p>;
}

function PreviewTable({ result, checked, toggle, busy }: {
  result: ContentImportResult; checked: Set<number>; toggle(row: number): void; busy: boolean;
}) {
  const { lang, t } = useI18n();
  const copy = importCopy(lang);
  const rows = new Map<number, { id?: string; kind?: ContentKind; status?: string; doc?: Record<string, unknown>; before?: Record<string, unknown> }>();
  for (const item of result.added) rows.set(item.row, { ...item, status: copy.added });
  for (const item of result.changed) rows.set(item.row, { ...item, doc: item.after, status: copy.changed });
  for (const item of result.unchanged) rows.set(item.row, { ...item, status: copy.unchanged });
  const errors = new Map<number, ContentImportResult['errors']>();
  const images = new Set(result.images);
  const audio = new Set(result.audio?.map(({ row }) => row));
  for (const issue of result.errors) {
    if (!errors.has(issue.row)) errors.set(issue.row, []);
    errors.get(issue.row)!.push(issue);
    if (!rows.has(issue.row)) rows.set(issue.row, {});
  }
  if (!rows.size) return <p>{copy.noRows}</p>;
  return <>
    {errors.size > 0 && <p className="muted">{copy.rowErrors(errors.size)}</p>}
    <div className="content-import-scroll" tabIndex={0} role="region" aria-label={copy.table}>
      <table className="content-import-table" aria-label={copy.table}>
        <thead><tr>
          <th scope="col">{copy.select}</th><th scope="col">{copy.row}</th><th scope="col">{copy.item}</th><th scope="col">{copy.state}</th>
        </tr></thead>
        <tbody>{[...rows].sort(([a], [b]) => a - b).map(([row, item]) => {
          const issues = errors.get(row);
          const label = item.doc ? itemName(item.id ?? '—', item.doc) : item.id;
          return <tr key={row}>
            <td>{item.doc && <label className="content-import-check">
              <input type="checkbox" aria-label={copy.pick(row)} disabled={busy} checked={checked.has(row)} onChange={() => toggle(row)} />
            </label>}</td>
            <th scope="row">{row}</th>
            <td>
              <span>{item.kind && `${t(kindLabels[item.kind])}: `}{label ?? '—'}</span>
              {item.doc && <details>
                <summary>{copy.details}</summary>
                {item.before && <><strong>{copy.before}</strong><pre>{JSON.stringify(item.before, null, 2)}</pre><strong>{copy.after}</strong></>}
                <pre>{JSON.stringify(item.doc, null, 2)}</pre>
              </details>}
            </td>
            <td>{issues ? <ul>{issues.map((issue, index) => <li className="content-field-error" key={index}>
              {issue.column && <strong>{copy.column(issue.column)}</strong>}
              {issue.column && ' · '}
              {lang === 'vi' ? issue.message : issue.code === 'broken_ref' ? copy.errors.broken_ref(issue.ref) : copy.errors[issue.code]}
            </li>)}</ul> : <>
              {item.status}
              {images.has(row) && <div>{copy.imageApproval}</div>}
              {audio.has(row) && <div>{copy.audioReview}</div>}
            </>}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </>;
}
