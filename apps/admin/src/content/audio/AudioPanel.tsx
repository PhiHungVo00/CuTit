import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@vietlearning/ui';
import { AdminRequestError } from '@vietlearning/api-client/admin';
import { DialectSchema, type ContentAudioEntry, type StaffRoleValue } from '@vietlearning/contracts/api';
import { useI18n, type T } from '../../i18n';
import { CaseDialog } from '../../ops';
import { contentError, type ContentAudioApi } from '../api';
import { statusLabels } from '../labels';
import { canEditContent, canReviewContent } from '../permissions';
import { useContentRequest } from '../useContentRequest';
import { AUDIO_SECONDS_LIMIT, decodeWav } from './encodeWav';

type Dialect = (typeof DialectSchema.options)[number];

const dialectLabels = { north: 'audioNorth', central: 'unitsCentral', south: 'unitsSouth' } as const;
const originLabels = { seed: 'audioOriginSeed', upload: 'audioOriginUpload', record: 'audioOriginRecord', worker: 'audioOriginWorker' } as const;

function badgeClass(status: ContentAudioEntry['status']): string {
  if (status === 'approved') return 'st-done';
  if (status === 'in_review') return 'st-received';
  return status === 'rejected' ? 'st-warn' : '';
}

function audioErrorText(t: T, error: unknown, context?: 'delete'): string {
  if (context === 'delete' && error instanceof AdminRequestError) {
    if (error.code === 'in_use') return t('audioDeleteInUse');
    if (error.code === 'bad_state') return t('audioDeleteBadState');
  }
  if (error instanceof Error && error.message === 'mic') return t('audioMicError');
  if (error instanceof Error && error.message === 'file_too_large') return t('audioFileTooLarge');
  if (error instanceof Error && error.message === 'too_long') return t('audioTooLong');
  if (error instanceof Error && error.message === 'bad_file') return t('audioBadFile');
  return contentError(t, error);
}

function AudioPlayer({ api, audioKey, label }: { api: ContentAudioApi; audioKey: string; label: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let alive = true;
    let url: string | undefined;
    setSrc(undefined);
    void Promise.resolve().then(() => api.preview(audioKey)).then((blob) => {
      if (!alive) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    }, () => { /* không tải được bản nghe: giữ trình phát rỗng */ });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [api, audioKey]);
  return <audio controls preload="none" aria-label={label} src={src} />;
}

/**
 * Bản ghi âm thanh cho một văn bản, theo từng miền: nghe, thu âm ngay trong trang (micro trình duyệt),
 * tải tệp lên (giải mã về WAV 24 kHz ở trình duyệt), tạo âm thanh tự động, người duyệt nghe rồi duyệt/trả về.
 */
export function AudioPanel({ api, roles, text, initialDialect = 'north', onChanged }: {
  api: ContentAudioApi;
  roles: readonly StaffRoleValue[];
  text: string;
  initialDialect?: Dialect;
  onChanged?(): void;
}) {
  const { t } = useI18n();
  const deleteTitleId = useId();
  const normalized = text.normalize('NFC').trim();
  const [dialect, setDialect] = useState<Dialect>(initialDialect);
  const [working, setWorking] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<{ value: unknown; context?: 'delete' }>();
  const [recording, setRecording] = useState(false);
  const [rejectingId, setRejectingId] = useState<string>();
  const [deletingEntry, setDeletingEntry] = useState<ContentAudioEntry>();
  const [reason, setReason] = useState('');
  const recorderRef = useRef<{ recorder: MediaRecorder; stream: MediaStream; chunks: Blob[]; timer: ReturnType<typeof setTimeout> }>();
  const editable = canEditContent(roles);
  const reviewer = canReviewContent(roles);
  const list = useContentRequest(
    () => normalized ? api.list({ text: normalized, dialect }) : undefined,
    [api, normalized, dialect], 200,
  );

  useEffect(() => {
    setDialect(initialDialect);
  }, [initialDialect, normalized]);

  useEffect(() => () => {
    const current = recorderRef.current;
    if (current) {
      clearTimeout(current.timer);
      current.stream.getTracks().forEach((track) => track.stop());
    }
  }, []);

  async function sendWav(input: Blob, origin: 'upload' | 'record') {
    setWorking(origin);
    setError(undefined);
    setNotice(undefined);
    try {
      const wav = await decodeWav(input).catch((caught: unknown) => {
        const message = caught instanceof Error ? caught.message : '';
        throw new Error(message === 'too_long' || message === 'file_too_large' ? message : 'bad_file');
      });
      await api.upload({ text: normalized, dialect, origin }, wav);
      setNotice('audioUploaded');
      onChanged?.();
      list.retry();
    } catch (caught) {
      setError({ value: caught });
    } finally {
      setWorking(undefined);
    }
  }

  async function startRecording() {
    setError(undefined);
    setNotice(undefined);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError({ value: new Error('mic') });
      return;
    }
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = () => {
      clearTimeout(timer);
      stream.getTracks().forEach((track) => track.stop());
      recorderRef.current = undefined;
      setRecording(false);
      void sendWav(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }), 'record');
    };
    const timer = setTimeout(() => { if (recorder.state !== 'inactive') recorder.stop(); }, AUDIO_SECONDS_LIMIT * 1000);
    recorderRef.current = { recorder, stream, chunks, timer };
    recorder.start();
    setRecording(true);
  }

  function stopRecording() {
    const current = recorderRef.current;
    if (current && current.recorder.state !== 'inactive') current.recorder.stop();
  }

  async function synthesize() {
    setWorking('synthesize');
    setError(undefined);
    setNotice(undefined);
    try {
      await api.synthesize({ text: normalized, dialect });
      setNotice('audioSynthesized');
      onChanged?.();
    } catch (caught) {
      setError({ value: caught });
    } finally {
      setWorking(undefined);
      // Máy đọc có thể chậm hơn thời gian chờ của trình duyệt; tải lại danh sách để thấy bản vừa tạo.
      list.retry();
    }
  }

  async function review(entry: ContentAudioEntry, decision: 'approve' | 'reject') {
    setWorking(entry.id + decision);
    setError(undefined);
    setNotice(undefined);
    try {
      await api.review(entry.id, decision, decision === 'reject' ? { reason: reason.trim() } : undefined);
      setNotice('saved');
      setRejectingId(undefined);
      setReason('');
      onChanged?.();
      list.retry();
    } catch (caught) {
      setError({ value: caught });
    } finally {
      setWorking(undefined);
    }
  }

  async function remove() {
    if (!deletingEntry || !api.delete || working !== undefined) return;
    const target = deletingEntry;
    setDeletingEntry(undefined);
    setWorking(target.id + 'delete');
    setError(undefined);
    setNotice(undefined);
    try {
      await api.delete(target.id);
      setNotice('audioDeletedDone');
      onChanged?.();
      list.retry();
    } catch (caught) {
      setError({ value: caught, context: 'delete' });
    } finally {
      setWorking(undefined);
    }
  }

  const canDeleteEntry = (entry: ContentAudioEntry) =>
    Boolean(reviewer && api.delete && (entry.canDelete ?? (entry.status !== 'approved' && entry.status !== 'superseded')));

  if (!normalized) return null;
  const items = list.data?.items ?? [];

  return <fieldset className="content-group audio-panel">
    <legend>{t('audioTitle')}</legend>
    <div className="audio-dialect">
      <label>{t('audioDialect')}<select value={dialect} onChange={(event) => { setDialect(event.target.value as Dialect); setError(undefined); setNotice(undefined); }}>
        {DialectSchema.options.map((value) => <option key={value} value={value}>{t(dialectLabels[value])}</option>)}
      </select></label>
    </div>
    {!list.data && !list.error && <p role="status">{t('loading')}</p>}
    {list.error !== undefined && <div className="error" role="alert">
      <p>{audioErrorText(t, list.error)}</p>
      <Button type="button" variant="secondary" onClick={list.retry}>{t('retry')}</Button>
    </div>}
    {list.data && items.length === 0 && <p className="content-inline-empty">
      <strong>{t('audioEmpty')}</strong><br /><span className="muted">{t('audioEmptyHint')}</span>
    </p>}
    {!!items.length && <ul className="content-order">
      {items.map((entry) => <li className="audio-row" key={entry.id}>
        <div className="row gap">
          <span className={`badge ${badgeClass(entry.status)}`}>{t(statusLabels[entry.status])}</span>
          {entry.needsHuman && <span className="badge st-warn">{t('audioNeedsHuman')}</span>}
          <span className="small muted">{t(originLabels[entry.origin])}</span>
          <time className="small muted" dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleDateString()}</time>
        </div>
        <AudioPlayer api={api} audioKey={entry.key} label={t('audioListen')} />
        {entry.rejectReason && <p className="small"><strong>{t('contentReason')}</strong> {entry.rejectReason}</p>}
        {((reviewer && entry.canReview) || canDeleteEntry(entry)) && <div className="row gap">
          {reviewer && entry.canReview && <>
            <Button type="button" disabled={working !== undefined} onClick={() => void review(entry, 'approve')}>{t('contentApprove')}</Button>
            <Button type="button" variant="secondary" disabled={working !== undefined}
              onClick={() => { setRejectingId(rejectingId === entry.id ? undefined : entry.id); setReason(''); }}>{t('contentReject')}</Button>
          </>}
          {canDeleteEntry(entry) && <Button type="button" variant="secondary" disabled={working !== undefined}
            onClick={() => { setError(undefined); setNotice(undefined); setDeletingEntry(entry); }}>{t('audioDelete')}</Button>}
        </div>}
        {rejectingId === entry.id && <div className="content-group">
          <label>{t('contentReason')}<textarea rows={3} maxLength={500} value={reason}
            onChange={(event) => setReason(event.target.value)} /></label>
          <Button type="button" variant="secondary" disabled={working !== undefined || !reason.trim()}
            onClick={() => void review(entry, 'reject')}>{t('contentConfirmReject')}</Button>
        </div>}
      </li>)}
    </ul>}
    {recording && <p role="status" className="small">{t('audioRecordingHint')}</p>}
    {error !== undefined && <p role="alert" className="error">{audioErrorText(t, error.value, error.context)}</p>}
    {notice && <p role="status" className="ok">{t(notice as Parameters<T>[0])}</p>}
    {editable && <div className="audio-actions">
      {recording
        ? <Button type="button" variant="secondary" onClick={stopRecording}>{t('audioStop')}</Button>
        : <Button type="button" variant="secondary" disabled={working !== undefined} onClick={() => void startRecording()}>{t('audioRecord')}</Button>}
      <label className="audio-upload">{t('audioUpload')}
        <input type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm" disabled={working !== undefined || recording}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void sendWav(file, 'upload');
          }} />
      </label>
      <Button type="button" disabled={working !== undefined || recording} onClick={() => void synthesize()}>
        {working === 'synthesize' ? t('audioSynthesizing') : t('audioSynthesize')}
      </Button>
    </div>}
    <CaseDialog open={Boolean(deletingEntry)} closeDisabled={working !== undefined} onClose={() => setDeletingEntry(undefined)} labelledBy={deleteTitleId} className="release-confirm">
      <h2 id={deleteTitleId}>{t('audioDeleteTitle')}</h2>
      <p>{t('audioDeleteHint')}</p>
      {deletingEntry && <p className="small muted"><strong lang="vi">{deletingEntry.text}</strong> · {t(dialectLabels[deletingEntry.dialect])} · {t(statusLabels[deletingEntry.status])}</p>}
      <div className="row gap content-actions">
        <Button type="button" variant="secondary" disabled={working !== undefined} onClick={() => setDeletingEntry(undefined)}>{t('releaseCancel')}</Button>
        <Button type="button" variant="danger" busy={working !== undefined} onClick={() => void remove()}>{t('audioDeleteConfirm')}</Button>
      </div>
    </CaseDialog>
  </fieldset>;
}
