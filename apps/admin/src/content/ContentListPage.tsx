import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@vietlearning/ui';
import { AUTHORING_CONTENT_KINDS, type AuthoringContentKind } from '@vietlearning/contracts/course';
import { ContentOriginSchema, ContentStatusSchema, type ContentEntry, type StaffRoleValue } from '@vietlearning/contracts/api';
import { useI18n } from '../i18n';
import { OpsGlyph } from '../ops';
import { useUnsaved } from '../unsaved';
import { contentError, type ContentApi, type ItemDetail } from './api';
import { ContentEmpty } from './ContentArtwork';
import { creatableKinds } from './ItemFields';
import { ItemEditor, statusClass } from './ItemEditor';
import { MediaPicker } from './MediaPicker';
import { kindLabels, originLabel, statusLabels } from './labels';
import { canEditContent } from './permissions';
import { useContentRequest } from './useContentRequest';

const PAGE_SIZE = 20;

export function ContentListPage({ api, roles, initialItemId, reviewRequest = 0 }: {
  api: ContentApi;
  roles: readonly StaffRoleValue[];
  initialItemId?: string;
  reviewRequest?: number;
}) {
  const { t } = useI18n();
  const { confirmDiscard } = useUnsaved();
  const [kind, setKind] = useState<AuthoringContentKind | ''>('');
  const [status, setStatus] = useState<ContentEntry['status'] | ''>(reviewRequest ? 'in_review' : '');
  const [origin, setOrigin] = useState<ContentEntry['origin'] | ''>('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [reload, setReload] = useState(0);
  const [selection, setSelection] = useState<{ id: string; listScroll?: number } | { newKind: AuthoringContentKind } | undefined>(
    initialItemId ? { id: initialItemId } : undefined,
  );
  const id = selection && 'id' in selection ? selection.id : undefined;
  const detailPanel = useRef<HTMLElement>(null);
  const returnButton = useRef<HTMLButtonElement>(null);
  const selectedCard = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const statusFilter = useRef<HTMLSelectElement>(null);
  const [lastReviewRequest, setLastReviewRequest] = useState(reviewRequest);
  // Chỉ đặt lại bộ lọc khi bấm lối tắt. Không tháo trình soạn đang mở hoặc đổi màn mặc định.
  if (lastReviewRequest !== reviewRequest) {
    setLastReviewRequest(reviewRequest);
    if (reviewRequest) {
      setKind('');
      setStatus('in_review');
      setOrigin('');
      setQuery('');
      setOffset(0);
    }
  }
  useLayoutEffect(() => {
    if (reviewRequest) statusFilter.current?.focus();
  }, [reviewRequest]);

  // Chỉ dịch chuyển sau thao tác chọn thẻ ở bố cục một cột. Tải xong, lưu, lọc lại
  // hay xoay màn hình không được giành tiêu điểm, kể cả khi đã quay về danh sách.
  useLayoutEffect(() => {
    if (!selection || !('id' in selection) || selection.listScroll === undefined || !returnButton.current?.getClientRects().length) return;
    detailPanel.current?.focus({ preventScroll: true });
    detailPanel.current?.scrollIntoView({ block: 'start' });
  }, [selection]);

  const returnToList = () => {
    const target = selectedCard.current ?? search.current;
    if (selectedCard.current && selection && 'id' in selection && selection.listScroll !== undefined) {
      window.scrollTo(0, selection.listScroll);
    }
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  };

  const list = useContentRequest(
    () => api.list({ kind: kind || undefined, status: status || undefined, origin: origin || undefined, q: query.trim(), offset, limit: PAGE_SIZE }),
    [api, kind, status, origin, query, offset, reload], 200,
  );
  const detail = useContentRequest(() => id ? api.detail(id) : undefined, [api, id]);
  const created = (item: ItemDetail) => {
    setSelection({ id: item.current.id });
    setReload((n) => n + 1);
  };
  const selectItem = (itemId: string, listScroll?: number) => {
    if (selection && 'id' in selection && selection.id === itemId) {
      if (listScroll !== undefined) setSelection({ id: itemId, listScroll });
      return;
    }
    confirmDiscard(() => setSelection({ id: itemId, listScroll }), 'content');
  };

  return <div className="content-layout">
    <section className="ops-panel">
      <div className="ops-panel-title">
        <h2>{t('contentCatalog')}</h2>
        {list.data && <span className="ops-count">{t('contentCount', { n: list.data.total })}</span>}
      </div>
      <div className="content-filter-box">
        <label>{t('contentSearch')}<input ref={search} type="search" maxLength={100} value={query} placeholder={t('contentSearchHint')}
          onChange={(event) => { setQuery(event.target.value); setOffset(0); }} /></label>
        <div className="filters content-filters">
          <label>{t('contentKind')}<select value={kind} onChange={(event) => { setKind(event.target.value as typeof kind); setOffset(0); }}>
            <option value="">{t('contentAll')}</option>
            {AUTHORING_CONTENT_KINDS.map((value) => <option key={value} value={value}>{t(kindLabels[value])}</option>)}
          </select></label>
          <label>{t('contentStatus')}<select ref={statusFilter} value={status} onChange={(event) => { setStatus(event.target.value as typeof status); setOffset(0); }}>
            <option value="">{t('contentAll')}</option>
            {ContentStatusSchema.options.map((value) => <option key={value} value={value}>{t(statusLabels[value])}</option>)}
          </select></label>
          <label>{t('contentOrigin')}<select value={origin} onChange={(event) => { setOrigin(event.target.value as typeof origin); setOffset(0); }}>
            <option value="">{t('contentAll')}</option>
            {ContentOriginSchema.options.map((value) => <option key={value} value={value}>{originLabel(t, value)}</option>)}
          </select></label>
        </div>
      </div>
      {!list.data && !list.error && <p role="status">{t('loading')}</p>}
      {list.error !== undefined && <div className="error" role="alert">
        <p>{contentError(t, list.error)}</p>
        <Button type="button" variant="secondary" onClick={() => setReload(reload + 1)}>{t('retry')}</Button>
      </div>}
      {list.data && <>{list.data.items.length === 0 ? <ContentEmpty scene="library" title={t('contentEmpty')} hint={t('contentEmptyHint')} /> :
        <ul className="items content-cards">{list.data.items.map((item) => <li key={item.id}>
          <button ref={item.id === id ? selectedCard : undefined} type="button" className="item" aria-current={item.id === id}
            onClick={() => selectItem(item.id, window.scrollY)}>
            <span className="ops-event-mark" aria-hidden="true"><OpsGlyph name="book" /></span>
            <span className="content-card-copy"><span className="excerpt">{item.label}</span>
              <span className="small muted">{item.id} · {t(kindLabels[item.kind])}</span>
            </span>
            <span className={`badge ${statusClass(item.status)}`}>{t(statusLabels[item.status])}</span>
          </button>
        </li>)}</ul>}
        {(offset > 0 || list.data.total > PAGE_SIZE) && <div className="row between content-actions">
          <Button type="button" variant="secondary" disabled={offset === 0} onClick={() => setOffset(offset - PAGE_SIZE)}>{t('contentPrevious')}</Button>
          <Button type="button" variant="secondary" disabled={offset + PAGE_SIZE >= list.data.total} onClick={() => setOffset(offset + PAGE_SIZE)}>{t('contentNext')}</Button>
        </div>}
      </>}
    </section>
    <section className="ops-panel content-detail" ref={detailPanel} tabIndex={id ? -1 : undefined}
      aria-label={id ? t('contentDetail') : undefined}>
      {id && <button ref={returnButton} type="button" className="linklike content-return" onClick={returnToList}>
        <span aria-hidden="true">←</span> {t('contentBackToList')}
      </button>}
      <label className="content-create">{t('contentNew')}
        <select value={selection && 'newKind' in selection ? selection.newKind : ''} onChange={(event) => {
          const nextKind = event.target.value as AuthoringContentKind;
          if (!nextKind) return;
          if (selection && 'newKind' in selection && selection.newKind === nextKind) return;
          confirmDiscard(() => setSelection({ newKind: nextKind }), 'content');
        }}>
          <option value="" disabled>{t('contentPickKind')}</option>
          {creatableKinds.map((value) => <option key={value} value={value}>{t(kindLabels[value])}</option>)}
        </select>
      </label>
      {selection && 'newKind' in selection && (selection.newKind === 'media'
        ? canEditContent(roles) && <MediaPicker api={api} onSaved={created} />
        : <ItemEditor key={selection.newKind} api={api} roles={roles} kind={selection.newKind} unsavedScope="content"
            onSaved={created} onOpenItem={(targetId) => selectItem(targetId)} />)}
      {id && detail.data && <ItemEditor key={id} api={api} roles={roles} kind={detail.data.current.kind} detail={detail.data}
        unsavedScope="content"
        title={list.data?.items.find((item) => item.id === id)?.label}
        onSaved={() => setReload((n) => n + 1)}
        onRemoved={() => setReload((n) => n + 1)} />}
      {id && !detail.data && !detail.error && <p role="status">{t('loading')}</p>}
      {id && detail.error !== undefined && <div className="error" role="alert">
        <p>{contentError(t, detail.error)}</p>
        <Button type="button" variant="secondary" onClick={detail.retry}>{t('retry')}</Button>
      </div>}
      {!selection && <ContentEmpty scene="library" title={t('contentAwaitSelection')} hint={t('contentChooseItem')} />}
    </section>
  </div>;
}
