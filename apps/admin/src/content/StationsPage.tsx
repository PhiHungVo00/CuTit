import { useId, useState, type FormEvent } from 'react';
import { Button } from '@vietlearning/ui';
import type { StationCreated, StationEntry } from '@vietlearning/contracts/api/content-station';
import { useI18n } from '../i18n';
import { CaseDialog, CopyButton } from '../ops';
import { contentError, type StationsApi } from './api';
import { ContentEmpty } from './ContentArtwork';
import { useContentRequest } from './useContentRequest';

/**
 * Trang Trạm (chỉ owner thấy): cấp mã trạm dựng âm thanh và thu hồi khi cần.
 * Mã gốc chỉ hiện MỘT LẦN ngay sau khi tạo — máy chủ chỉ lưu băm nên không xem lại được;
 * mất mã thì thu hồi trạm đó và cấp mã mới.
 */
export function StationsPage({ api }: { api: StationsApi }) {
  const { lang, t } = useI18n();
  const dialogTitle = useId();
  const nameId = useId();
  const [name, setName] = useState('');
  const [working, setWorking] = useState(false);
  const [created, setCreated] = useState<StationCreated>();
  const [createdNotice, setCreatedNotice] = useState<string>();
  const [revokedNotice, setRevokedNotice] = useState<string>();
  const [failure, setFailure] = useState<unknown>();
  const [revoking, setRevoking] = useState<StationEntry>();
  const list = useContentRequest(api.list, [api]);
  const date = new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en', { dateStyle: 'medium', timeStyle: 'short' });

  async function create(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || working) return;
    setWorking(true);
    setFailure(undefined);
    setCreatedNotice(undefined);
    try {
      const made = await api.create(trimmed);
      setCreated(made);
      setCreatedNotice(made.name);
      setName('');
    } catch (error) {
      setFailure(error);
    } finally {
      list.retry();
      setWorking(false);
    }
  }

  async function confirmRevoke() {
    if (!revoking || working) return;
    setWorking(true);
    setFailure(undefined);
    setRevokedNotice(undefined);
    try {
      const done = await api.revoke(revoking.id);
      setRevokedNotice(done.name);
      setRevoking(undefined);
    } catch (error) {
      setFailure(error);
    } finally {
      list.retry();
      setWorking(false);
    }
  }

  return <>
    {working && <p role="status" className="release-feedback">{t('stationWorking')}</p>}
    {createdNotice && <p role="status" className="release-feedback">{t('stationCreated', { name: createdNotice })}</p>}
    {revokedNotice && <p role="status" className="release-feedback">{t('stationRevokedDone', { name: revokedNotice })}</p>}
    {failure !== undefined && <p role="alert" className="error release-feedback">{contentError(t, failure)}</p>}
    <div className="content-layout">
      <section className="ops-panel">
        <div className="ops-panel-title"><h2>{t('stationCreateTitle')}</h2></div>
        <p className="small muted">{t('stationCreateHint')}</p>
        <form onSubmit={(event) => void create(event)}>
          <label htmlFor={nameId}>{t('stationName')}</label>
          <input id={nameId} value={name} maxLength={80} autoComplete="off"
            onChange={(event) => setName(event.target.value)} />
          <div className="content-actions">
            <Button type="submit" size="lg" disabled={!name.trim() || working}>{t('stationCreate')}</Button>
          </div>
        </form>
        {created && <div className="station-token">
          <p><strong>{t('stationTokenOnceTitle')}</strong></p>
          <p>{t('stationTokenOnceHint')}</p>
          <code>{created.token}</code>
          <CopyButton text={created.token} label={t('stationTokenCopy')} />
        </div>}
      </section>
      <section className="ops-panel">
        <div className="ops-panel-title"><h2>{t('stationListTitle')}</h2></div>
        <RequestStatus request={list} />
        {list.data?.items.length === 0 && <ContentEmpty scene="library" title={t('stationEmpty')} hint={t('stationEmptyHint')} />}
        {!!list.data?.items.length && <ol className="content-order">
          {list.data.items.map((station) => <li className="content-order-row station-row" key={station.id}>
            <div className="content-card-copy">
              <div className="row gap">
                <strong>{station.name}</strong>
                {station.revokedAt
                  ? <span className="badge st-warn">{t('stationRevoked')}</span>
                  : <span className="ops-count">{t('stationActive')}</span>}
              </div>
              {station.revokedAt
                ? <span className="small muted">{t('stationRevokedAt')}: <time dateTime={station.revokedAt}>{date.format(new Date(station.revokedAt))}</time></span>
                : station.lastUsedAt
                  ? <span className="small muted">{t('stationLastUsed')}: <time dateTime={station.lastUsedAt}>{date.format(new Date(station.lastUsedAt))}</time></span>
                  : <span className="small muted">{t('stationNeverUsed')}</span>}
              <span className="small muted">{t('stationCreatedAt')}: <time dateTime={station.createdAt}>{date.format(new Date(station.createdAt))}</time></span>
            </div>
            {!station.revokedAt && <Button type="button" variant="secondary" disabled={working}
              aria-label={t('stationRevokeLabel', { name: station.name })}
              onClick={() => setRevoking(station)}>{t('stationRevoke')}</Button>}
          </li>)}
        </ol>}
      </section>
    </div>
    <CaseDialog open={!!revoking} onClose={() => setRevoking(undefined)} labelledBy={dialogTitle} className="release-confirm">
      <h2 id={dialogTitle}>{revoking && t('stationRevokeTitle', { name: revoking.name })}</h2>
      <p>{t('stationRevokeHint')}</p>
      <div className="row gap content-actions">
        <Button type="button" variant="secondary" onClick={() => setRevoking(undefined)}>{t('releaseCancel')}</Button>
        <Button type="button" onClick={() => void confirmRevoke()}>{t('stationRevokeConfirm')}</Button>
      </div>
    </CaseDialog>
  </>;
}

function RequestStatus({ request }: { request: { data?: unknown; error?: unknown; retry: () => void } }) {
  const { t } = useI18n();
  if (request.error !== undefined) return <div role="alert" className="error">
    <p>{contentError(t, request.error)}</p>
    <Button type="button" variant="secondary" onClick={request.retry}>{t('retry')}</Button>
  </div>;
  return request.data ? null : <p role="status">{t('loading')}</p>;
}
