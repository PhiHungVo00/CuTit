import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useUiLanguage } from '../i18n';
import { usePcmRecorder } from '../record/usePcmRecorder';
import { theme } from '../theme';

const STATE_LABELS: Record<'idle' | 'recording' | 'done' | 'error', { vi: string; en: string }> = {
  idle: { vi: 'Sẵn sàng ghi âm', en: 'Ready to record' },
  recording: { vi: 'Đang ghi âm…', en: 'Recording…' },
  done: { vi: 'Đã ghi xong', en: 'Recording complete' },
  error: { vi: 'Ghi âm thất bại', en: 'Recording failed' },
};

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB (${bytes} B)`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB (${bytes} B)`;
  }
  return `${bytes} B`;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value > 1 ? 1 : value;
}

export function RecordScreen() {
  const lang = useUiLanguage();
  const en = lang === 'en';
  const { state, result, error, start, stop } = usePcmRecorder({ discardAfterUse: true });
  const isRecording = state === 'recording';

  const handleToggle = () => {
    const action = isRecording ? stop : start;
    action().catch(() => {});
  };

  const rows: { label: string; value: string; isPath?: boolean }[] = result
    ? [
        {
          label: en ? 'Duration' : 'Thời lượng',
          value: `${(result.durationMs / 1000).toFixed(2)} s (${result.durationMs} ms)`,
        },
        { label: en ? 'Sample rate' : 'Tần số mẫu', value: `${result.sampleRate} Hz` },
        { label: en ? 'Channels' : 'Số kênh', value: `${result.channels}` },
        { label: en ? 'Bits/sample' : 'Bit/mẫu', value: `${result.bitsPerSample} bit` },
        { label: en ? 'Size' : 'Dung lượng', value: formatBytes(result.bytes) },
        { label: 'RMS', value: result.rms.toFixed(4) },
        { label: 'Peak', value: result.peak.toFixed(4) },
        { label: en ? 'Path' : 'Đường dẫn', value: result.path, isPath: true },
      ]
    : [];

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.controlArea}>
        <Text
          style={[
            styles.stateLabel,
            isRecording && styles.stateLabelRecording,
            state === 'error' && styles.stateLabelError,
          ]}
        >
          {STATE_LABELS[state][lang]}
        </Text>

        <View
          style={[
            styles.buttonRing,
            isRecording ? styles.buttonRingRecording : styles.buttonRingIdle,
          ]}
        >
          <Pressable
            testID="record-toggle"
            accessibilityRole="button"
            accessibilityLabel={isRecording ? (en ? 'Stop recording' : 'Dừng ghi âm') : (en ? 'Start recording' : 'Bắt đầu ghi âm')}
            onPress={handleToggle}
            style={({ pressed }) => [
              styles.recordButton,
              isRecording ? styles.recordButtonStop : styles.recordButtonStart,
              pressed && styles.recordButtonPressed,
            ]}
          >
            <View
              style={isRecording ? styles.stopGlyph : styles.startGlyph}
              accessible={false}
            />
            <Text style={styles.recordButtonText}>
              {isRecording ? (en ? 'Stop' : 'Dừng') : state === 'done' ? (en ? 'Record again' : 'Ghi lại') : (en ? 'Record' : 'Ghi âm')}
            </Text>
          </Pressable>
        </View>
      </View>

      {error ? (
        <View accessibilityRole="alert" style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {result ? (
        <View testID="record-result" style={styles.resultCard}>
          <Text style={styles.resultTitle}>{en ? 'Recording details' : 'Thông số bản ghi'}</Text>

          <View style={styles.meterGroup}>
            <View style={styles.meterRow}>
              <Text style={styles.meterLabel}>RMS</Text>
              <View style={styles.meterTrack}>
                <View
                  style={[
                    styles.meterFillRms,
                    { width: `${Math.round(clampUnit(result.rms) * 100)}%` },
                  ]}
                />
              </View>
            </View>
            <View style={styles.meterRow}>
              <Text style={styles.meterLabel}>Peak</Text>
              <View style={styles.meterTrack}>
                <View
                  style={[
                    styles.meterFillPeak,
                    { width: `${Math.round(clampUnit(result.peak) * 100)}%` },
                  ]}
                />
              </View>
            </View>
          </View>

          <View style={styles.table}>
            {rows.map((row, index) => (
              <View
                key={row.label}
                style={[styles.row, index > 0 && styles.rowBorder]}
              >
                <Text style={styles.rowLabel}>{row.label}</Text>
                <Text
                  selectable
                  numberOfLines={row.isPath ? 2 : 1}
                  ellipsizeMode={row.isPath ? 'middle' : 'tail'}
                  style={[styles.rowValue, row.isPath && styles.rowValuePath]}
                >
                  {row.value}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ) : (
        <Text style={styles.emptyText}>{en ? 'No recordings yet.' : 'Chưa có bản ghi nào.'}</Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  content: {
    padding: theme.spacing.lg,
    gap: theme.spacing.xl,
  },
  controlArea: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.lg,
    paddingVertical: theme.spacing.lg,
  },
  stateLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.inkSoft,
  },
  stateLabelRecording: {
    color: theme.colors.danger,
  },
  stateLabelError: {
    color: theme.colors.dangerInk,
  },
  buttonRing: {
    width: 156,
    height: 156,
    borderRadius: theme.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonRingIdle: {
    backgroundColor: theme.colors.accentSoft,
  },
  buttonRingRecording: {
    backgroundColor: theme.colors.dangerSoft,
  },
  recordButton: {
    width: 128,
    height: 128,
    borderRadius: theme.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    borderBottomWidth: 4,
  },
  recordButtonStart: {
    backgroundColor: theme.colors.accent,
    borderBottomColor: theme.colors.btnEdge,
  },
  recordButtonStop: {
    backgroundColor: theme.colors.danger,
    borderBottomColor: theme.colors.dangerInk,
  },
  recordButtonPressed: {
    transform: [{ scale: 0.96 }],
  },
  startGlyph: {
    width: 24,
    height: 24,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.accentInk,
  },
  stopGlyph: {
    width: 22,
    height: 22,
    borderRadius: 5,
    backgroundColor: theme.colors.accentInk,
  },
  recordButtonText: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.accentInk,
  },
  errorBox: {
    backgroundColor: theme.colors.dangerSoft,
    borderWidth: 1,
    borderColor: theme.colors.danger,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  errorText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: theme.colors.dangerInk,
  },
  resultCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  resultTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.heading,
  },
  meterGroup: {
    gap: theme.spacing.sm,
  },
  meterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  meterLabel: {
    width: 40,
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.inkMuted,
  },
  meterTrack: {
    flex: 1,
    height: 8,
    backgroundColor: theme.colors.sunken,
    borderRadius: theme.radius.pill,
    overflow: 'hidden',
  },
  meterFillRms: {
    height: '100%',
    backgroundColor: theme.colors.accent,
    borderRadius: theme.radius.pill,
  },
  meterFillPeak: {
    height: '100%',
    backgroundColor: theme.colors.gold,
    borderRadius: theme.radius.pill,
  },
  table: {
    gap: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
  },
  rowLabel: {
    fontSize: 14,
    color: theme.colors.inkMuted,
    flexShrink: 0,
  },
  rowValue: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.ink,
    textAlign: 'right',
  },
  rowValuePath: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.inkSoft,
  },
  emptyText: {
    textAlign: 'center',
    fontSize: 14,
    color: theme.colors.inkMuted,
  },
});
