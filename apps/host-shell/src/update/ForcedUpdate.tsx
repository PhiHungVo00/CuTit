import { useEffect, useState } from 'react';
import type { ApkCard } from './channel';
import { InstallPermission, UpdateAction, UpdateDialog, UpdateProgress } from './UpdateDialog';
import { updateMessages, type UpdateErrorKey } from './updateI18n';

const STALL_MS = 15_000;

export interface ForcedUpdateProps {
  onUpdate: () => void;
  errorKey?: UpdateErrorKey | null;
  percent?: number | null;
  applying?: boolean;
  card?: ApkCard | null;
}

/** Bản bắt buộc không có "Để sau"; giữ hành động dự phòng và xử lý tải đứng ở 0%. */
export function ForcedUpdate({ onUpdate, errorKey, percent = null, applying = false, card }: ForcedUpdateProps) {
  const t = updateMessages.useT();
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    setStalled(false);
    if (percent !== 0) return;
    const id = setTimeout(() => setStalled(true), STALL_MS);
    return () => clearTimeout(id);
  }, [percent]);

  const allow = card?.kind === 'allow' ? card : null;
  const downloading = percent === null ? null : t('downloading', { percent });
  const webApplying = !allow && percent === null && applying ? t('webApplying') : null;
  return (
    <UpdateDialog
      required
      stage={allow ? 'allow' : downloading ? 'downloading' : webApplying ? 'applying' : 'forced'}
      title={t(allow ? 'apkAllowTitle' : 'forcedTitle')}
      description={allow ? <InstallPermission /> : <p>{downloading ?? webApplying ?? t('forcedBody')}</p>}
      actions={
        <>
          {card?.kind === 'failed' && card.openPage && (
            <UpdateAction secondary label={t('apkOpenPage')} run={card.openPage} />
          )}
          <UpdateAction
            disabled={(percent !== null && !stalled) || !!webApplying}
            label={t(allow ? 'apkAllowAction' : 'forcedAction')}
            run={allow ? allow.openSettings : onUpdate}
          />
        </>
      }
    >
      {percent !== null ? (
        <UpdateProgress percent={percent} label={downloading!} />
      ) : webApplying ? (
        <progress className="mt-2 w-full" role="progressbar" aria-label={webApplying} style={{ accentColor: 'var(--ct-accent)' }} />
      ) : null}
      {card?.kind === 'failed' && <p role="alert" className="text-danger">{t('apkFailed')}</p>}
      {errorKey && <p role="alert" className="text-danger">{t(errorKey)}</p>}
    </UpdateDialog>
  );
}

export default ForcedUpdate;
