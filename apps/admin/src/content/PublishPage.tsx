import { useId, useState } from 'react';
import { Button } from '@vietlearning/ui';
import type { ReleasePreview } from '@vietlearning/contracts/api';
import { useI18n } from '../i18n';
import { CaseDialog, OpsGlyph } from '../ops';
import { contentError, type ReleaseApi } from './api';
import { ContentEmpty } from './ContentArtwork';
import { useContentRequest } from './useContentRequest';

const errorLabels = {
  broken_ref: 'releaseBrokenRef',
  schema: 'releaseSchema',
  orphan_unit: 'releaseOrphan',
  unknown_exercise_type: 'releaseUnknownExercise',
  missing_file: 'releaseMissingFile',
  placement_pool_too_small: 'releasePlacementPoolTooSmall',
} as const;

type Action = { kind: 'publish' } | { kind: 'rollback'; version: number };

export function PublishPage({ api, canRollback, openItem }: {
  api: ReleaseApi; canRollback: boolean; openItem: (id: string) => void;
}) {
  const { lang, t } = useI18n();
  const dialogTitle = useId();
  const [action, setAction] = useState<Action>();
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState<{ version: number; from?: number }>();
  const [failure, setFailure] = useState<{ error: unknown }>();
  const preview = useContentRequest(api.preview, [api]);
  const history = useContentRequest(api.history, [api]);
  const date = new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en', { dateStyle: 'medium', timeStyle: 'short' });
  const blocked = !preview.data || preview.data.errors.length > 0;
  const hidePublish = Boolean(preview.data?.appPagesChanged && !canRollback);
  const restoreVersion = action?.kind === 'rollback' ? action.version : undefined;

  async function confirm() {
    if (!action || working || (action.kind === 'publish' ? (blocked || hidePublish) : !canRollback)) return;
    setAction(undefined);
    setWorking(true);
    setNotice(undefined);
    setFailure(undefined);
    try {
      const result = action.kind === 'publish' ? await api.publish() : await api.rollback(action.version);
      setNotice({ version: result.version, from: action.kind === 'rollback' ? action.version : undefined });
    } catch (error) {
      setFailure({ error });
    } finally {
      preview.retry();
      history.retry();
      setWorking(false);
    }
  }

  return <>
    {working && <p role="status" className="release-feedback">{t('releaseWorking')}</p>}
    {notice && <p role="status" className="release-feedback">{notice.from === undefined
      ? t('releasePublished', { n: notice.version })
      : t('releaseRestored', { n: notice.version, from: notice.from })}</p>}
    {failure && <p role="alert" className="error release-feedback">{contentError(t, failure.error)}</p>}
    <div className="content-layout release-layout">
      <section className="ops-panel">
        <div className="ops-panel-title"><h2>{t('releaseChanges')}</h2></div>
        <RequestStatus request={preview} />
        {preview.data && <ReleaseChanges preview={preview.data} openItem={openItem} />}
        {!hidePublish && <div className="content-actions">
          <Button type="button" size="lg" disabled={blocked || working} onClick={() => setAction({ kind: 'publish' })}>
            {t('releasePublish')}
          </Button>
        </div>}
      </section>
      <section className="ops-panel">
        <div className="ops-panel-title"><h2>{t('releaseHistory')}</h2></div>
        <RequestStatus request={history} />
        {history.data?.items.length === 0 && <ContentEmpty scene="library" title={t('releaseNoHistory')} hint={t('releaseNoHistoryHint')} />}
        {!!history.data?.items.length && <ol className="content-order release-history">
          {history.data.items.map((item, index) => <li className="content-order-row" key={item.version}>
            <div className="content-card-copy">
              <div className="row gap">
                <strong>{t('releaseVersion', { n: item.version })}</strong>
                {index === 0 && <span className="ops-count">{t('releaseActive')}</span>}
              </div>
              <time className="small muted" dateTime={item.publishedAt}>{date.format(new Date(item.publishedAt))}</time>
              {item.publishedByShort && <span className="small muted">{t('releaseBy', { id: item.publishedByShort })}</span>}
              {item.rolledBackFrom !== null && <span className="small">{t('releaseRestoredFrom', { n: item.rolledBackFrom })}</span>}
            </div>
            {canRollback && index > 0 && <Button type="button" variant="secondary" disabled={working}
              aria-label={t('releaseRollbackLabel', { n: item.version })}
              onClick={() => setAction({ kind: 'rollback', version: item.version })}>{t('releaseRollback')}</Button>}
          </li>)}
        </ol>}
      </section>
    </div>
    <CaseDialog open={!!action} onClose={() => setAction(undefined)} labelledBy={dialogTitle} className="release-confirm">
      <h2 id={dialogTitle}>{restoreVersion === undefined ? t('releasePublishTitle') : t('releaseRollbackTitle', { n: restoreVersion })}</h2>
      <p>{t(restoreVersion === undefined ? 'releasePublishHint' : 'releaseRollbackHint')}</p>
      <div className="row gap content-actions">
        <Button type="button" variant="secondary" onClick={() => setAction(undefined)}>{t('releaseCancel')}</Button>
        <Button type="button" onClick={() => void confirm()}>{t(restoreVersion === undefined ? 'releasePublish' : 'releaseConfirmRollback')}</Button>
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

function ReleaseChanges({ preview, openItem }: { preview: ReleasePreview; openItem: (id: string) => void }) {
  const { t } = useI18n();
  const { changedUnits, added, deprecated, excluded, errors, sharedChanged } = preview;
  const groups = [
    { title: 'releaseChangedUnits', items: changedUnits },
    { title: 'releaseAdded', items: added },
    { title: 'releaseDeprecated', items: deprecated },
  ] as const;
  return <>
    {errors.length > 0 && <div className="release-blockers">
      <h3>{t('releaseBlocked')}</h3>
      <ul className="content-order">
        {errors.map(({ to, reason, itemId, label, minimum }, index) => <li className="content-order-row" key={index}>
          <div className="content-card-copy">
            <strong>{label ?? itemId ?? t('releaseAffectedItem')}</strong>
            <span className="small">{t(errorLabels[reason], { id: to, level: to, minimum: minimum ?? 0 })}</span>
          </div>
          {itemId && <Button type="button" variant="secondary" onClick={() => openItem(itemId)}>
            {t('releaseOpenItem', { name: label ?? itemId })}
          </Button>}
        </li>)}
      </ul>
    </div>}
    {groups.map(({ title, items }) => items.length > 0 && <details className="release-change-group" key={title} open={items.length <= 5}>
      <summary><strong>{t(title)}</strong> <span className="ops-count">{items.length}</span></summary>
      <ul className="content-order">{items.map((item) => <li className="content-order-row" key={item.id}>
        <OpsGlyph name={title === 'releaseChangedUnits' ? 'book' : title === 'releaseAdded' ? 'check' : 'stamp'} />
        <span>{item.label}</span>
      </li>)}</ul>
    </details>)}
    {sharedChanged && <p className="small muted">{t('releaseShared')}</p>}
    {excluded.length > 0 && <details className="release-change-group" open={excluded.length <= 5}>
      <summary><strong>{t('releaseExcluded')}</strong> <span className="ops-count">{excluded.length}</span></summary>
      <p className="small muted">{t('releaseExcludedHint')}</p>
      <ul className="content-order">{excluded.map((item, index) =>
        <li className="content-order-row" key={index}>{item.label}</li>)}</ul>
    </details>}
    {!errors.length && !excluded.length && !sharedChanged && groups.every(({ items }) => !items.length) &&
      <ContentEmpty scene="lessons" title={t('releaseNothing')} hint={t('releaseNothingHint')} />}
  </>;
}
