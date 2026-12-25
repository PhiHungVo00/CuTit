import { useState } from 'react';
import { useUiLanguage } from '@vietlearning/state';
import type { ApkCard } from './channel';
import { InstallPermission, UpdateAction, UpdateBusy, UpdateDialog, UpdateProgress } from './UpdateDialog';
import { updateMessages, type UpdateErrorKey } from './updateI18n';

export type PromptKind = 'soft' | 'downloading' | 'applying' | 'ready' | 'webReload' | 'error' | 'apk';

export interface UpdatePromptProps {
  kind: PromptKind;
  version?: string;
  notes?: { vi: string; en: string } | null;
  percent?: number;
  errorKey?: UpdateErrorKey | null;
  card?: ApkCard;
  onPrimary?: () => void;
  onLater?: () => void;
}

export function UpdatePrompt({ kind, version, notes, percent = 0, errorKey, card, onPrimary, onLater }: UpdatePromptProps) {
  const t = updateMessages.useT();
  const lang = useUiLanguage();
  const stage = card?.kind ?? kind;
  const [minimized, setMinimized] = useState('');
  let title: string, primary = onPrimary, label: string | undefined, secondary;
  if (card?.kind === 'ready') {
    title = t('apkReadyTitle', { version: card.version });
    primary = card.install;
    label = t('apkInstall');
  } else if (card?.kind === 'allow') {
    title = t('apkAllowTitle');
    primary = card.openSettings;
    label = t('apkAllowAction');
  } else if (card?.kind === 'metered') {
    title = t('apkMeteredAsk', { size: card.sizeMb });
    primary = card.downloadNow;
    label = t('apkMeteredYes');
    secondary = <UpdateAction secondary label={t('apkWaitWifi')} run={card.waitWifi} />;
  } else if (card?.kind === 'failed') {
    title = t('apkFailed');
    primary = card.retry;
    label = t('softUpdate');
    if (card.openPage) secondary = <UpdateAction secondary label={t('apkOpenPage')} run={card.openPage} />;
  } else if (kind === 'soft') {
    title = t('softTitle');
    label = t('softUpdate');
  } else if (kind === 'ready') {
    title = t('restartTitle');
    label = t('restartAction');
  } else if (kind === 'webReload') {
    title = t('webReloadTitle');
    label = t('webReloadAction');
  } else if (kind === 'applying') {
    title = t('webApplying');
  } else if (kind === 'error' && errorKey === 'webNotReady') {
    title = t('webNotReady');
    label = t('softUpdate');
  } else {
    title = kind === 'downloading' ? t('downloading', { percent }) : t(errorKey ?? 'openStoreFailed');
  }

  // Tải đang chạy / Play đang chờ khởi động không có thao tác hủy ở engine.
  // Cho thu gọn và mở lại trạng thái, không hủy tiến trình hay làm mất nút cài đặt.
  const dismiss = card?.kind !== 'metered' && onLater ? onLater : () => setMinimized(stage);
  if (minimized && minimized !== stage) setMinimized('');
  if (minimized === stage) return (
    <button className="btn" style={{ position: 'fixed', right: 16, bottom: 88, zIndex: 45 }} onClick={() => setMinimized('')}>{title}</button>
  );

  const note = notes?.[lang === 'en' ? 'en' : 'vi'];
  return (
    <UpdateDialog
      stage={stage}
      title={title}
      dismiss={dismiss}
      description={card?.kind === 'allow' ? <InstallPermission /> : kind === 'soft' ? (
        <>
          {version && <p><strong>{version}</strong></p>}
          <p className="line-clamp-2">{note || t('softBody')}</p>
        </>
      ) : kind === 'applying' ? <p>{t('webApplyingBody')}</p> : undefined}
      actions={
        <>
          {((onLater && card?.kind !== 'metered') || kind === 'ready' || kind === 'downloading' || kind === 'applying') && <UpdateAction secondary label={t('softLater')} run={dismiss} />}
          {secondary}
          {primary && label && <UpdateAction label={label} run={primary} />}
        </>
      }
    >
      {kind === 'downloading' && <UpdateProgress percent={percent} label={title} />}
      {kind === 'applying' && <UpdateBusy label={title} />}
    </UpdateDialog>
  );
}

export default UpdatePrompt;

/** Dải nhỏ khi offline + cần cập nhật: không chặn, bài đã tải vẫn học được */
export function ForcedOfflineBanner() {
  const t = updateMessages.useT();
  return <div className="offline-banner" role="status">{t('forcedOffline')}</div>;
}
