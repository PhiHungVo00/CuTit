import { useEffect, useId, useState, type ReactNode } from 'react';
import { Button } from '@vietlearning/ui';
import type { ContentEntry, StaffRoleValue } from '@vietlearning/contracts/api';
import { MediaAssetSchema, type AuthoringContentKind } from '@vietlearning/contracts/course';
import { useI18n } from '../i18n';
import { CaseDialog, OpsGlyph } from '../ops';
import { contentError, type ContentApi, type ItemDetail } from './api';
import { isEditableKind, initialDoc, ItemFields, validateDoc, type Doc } from './ItemFields';
import { appPageLabels, kindLabels, statusLabels } from './labels';
import { canEditContent, canReviewContent, isOwner } from './permissions';
import { AudioPanel } from './audio/AudioPanel';


export function ItemEditor({ api, roles, kind, detail, onSaved, onRemoved, children, saveLabel, title }: {
  api: ContentApi;
  roles: readonly StaffRoleValue[];
  kind: AuthoringContentKind;
  detail?: ItemDetail;
  onSaved(detail: ItemDetail): void;
  onRemoved?(id: string): void;
  children?(doc: Doc, set: (name: string, value: unknown) => void, editable: boolean, errors: Record<string, string>): ReactNode;
  saveLabel?: string;
  title?: string;
}) {
  const { t, lang } = useI18n();
  const deprecateTitleId = useId();
  const [saved, setSaved] = useState(detail);
  const current = saved?.current;
  const [doc, setDoc] = useState<Doc>(() => current?.doc as Doc ?? initialDoc(kind));
  const [changed, setChanged] = useState(false);
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState<'saved' | 'deprecated'>();
  const [reason, setReason] = useState<string>();
  const [confirmDeprecate, setConfirmDeprecate] = useState(false);
  const [removed, setRemoved] = useState(false);
  const creating = !current;
  const cannotCreate = creating && (kind === 'course' || kind === 'app_page' || kind === 'pitch_reference');
  const form = isEditableKind(kind);
  const isMedia = kind === 'media';
  const ownerOnly = kind === 'app_page';
  const mayEdit = canEditContent(roles) && (!ownerOnly || isOwner(roles));
  const mayReview = canReviewContent(roles);
  const editable = (form || Boolean(children)) && !cannotCreate && mayEdit && !current?.deprecated &&
    (isMedia || current?.status !== 'in_review') && current?.status !== 'superseded';
  const errors = validateDoc(kind, doc, creating);
  const fieldErrors = Object.fromEntries(Object.entries(errors).map(([name, key]) => [name, t(key)]));
  const searching = Object.values(pending).some(Boolean);
  const review = current?.status === 'in_review' && mayReview;
  const canDeprecate = Boolean(current && current.status === 'approved' && !current.deprecated && kind !== 'course' && kind !== 'app_page' && kind !== 'pitch_reference' && mayReview);
  const submitting = current?.status === 'draft' && !current.deprecated && canEditContent(roles);
  const needsApproval = isMedia && current?.status === 'rejected';
  const blockedSave = busy || !editable || (!changed && !creating && !needsApproval) || Object.keys(errors).length > 0 || searching;
  const media = isMedia ? MediaAssetSchema.safeParse(doc).data : undefined;
  const mediaFile = media?.file;
  const [mediaSrc, setMediaSrc] = useState<string>();
  useEffect(() => {
    let alive = true;
    let url: string | undefined;
    setMediaSrc(undefined);
    if (!mediaFile) return;
    void api.previewMedia(mediaFile).then((blob) => {
      if (!alive) return;
      url = URL.createObjectURL(blob);
      setMediaSrc(url);
    }, () => { /* ảnh chưa có tệp: ẩn khung ảnh */ });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [api, mediaFile]);
  const audioText = audioTextFor(kind, doc);
  const titleField = kind === 'unit' || kind === 'roleplay_scenario' || kind === 'culture_card' || kind === 'story' || kind === 'dialogue'
    ? doc[lang === 'en' ? 'titleEn' : 'title']
    : kind === 'situation' ? doc[lang === 'en' ? 'sceneEn' : 'scene']
    : kind === 'word' ? doc.vi
    : kind === 'honorific_pair' ? (lang === 'en' ? (doc.relationNameEn || doc.relationName) : doc.relationName)
    : kind === 'dialect_entry' ? doc.north
    : kind === 'placement_question' ? doc[lang === 'en' ? 'promptEn' : 'prompt']
    : kind === 'tone_set' ? doc.base
    : kind === 'pitch_reference' ? (lang === 'en' ? (doc.nameEn || doc.name) : doc.name)
    : kind === 'app_page' && typeof doc.id === 'string' && Object.prototype.hasOwnProperty.call(appPageLabels, doc.id)
      ? t(appPageLabels[doc.id as keyof typeof appPageLabels])
    : undefined;
  const heading = (typeof titleField === 'string' && titleField.trim()) || title;
  const kindLabel = t(kindLabels[kind]);

  function set(name: string, value: unknown) {
    setDoc((previous) => ({ ...previous, [name]: value }));
    setChanged(true);
    setNotice(undefined);
  }

  async function run(action: () => Promise<ItemDetail>) {
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const next = await action();
      setSaved(next);
      setDoc(next.current.doc as Doc);
      setChanged(false);
      setPending({});
      setReason(undefined);
      setNotice('saved');
      onSaved(next);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function deprecate() {
    if (!current || !canDeprecate || busy) return;
    setConfirmDeprecate(false);
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const result = await api.deprecate(current.id);
      if (result.removed) {
        setRemoved(true);
        onRemoved?.(current.id);
        return;
      }
      const updated = result.entry;
      const nextDetail: ItemDetail = {
        current: updated,
        approved: updated,
        revisions: saved
          ? saved.revisions.some((revision) => revision.rev === updated.rev)
            ? saved.revisions.map((revision) => (revision.rev === updated.rev ? updated : revision))
            : [updated, ...saved.revisions]
          : [updated],
      };
      setSaved(nextDetail);
      setDoc(updated.doc as Doc);
      setChanged(false);
      setPending({});
      setReason(undefined);
      setNotice('deprecated');
      onSaved(nextDetail);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (removed) {
    return <div className="content-editor">
      <header className="content-editor-head">
        <span className="ops-event-mark" aria-hidden="true"><OpsGlyph name="book" /></span>
        <div className="content-editor-title">
          {heading && <p className="eyebrow">{kindLabel}</p>}
          <h2>{heading || kindLabel}</h2>
          {current && <p className="small muted">{current.id}</p>}
        </div>
      </header>
      <p role="status" className="ok">{t('contentRemovedDone')}</p>
    </div>;
  }

  return <div className="content-editor">
    <header className="content-editor-head">
      <span className="ops-event-mark" aria-hidden="true">
        {kind === 'unit' && typeof doc.icon === 'string' && doc.icon ? doc.icon : <OpsGlyph name="book" />}
      </span>
      <div className="content-editor-title">
        {!creating && heading && <p className="eyebrow">{kindLabel}</p>}
        <h2>{heading || kindLabel}</h2>
        {current && <p className="small muted">{current.id} · {t('contentVersion', { rev: current.rev })}</p>}
      </div>
      {current && <span className={`badge ${statusClass(current.status)}`}>{t(statusLabels[current.status])}</span>}
    </header>
    {mediaFile && mediaSrc && <img key={mediaFile} className="content-media" loading="lazy"
      src={mediaSrc} alt={lang === 'en' ? media.altEn : media.altVi}
      onError={(event) => { event.currentTarget.hidden = true; }} />}
    {current?.origin === 'import:ai' && current.status !== 'approved' && <p><span className="badge st-received">{t('contentAi')}</span></p>}
    {current?.deprecated && <p><span className="badge">{t('contentDeprecated')}</span></p>}
    {current?.rejectReason && <p className="body-text"><strong>{t('contentReason')}</strong> {current.rejectReason}</p>}
    {saved?.approved && current?.status !== 'approved' && <p className="small muted">{t('contentApprovedVersion', { rev: saved.approved.rev })}</p>}
    <form onSubmit={(event) => {
      event.preventDefault();
      if (blockedSave) return;
      if (current) void run(() => api.update(current.id, doc, current.rev, current.hash));
      else if (kind !== 'course' && kind !== 'app_page') void run(() => api.create({ kind, doc }));
    }}>
      {form && <fieldset disabled={!editable || busy} className="content-fieldset">
        <ItemFields key={current ? `${current.id}:${current.rev}:${notice ?? ''}` : 'new'} api={api} kind={kind} doc={doc} set={set}
          errors={fieldErrors} pending={(name, value) => setPending((previous) => ({ ...previous, [name]: value }))} />
      </fieldset>}
      {!form && !children && <>
        <p className="muted">{t('contentReadOnly')}</p>
        <pre className="content-json">{JSON.stringify(doc, null, 2)}</pre>
      </>}
      {children?.(doc, set, editable && !busy, fieldErrors)}
      {searching && <p className="small muted">{t('contentPickRequired')}</p>}
      {error !== undefined && <div role="alert" className="error">
        <p>{contentError(t, error)}</p>
        {current && <Button type="button" variant="secondary" disabled={busy} onClick={() => void run(() => api.detail(current.id))}>{t('contentReload')}</Button>}
      </div>}
      {notice && <p role="status" className="ok">{t(notice === 'deprecated' ? 'contentDeprecatedDone' : 'contentSaved')}</p>}
      <div className="row gap content-actions">
        {editable && <Button type="submit" variant={kind === 'course' ? 'secondary' : 'primary'} disabled={blockedSave}>{saveLabel ?? t(creating ? 'contentCreate' : 'contentSave')}</Button>}
        {submitting && <Button type="button" variant="secondary" disabled={busy || changed || searching}
          onClick={() => void run(() => api.transition(current.id, 'submit', { baseHash: current.hash }))}>{t('contentSubmit')}</Button>}
        {review && <>
          <Button type="button" disabled={busy || changed} onClick={() => void run(() => api.transition(current.id, 'approve', { baseHash: current.hash }))}>{t('contentApprove')}</Button>
          <Button type="button" variant="secondary" disabled={busy || changed} onClick={() => setReason(reason === undefined ? '' : undefined)}>{t('contentReject')}</Button>
        </>}
        {canDeprecate && <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmDeprecate(true)}>{t('contentDeprecate')}</Button>}
      </div>
      {review && reason !== undefined && <div className="content-group">
        <label>{t('contentReason')}<textarea rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <Button type="button" variant="secondary" disabled={busy || changed || !reason.trim()}
          onClick={() => void run(() => api.transition(current.id, 'reject', { baseHash: current.hash, reason: reason.trim() }))}>{t('contentConfirmReject')}</Button>
      </div>}
    </form>
    {audioText && canEditContent(roles) && <AudioPanel api={api.audio} roles={roles} text={audioText} />}
    {!!saved?.revisions.length && <details className="content-history">
      <summary>{t('contentVersions')}</summary>
      <ul>{saved.revisions.map((revision) => <li key={revision.rev}>
        {t('contentVersion', { rev: revision.rev })} · {t(statusLabels[revision.status])} · <time dateTime={revision.editedAt}>
          {new Date(revision.editedAt).toLocaleDateString()}
        </time>
      </li>)}</ul>
    </details>}
    <CaseDialog open={confirmDeprecate} onClose={() => !busy && setConfirmDeprecate(false)} labelledBy={deprecateTitleId} className="release-confirm">
      <h2 id={deprecateTitleId}>{t('contentDeprecateTitle')}</h2>
      <p>{t('contentDeprecateHint')}</p>
      <div className="row gap content-actions">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmDeprecate(false)}>{t('releaseCancel')}</Button>
        <Button type="button" variant="danger" disabled={busy} onClick={() => void deprecate()}>{t('contentDeprecateConfirm')}</Button>
      </div>
    </CaseDialog>
  </div>;
}

/** Văn bản đọc ra tiếng của mục (đúng các văn bản mà gói âm thanh tra theo khi phát hành). */
function audioTextFor(kind: AuthoringContentKind, doc: Doc): string | undefined {
  const str = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined;
  switch (kind) {
    case 'word': return str(doc.vi);
    case 'sentence': {
      const tokens = Array.isArray(doc.tokens) ? doc.tokens : [];
      const text = tokens.map((token) => str((token as { text?: unknown }).text)).filter(Boolean).join(' ');
      return text || undefined;
    }
    case 'letter': return str(doc.sound) ?? str(doc.glyph);
    case 'rime': return str(doc.text);
    case 'syllable': return str(doc.text);
    default: return undefined;
  }
}

export function statusClass(status: ContentEntry['status']): string {
  if (status === 'approved') return 'st-done';
  if (status === 'in_review') return 'st-received';
  return status === 'rejected' ? 'st-warn' : '';
}
