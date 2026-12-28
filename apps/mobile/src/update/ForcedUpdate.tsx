import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { theme } from '../theme';
import type { ApkCard } from './scheduler';
import { InstallPermission, UpdateAction, UpdateBusy, UpdateDialog, UpdateProgress } from './UpdateDialog';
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
export function ForcedUpdate({
  onUpdate,
  errorKey,
  percent = null,
  applying = false,
  card,
}: ForcedUpdateProps) {
  const t = updateMessages.useT();
  const [stalled, setStalled] = useState(false);

  useEffect(() => {
    setStalled(false);
    if (percent !== 0) return;
    const id = setTimeout(() => setStalled(true), STALL_MS);
    return () => clearTimeout(id);
  }, [percent]);

  const allow = card?.kind === 'allow' ? card : null;
  const metered = card?.kind === 'metered' ? card : null;
  const ready = card?.kind === 'ready' ? card : null;
  const downloading = percent === null ? null : t('downloading', { percent });
  const webApplying = !allow && percent === null && applying ? t('webApplying') : null;

  return (
    <UpdateDialog
      required
      stage={allow ? 'allow' : metered ? 'metered' : ready ? 'ready' : downloading ? 'downloading' : webApplying ? 'applying' : 'forced'}
      title={allow ? t('apkAllowTitle') : metered ? t('apkMeteredAsk', { size: metered.sizeMb }) : ready ? t('apkReadyTitle', { version: ready.version }) : t('forcedTitle')}
      description={
        allow ? (
          <InstallPermission />
        ) : (
          <Text style={styles.body}>{downloading ?? webApplying ?? t('forcedBody')}</Text>
        )
      }
      actions={
        <>
          {metered ? <UpdateAction secondary label={t('apkWaitWifi')} run={metered.waitWifi} /> : null}
          {card?.kind === 'failed' && card.openPage ? (
            <UpdateAction secondary label={t('apkOpenPage')} run={card.openPage} />
          ) : null}
          <UpdateAction
            testID="update-forced-btn"
            disabled={(percent !== null && !stalled) || Boolean(webApplying)}
            label={t(allow ? 'apkAllowAction' : metered ? 'apkMeteredYes' : ready ? 'apkInstall' : 'forcedAction')}
            run={allow ? allow.openSettings : metered ? metered.downloadNow : ready ? ready.install : card?.kind === 'failed' ? card.retry : onUpdate}
          />
        </>
      }
    >
      {percent !== null ? (
        <UpdateProgress percent={percent} label={downloading!} />
      ) : webApplying ? (
        <UpdateBusy label={webApplying} />
      ) : null}
      {card?.kind === 'failed' ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {t('apkFailed')}
        </Text>
      ) : null}
      {errorKey ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {t(errorKey)}
        </Text>
      ) : null}
    </UpdateDialog>
  );
}

const styles = StyleSheet.create({
  body: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.inkSoft,
    textAlign: 'center',
  },
  error: {
    marginTop: 10,
    fontFamily: theme.fonts.bodyMedium,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.dangerInk,
    textAlign: 'center',
  },
});

export default ForcedUpdate;
