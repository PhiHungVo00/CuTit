import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import type { ApkCard } from './scheduler';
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

export function UpdatePrompt({
  kind,
  version,
  notes,
  percent = 0,
  errorKey,
  card,
  onPrimary,
  onLater,
}: UpdatePromptProps) {
  const t = updateMessages.useT();
  const lang = useUiLanguage();
  const stage = card?.kind ?? kind;
  const [minimized, setMinimized] = useState('');
  let title: string;
  let primary = onPrimary;
  let label: string | undefined;
  let secondary = null;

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
    if (card.openPage) {
      secondary = <UpdateAction secondary label={t('apkOpenPage')} run={card.openPage} />;
    }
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

  const dismiss = card?.kind !== 'metered' && onLater ? onLater : () => setMinimized(stage);
  if (minimized && minimized !== stage) setMinimized('');
  if (minimized === stage) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => setMinimized('')}
        style={styles.minimized}
      >
        <Text style={styles.minimizedText}>{title}</Text>
      </Pressable>
    );
  }

  const note = notes?.[lang === 'en' ? 'en' : 'vi'];
  const showLater =
    (onLater && card?.kind !== 'metered') ||
    kind === 'ready' ||
    kind === 'downloading' ||
    kind === 'applying';

  return (
    <UpdateDialog
      stage={stage}
      title={title}
      dismiss={dismiss}
      description={
        card?.kind === 'allow' ? (
          <InstallPermission />
        ) : kind === 'soft' ? (
          <>
            {version ? <Text style={styles.version}>{version}</Text> : null}
            <Text style={styles.body} numberOfLines={2}>
              {note || t('softBody')}
            </Text>
          </>
        ) : kind === 'applying' ? (
          <Text style={styles.body}>{t('webApplyingBody')}</Text>
        ) : undefined
      }
      actions={
        <>
          {showLater ? (
            <UpdateAction testID="update-later-btn" secondary label={t('softLater')} run={dismiss} />
          ) : null}
          {secondary}
          {primary && label ? (
            <UpdateAction testID="update-primary-btn" label={label} run={primary} />
          ) : null}
        </>
      }
    >
      {kind === 'downloading' ? <UpdateProgress percent={percent} label={title} /> : null}
      {kind === 'applying' ? <UpdateBusy label={title} /> : null}
    </UpdateDialog>
  );
}

/** Dải nhỏ khi offline + cần cập nhật: không chặn, bài đã tải vẫn học được. */
export function ForcedOfflineBanner({ topInset = 0 }: { topInset?: number }) {
  const t = updateMessages.useT();
  return (
    <View
      testID="update-offline-banner"
      accessibilityLiveRegion="polite"
      style={[styles.offlineBanner, { paddingTop: topInset + 6 }]}
    >
      <Text style={styles.offlineText}>{t('forcedOffline')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  version: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.ink,
    textAlign: 'center',
    marginBottom: 2,
  },
  body: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.inkSoft,
    textAlign: 'center',
  },
  minimized: {
    position: 'absolute',
    right: 16,
    bottom: 88,
    zIndex: 45,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    justifyContent: 'center',
  },
  minimizedText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.ink,
  },
  offlineBanner: {
    backgroundColor: '#fdf1cf',
    borderBottomColor: '#e9b949',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingBottom: 6,
  },
  offlineText: {
    fontFamily: theme.fonts.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
    color: '#6b4208',
    textAlign: 'center',
  },
});

export default UpdatePrompt;
