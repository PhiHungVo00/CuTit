import { useContext, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { ICON_PATHS } from '../../../../packages/ui/src/icons/paths';
import { getRoleplayScenarios } from '../../../../packages/content/src/scenarios/scenarios';
import { conversationMessages } from '../i18n/tools';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import type { HistoryThread } from './historyStore';

type Props = {
  rows: HistoryThread[];
  status: 'loading' | 'ready' | 'error';
  disabled: boolean;
  reduceMotion: boolean;
  onClose(): void;
  onNew(): void;
  onOpen(row: HistoryThread): void;
  onDelete(id?: string): Promise<void>;
  onRetry(): void;
};
function Glyph({ kind }: { kind: 'close' | 'chat' | 'trash' }) {
  const paths = kind === 'close' ? ['M6 6l12 12M18 6L6 18'] : kind === 'chat'
    ? ['M5 4h14a2 2 0 012 2v10a2 2 0 01-2 2H9l-5 3v-5a2 2 0 01-1-2V6a2 2 0 012-2z'] : ICON_PATHS['thung-rac'];
  return <Svg width={20} height={20} viewBox="0 0 24 24">{paths.map(d =>
    <Path key={d} d={d} fill="none" stroke={kind === 'chat' ? '#FFFDF4' : '#40544A'} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
  )}</Svg>;
}

/** Lịch sử toàn màn như web, với dữ liệu chữ thực trong kho riêng trên thiết bị. */
export function ChatHistoryScreen({ rows, status, disabled, reduceMotion, onClose, onNew, onOpen, onDelete, onRetry }: Props) {
  const t = conversationMessages.useT();
  const en = useUiLanguage() === 'en';
  const insets = useContext(SafeAreaInsetsContext);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const locked = disabled || deleting;
  const label = (row: HistoryThread) => {
    const scenario = row.scenarioId && getRoleplayScenarios().find(s => s.id === row.scenarioId);
    return row.scenarioId ? t('practiceScenario', { name: scenario ? (en ? scenario.titleEn : scenario.title) : row.scenarioId }) : row.title || t('untitledChat');
  };
  const remove = async (id?: string) => {
    if (locked) return;
    setDeleting(true);
    setConfirming(false);
    try {
      await onDelete(id);
    } finally {
      setDeleting(false);
    }
  };
  return <Modal animationType={reduceMotion ? 'none' : 'slide'} presentationStyle="fullScreen" onRequestClose={onClose}>
    <View style={[styles.screen, { paddingTop: 16 + (insets?.top ?? 0), paddingBottom: 24 + (insets?.bottom ?? 0) }]} accessibilityViewIsModal testID="chat-history-fullscreen">
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>{t('historyTitle')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('historyClose')} onPress={onClose} style={styles.iconButton}><Glyph kind="close" /></Pressable>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('newChat')} accessibilityState={{ disabled: locked }} disabled={locked} onPress={onNew} style={[styles.primary, locked && styles.disabled]}>
          <Glyph kind="chat" /><Text style={styles.primaryText}>{t('newChat')}</Text>
        </Pressable>
        <Text style={styles.note}>{t('historyLocalOnly')} {en ? 'Sign-out that clears device data also removes this history.' : 'Đăng xuất và xóa dữ liệu trên máy cũng sẽ xóa lịch sử này.'}</Text>
        {status === 'loading' ? <Text style={styles.body} accessibilityLiveRegion="polite">{en ? 'Loading chat history…' : 'Đang tải lịch sử trò chuyện…'}</Text>
          : status === 'error' ? <View style={styles.error}>
            <Text style={styles.body} accessibilityLiveRegion="polite">{en ? 'Could not read or save history on this device.' : 'Không đọc hoặc lưu được lịch sử trên máy này.'}</Text>
            <Pressable accessibilityRole="button" onPress={onRetry} style={styles.secondary}><Text style={styles.secondaryText}>{en ? 'Try again' : 'Thử lại'}</Text></Pressable>
          </View> : rows.length === 0 ? <Text style={styles.body}>{t('historyEmpty')}</Text> : null}
        {rows.map(row => <View key={row.id} style={styles.row}>
          <Pressable accessibilityRole="button" accessibilityLabel={label(row)} accessibilityState={{ disabled: locked }} disabled={locked} style={styles.open} onPress={() => onOpen(row)}>
            <Text numberOfLines={1} style={styles.rowText}>{label(row)}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('deleteChat') + ': ' + label(row)} accessibilityState={{ disabled: locked }} disabled={locked} style={styles.delete} onPress={() => void remove(row.id)}><Glyph kind="trash" /></Pressable>
        </View>)}
        {rows.length > 0 && (confirming ? <View accessibilityRole="alert" accessibilityLabel={t('deleteAllChats')} style={styles.confirm}>
          <Text style={styles.dangerText}>{t('confirmDeleteAll')}</Text>
          <View style={styles.confirmActions}>
            <Pressable accessibilityRole="button" onPress={() => setConfirming(false)} style={[styles.secondary, styles.fill]}><Text style={styles.secondaryText}>{t('confirmNo')}</Text></Pressable>
            <Pressable accessibilityRole="button" disabled={locked} onPress={() => void remove()} style={[styles.danger, styles.fill]}><Text style={styles.primaryText}>{t('confirmYes')}</Text></Pressable>
          </View>
        </View> : <Pressable accessibilityRole="button" accessibilityState={{ disabled: locked }} disabled={locked} onPress={() => setConfirming(true)} style={styles.secondary}>
          <Text style={styles.secondaryText}>{t('deleteAllChats')}</Text>
        </Pressable>)}
      </ScrollView>
    </View>
  </Modal>;
}

const line = '#DDE3D9', surface = '#FFFEFD', ink = '#29372F';
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.canvas, paddingHorizontal: 16 },
  scroll: { flex: 1 },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontFamily: theme.fonts.display, color: '#244837', fontSize: 24, lineHeight: 29, includeFontPadding: false },
  iconButton: { width: 44, height: 44, borderRadius: 12, backgroundColor: surface, borderWidth: 1, borderColor: line, alignItems: 'center', justifyContent: 'center' },
  primary: { minHeight: 50, borderRadius: 14, backgroundColor: '#245E49', borderBottomWidth: 3, borderBottomColor: '#174938', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  primaryText: { fontFamily: theme.fonts.bodyExtraBold, color: '#FFFDF4', fontSize: 14, textAlign: 'center', includeFontPadding: false },
  disabled: { opacity: .5 },
  note: { fontFamily: theme.fonts.body, color: '#54645B', fontSize: 12, lineHeight: 17, includeFontPadding: false },
  body: { fontFamily: theme.fonts.body, color: '#40544A', fontSize: 15, lineHeight: 22, includeFontPadding: false },
  error: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: line, backgroundColor: surface, padding: 4, gap: 8, borderRadius: 12 },
  open: { flex: 1, minWidth: 0, minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 },
  rowText: { fontFamily: theme.fonts.bodyBold, color: ink, fontSize: 16, includeFontPadding: false },
  delete: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  secondary: { backgroundColor: surface, borderWidth: 1, borderColor: line, borderRadius: 12, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  secondaryText: { fontFamily: theme.fonts.bodyBold, color: ink, fontSize: 14, includeFontPadding: false },
  confirm: { padding: 12, borderRadius: 12, backgroundColor: '#FBEDE6', gap: 8 },
  dangerText: { fontFamily: theme.fonts.body, fontSize: 15, color: '#783D32', includeFontPadding: false },
  confirmActions: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
  danger: { backgroundColor: '#783D32', minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
