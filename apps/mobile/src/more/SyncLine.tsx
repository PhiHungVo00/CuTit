import { StyleSheet, Text } from 'react-native';
import { useUiLanguage } from '../i18n';
import { learnerFullMessages } from '../i18n/learner';
import { useSyncStatus } from '../sync/syncEngine';
import { theme } from '../theme';

/** Dòng trạng thái lưu / đồng bộ khớp `<SyncLine />` trên web. */
export function SyncLine() {
  const tl = learnerFullMessages.useT();
  const lang = useUiLanguage();
  const sync = useSyncStatus();
  const formattedTime = sync.lastSyncAt
    ? new Date(sync.lastSyncAt).toLocaleTimeString(lang === 'en' ? 'en-US' : 'vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;
  const text = sync.syncing
    ? tl('syncing')
    : sync.error
      ? tl('syncOffline')
      : sync.pending > 0
        ? tl('syncPending', { n: sync.pending })
        : formattedTime
          ? tl('syncDone', { time: formattedTime })
          : tl('syncNever');

  return (
    <Text accessibilityLiveRegion="polite" style={styles.note}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
});
