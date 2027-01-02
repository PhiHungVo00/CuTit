import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import { AdminAudioKindSchema, DialectSchema, type AdminAudioCoverage, type AdminAudioQueueItem, type StaffRoleValue } from '@vietlearning/contracts/api';
import { Button } from '@vietlearning/ui';
import { useI18n } from '../../i18n';
import { CaseDialog } from '../../ops';
import { contentError, type ContentAudioApi } from '../api';
import { useContentRequest } from '../useContentRequest';
import { AudioPanel } from './AudioPanel';
import './audio-page.css';

type Dialect = (typeof DialectSchema.options)[number];
type AudioApi = Pick<AdminClient, 'contentAudioCoverage' | 'contentAudioQueue' | 'contentAudioPreview' | 'contentAudioReview'> &
  Partial<Pick<AdminClient, 'contentAudio' | 'contentAudioUpload' | 'contentAudioSynthesize' | 'contentAudioDelete'>>;
type RequestState = { error?: unknown; retry(): void };
const dialectLabels = { north: 'audioNorth', central: 'unitsCentral', south: 'unitsSouth' } as const;
const originLabels = { seed: 'audioOriginSeed', upload: 'audioOriginUpload', record: 'audioOriginRecord', worker: 'audioOriginWorker' } as const;
const labels = {
  vi: {
    coverage: 'Độ phủ', queue: 'Chờ nghe duyệt', unit: 'Chương', kind: 'Loại nội dung',
    missing: 'Tiếng còn thiếu', complete: 'Đã đủ tiếng cho các mục trong chương này.',
    noUnits: 'Chưa có chương để kiểm tra.', emptyQueue: 'Không có bản ghi chờ duyệt.',
    unsupported: 'Máy chủ chưa hỗ trợ trang Tiếng đọc.', previous: 'Trang trước', next: 'Trang sau',
    count: 'Số mục có tiếng / số mục cần tiếng', passageHint: 'Độ phủ đoạn đọc tính theo từng dòng.',
    sources: 'Tính cả tiếng trong bản phát hành mới nhất và bản ghi đã duyệt.',
    saved: 'Đã lưu kết quả duyệt.', preview: 'Tải bản nghe', reject: 'Từ chối', rejectReason: 'Lý do từ chối',
    manageAudio: 'Tạo / tải tiếng', close: 'Đóng',
    kinds: { word: 'Từ', sentence: 'Câu', letter: 'Chữ', rime: 'Vần', syllable: 'Âm tiết',
      storyLine: 'Dòng truyện', passage: 'Đoạn đọc', situation: 'Tình huống', dialogue: 'Nhánh hội thoại' },
  },
  en: {
    coverage: 'Coverage', queue: 'Review queue', unit: 'Unit', kind: 'Content type',
    missing: 'Missing audio', complete: 'All required audio in this unit is available.',
    noUnits: 'There are no units to check.', emptyQueue: 'There are no recordings awaiting review.',
    unsupported: 'The server does not support the Speech audio page yet.', previous: 'Previous page', next: 'Next page',
    count: 'Items with audio / items requiring audio', passageHint: 'Reading passage coverage is counted line by line.',
    sources: 'Includes audio from the latest release and approved recordings.',
    saved: 'Review saved.', preview: 'Load recording', reject: 'Reject', rejectReason: 'Reason for rejection',
    manageAudio: 'Generate / upload', close: 'Close',
    kinds: { word: 'Words', sentence: 'Sentences', letter: 'Letters', rime: 'Rimes', syllable: 'Syllables',
      storyLine: 'Story lines', passage: 'Reading passages', situation: 'Situations', dialogue: 'Dialogue branches' },
  },
};

function toPanelApi(api: AudioApi): ContentAudioApi | undefined {
  if (!api.contentAudio || !api.contentAudioUpload || !api.contentAudioSynthesize) return undefined;
  return {
    list: api.contentAudio,
    upload: api.contentAudioUpload,
    review: api.contentAudioReview,
    delete: api.contentAudioDelete,
    synthesize: api.contentAudioSynthesize,
    preview: api.contentAudioPreview,
  };
}

function RequestFeedback({ request }: { request: RequestState }) {
  const { t, lang } = useI18n();
  if (request.error === undefined) return <p role="status">{t('loading')}</p>;
  const unsupported = request.error instanceof AdminRequestError && request.error.status === 404;
  return <div className="error" role="alert">
    <p>{unsupported ? labels[lang].unsupported : contentError(t, request.error)}</p>
    {!unsupported && <Button type="button" variant="secondary" onClick={request.retry}>{t('retry')}</Button>}
  </div>;
}

function Coverage({ api, roles }: { api: AudioApi; roles: readonly StaffRoleValue[] }) {
  const request = useContentRequest(() => api.contentAudioCoverage(), [api]);
  const panelApi = useMemo(() => toPanelApi(api), [api]);
  return request.data
    ? <CoverageTable data={request.data} panelApi={panelApi} roles={roles} onRefresh={request.retry} />
    : <RequestFeedback request={request} />;
}

function CoverageTable({ data, panelApi, roles, onRefresh }: {
  data: AdminAudioCoverage;
  panelApi?: ContentAudioApi;
  roles: readonly StaffRoleValue[];
  onRefresh(): void;
}) {
  const { t, lang } = useI18n();
  const copy = labels[lang];
  const dialogTitleId = useId();
  const [unitId, setUnitId] = useState('');
  const [activeMissing, setActiveMissing] = useState<{ text: string; dialect: Dialect; kindLabel: string }>();
  const changedRef = useRef(false);
  const unit = data.units.find(({ id }) => id === unitId) ?? data.units[0];
  if (!unit) return <p role="status">{copy.noUnits}</p>;
  const kinds = AdminAudioKindSchema.options.filter((kind) => unit.groups.some((group) => group.kind === kind));
  const gaps = unit.groups.filter(({ missing }) => missing.length > 0);
  const closeDialog = () => {
    setActiveMissing(undefined);
    if (changedRef.current) {
      changedRef.current = false;
      onRefresh();
    }
  };
  return <>
    <label className="audio-overview-unit">{copy.unit}<select value={unit.id} onChange={(event) => setUnitId(event.target.value)}>
      {data.units.map(({ id, title, titleEn }) => <option key={id} value={id}>{lang === 'en' ? titleEn : title}</option>)}
    </select></label>
    <div className="audio-overview-table">
      <table>
        <caption>{copy.count}</caption>
        <thead><tr><th scope="col">{copy.kind}</th>
          {DialectSchema.options.map((dialect) => <th key={dialect} scope="col">{t(dialectLabels[dialect])}</th>)}
        </tr></thead>
        <tbody>{kinds.map((kind) => <tr key={kind}>
          <th scope="row">{copy.kinds[kind]}</th>
          {DialectSchema.options.map((dialect) => {
            const group = unit.groups.find((row) => row.kind === kind && row.dialect === dialect);
            return <td key={dialect}>{group ? `${group.covered} / ${group.total}` : '—'}</td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <p className="small muted">{copy.sources} {kinds.includes('passage') && copy.passageHint}</p>
    <h3>{copy.missing}</h3>
    {gaps.length === 0 ? <p>{copy.complete}</p> : gaps.map(({ dialect, kind, missing }) =>
      <details key={`${unit.id}:${dialect}:${kind}`}>
        <summary>{copy.kinds[kind]} · {t(dialectLabels[dialect])} ({missing.length})</summary>
        <ul className="audio-missing-list">{missing.map((text) => <li key={text} className="audio-missing-row">
          <span lang="vi">{text}</span>
          {panelApi && <Button type="button" variant="secondary"
            aria-label={`${copy.manageAudio}: ${text}`}
            onClick={() => {
              changedRef.current = false;
              setActiveMissing({ text, dialect, kindLabel: copy.kinds[kind] });
            }}>{copy.manageAudio}</Button>}
        </li>)}</ul>
      </details>)}
    <CaseDialog open={Boolean(activeMissing && panelApi)} onClose={closeDialog} labelledBy={dialogTitleId} className="release-confirm">
      {activeMissing && panelApi && <>
        <h2 id={dialogTitleId}>{activeMissing.kindLabel} · {t(dialectLabels[activeMissing.dialect])}</h2>
        <p className="body-text" lang="vi">{activeMissing.text}</p>
        <AudioPanel api={panelApi} roles={roles} text={activeMissing.text} initialDialect={activeMissing.dialect}
          onChanged={() => { changedRef.current = true; }} />
        <div className="row gap content-actions">
          <Button type="button" variant="secondary" onClick={closeDialog}>{copy.close}</Button>
        </div>
      </>}
    </CaseDialog>
  </>;
}

function Recording({ api, audioKey }: { api: AudioApi; audioKey: string }) {
  const { t } = useI18n();
  const request = useContentRequest(() => api.contentAudioPreview(audioKey), [api, audioKey]);
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!request.data) return;
    const url = URL.createObjectURL(request.data);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [request.data]);
  if (request.error !== undefined) return <div className="error" role="alert">
    <p>{contentError(t, request.error)}</p>
    <Button type="button" variant="secondary" onClick={request.retry}>{t('retry')}</Button>
  </div>;
  return src ? <audio src={src} controls preload="none" aria-label={t('audioListen')} /> : <p role="status">{t('loading')}</p>;
}

function ReviewQueue({ api, mayReview }: { api: AudioApi; mayReview: boolean }) {
  const { t, lang } = useI18n();
  const copy = labels[lang];
  const deleteTitleId = useId();
  const [pages, setPages] = useState([0]);
  const offset = pages[pages.length - 1];
  const request = useContentRequest(() => api.contentAudioQueue(offset), [api, offset]);
  const [selected, setSelected] = useState<string>();
  const [rejecting, setRejecting] = useState<string>();
  const [deleting, setDeleting] = useState<AdminAudioQueueItem>();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string>();
  const [error, setError] = useState<{ value: unknown; context?: 'delete' }>();

  function goTo(next: number | null) {
    setSelected(undefined);
    setRejecting(undefined);
    setDeleting(undefined);
    setError(undefined);
    setSavedMessage(undefined);
    setPages((current) => next === null ? current.slice(0, -1) : [...current, next]);
  }

  async function review(entry: AdminAudioQueueItem, decision: 'approve' | 'reject') {
    setBusy(true);
    setError(undefined);
    setSavedMessage(undefined);
    try {
      await api.contentAudioReview(entry.id, decision, decision === 'reject' ? { reason: reason.trim() } : undefined);
      setSavedMessage(copy.saved);
      setSelected(undefined);
      setRejecting(undefined);
      if (offset && request.data?.items.length === 1) setPages((current) => current.slice(0, -1));
      request.retry();
    } catch (caught) {
      setError({ value: caught });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting || !api.contentAudioDelete || busy) return;
    const target = deleting;
    setDeleting(undefined);
    setBusy(true);
    setError(undefined);
    setSavedMessage(undefined);
    try {
      await api.contentAudioDelete(target.id);
      setSavedMessage(t('audioDeletedDone'));
      setSelected(undefined);
      setRejecting(undefined);
      if (offset && request.data?.items.length === 1) setPages((current) => current.slice(0, -1));
      request.retry();
    } catch (caught) {
      setError({ value: caught, context: 'delete' });
    } finally {
      setBusy(false);
    }
  }

  const queueErrorText = (err: { value: unknown; context?: 'delete' }) => {
    if (err.context === 'delete' && err.value instanceof AdminRequestError) {
      if (err.value.code === 'in_use') return t('audioDeleteInUse');
      if (err.value.code === 'bad_state') return t('audioDeleteBadState');
    }
    return contentError(t, err.value);
  };

  const canDeleteItem = (entry: AdminAudioQueueItem) =>
    Boolean(mayReview && api.contentAudioDelete && (entry.canDelete ?? true));

  const page = request.data;
  return <>
    {savedMessage && <p className="ok" role="status">{savedMessage}</p>}
    {error !== undefined && <p className="error" role="alert">{queueErrorText(error)}{' '}
      <Button type="button" variant="secondary" onClick={() => { setError(undefined); request.retry(); }}>{t('retry')}</Button>
    </p>}
    {!page ? <RequestFeedback request={request} /> : <>
      {page.items.length === 0 && <p role="status">{copy.emptyQueue}</p>}
      <ul className="content-order">
        {page.items.map((entry) => <li className="audio-row" key={entry.id}>
          <strong lang="vi">{entry.text}</strong>
          <div className="row gap audio-overview-actions">
            <span>{t(dialectLabels[entry.dialect])}</span>
            <span className="small muted">{t(originLabels[entry.origin])}</span>
            {entry.needsHuman && <span className="badge st-warn">{t('audioNeedsHuman')}</span>}
          </div>
          {selected === entry.id ? <Recording api={api} audioKey={entry.key} /> :
            <Button type="button" variant="secondary" onClick={() => setSelected(entry.id)}>{copy.preview}</Button>}
          {mayReview && !entry.canReview && <p className="small muted">{t('contentSelfReview')}</p>}
          {((mayReview && entry.canReview) || canDeleteItem(entry)) && <div className="row gap audio-overview-actions">
            {mayReview && entry.canReview && <>
              <Button type="button" disabled={busy} onClick={() => void review(entry, 'approve')}>{t('contentApprove')}</Button>
              <Button type="button" variant="secondary" disabled={busy} aria-expanded={rejecting === entry.id}
                onClick={() => { setRejecting(rejecting === entry.id ? undefined : entry.id); setReason(''); }}>{copy.reject}</Button>
            </>}
            {canDeleteItem(entry) && <Button type="button" variant="secondary" disabled={busy}
              onClick={() => { setError(undefined); setSavedMessage(undefined); setDeleting(entry); }}>{t('audioDelete')}</Button>}
          </div>}
          {mayReview && entry.canReview && rejecting === entry.id && <form className="content-group"
            onSubmit={(event) => { event.preventDefault(); if (!busy && reason.trim()) void review(entry, 'reject'); }}>
            <label>{copy.rejectReason}<textarea rows={3} maxLength={500} value={reason} disabled={busy}
              onChange={(event) => setReason(event.target.value)} /></label>
            <Button type="submit" variant="secondary" disabled={busy || !reason.trim()}>{copy.reject}</Button>
          </form>}
        </li>)}
      </ul>
      <div className="row gap audio-overview-actions">
        {offset > 0 && <Button type="button" variant="secondary" disabled={busy} onClick={() => goTo(null)}>{copy.previous}</Button>}
        {page.nextOffset !== null && <Button type="button" variant="secondary" disabled={busy} onClick={() => goTo(page.nextOffset)}>{copy.next}</Button>}
      </div>
    </>}
    <CaseDialog open={Boolean(deleting)} closeDisabled={busy} onClose={() => setDeleting(undefined)} labelledBy={deleteTitleId} className="release-confirm">
      <h2 id={deleteTitleId}>{t('audioDeleteTitle')}</h2>
      <p>{t('audioDeleteHint')}</p>
      {deleting && <p className="small muted"><strong lang="vi">{deleting.text}</strong> · {t(dialectLabels[deleting.dialect])}</p>}
      <div className="row gap content-actions">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => setDeleting(undefined)}>{t('releaseCancel')}</Button>
        <Button type="button" variant="danger" busy={busy} onClick={() => void remove()}>{t('audioDeleteConfirm')}</Button>
      </div>
    </CaseDialog>
  </>;
}

export function AudioPage({ api, mayReview, roles, mode }: {
  api: AudioApi;
  mayReview: boolean;
  roles?: readonly StaffRoleValue[];
  mode?: 'coverage' | 'queue';
}) {
  const { lang } = useI18n();
  const [view, setView] = useState<'coverage' | 'queue'>(mode ?? 'coverage');
  const active = mode ?? view;
  const copy = labels[lang];
  const effectiveRoles: readonly StaffRoleValue[] = roles ?? (mayReview ? ['reviewer'] : ['editor']);
  return <section className="card audio-overview" aria-labelledby="audio-overview-heading">
    {!mode && <div className="row gap audio-overview-actions">
      <Button type="button" variant="secondary" aria-pressed={active === 'coverage'} onClick={() => setView('coverage')}>{copy.coverage}</Button>
      <Button type="button" variant="secondary" aria-pressed={active === 'queue'} onClick={() => setView('queue')}>{copy.queue}</Button>
    </div>}
    <h2 id="audio-overview-heading" className={mode ? 'sr-only' : undefined}>{copy[active]}</h2>
    {active === 'coverage' ? <Coverage api={api} roles={effectiveRoles} /> : <ReviewQueue api={api} mayReview={mayReview} />}
  </section>;
}
