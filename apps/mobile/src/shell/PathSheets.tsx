/**
 * Hộp thoại của màn Học khớp web: danh sách chương (`ChapterList` trong `PathInfo.tsx`)
 * và hỏi khi học trước bài (`EarlyLessonDialog.tsx`). Số đo lấy từ `path.css` và style trong `PathInfo.tsx`.
 */
import { useRef, type ComponentRef, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { pathFullMessages } from '../i18n/lesson';
import { useReduceMotion } from '../more/deviceSettings';
import { theme } from '../theme';
import { AppKeyboardAvoidingView } from '../ui/AppKeyboardAvoidingView';
import { CuIcon } from '../ui/CuIcon';

/** `.ct-early` (hỏi nhanh, giữa màn) và `.ct-info-sheet` (có nút Đóng, bám đáy). */
export function PathDialog({ title, description, dismissLabel, onClose, onBack = onClose, children, testID }: {
  title: string;
  description?: string;
  dismissLabel?: string;
  onClose(): void;
  /** Nút quay lại của máy; bỏ trống thì đóng bảng. */
  onBack?(): void;
  children: ReactNode;
  testID?: string;
}) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const sheet = Boolean(dismissLabel);
  return (
    <Modal visible transparent animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={onBack}>
      <AppKeyboardAvoidingView iosPadding={false} style={[
        styles.backdrop,
        { paddingTop: 16 + insets.top, paddingBottom: (sheet ? 8 : 16) + insets.bottom },
        sheet && styles.backdropSheet,
      ]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <View testID={testID} accessibilityViewIsModal style={styles.dialog}>
          <View style={[styles.header, sheet && styles.headerSheet]}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            {dismissLabel ? (
              <Pressable accessibilityRole="button" accessibilityLabel={dismissLabel} onPress={onClose}
                style={({ pressed }) => [styles.quiet, pressed && styles.quietPressed]}>
                <Text style={styles.quietText}>{dismissLabel}</Text>
              </Pressable>
            ) : null}
          </View>
          {description ? <Text style={styles.description}>{description}</Text> : null}
          {children}
        </View>
      </AppKeyboardAvoidingView>
    </Modal>
  );
}

export function EarlyLessonDialog({ title, onClose, onStart }: { title: string; onClose(): void; onStart(): void }) {
  const t = pathFullMessages.useT();
  return (
    <PathDialog testID="early-lesson" title={t('studyEarly')} description={title} onClose={onClose}>
      <View style={styles.actions}>
        <Pressable testID="early-lesson-later" accessibilityRole="button" accessibilityLabel={t('studyLater')} onPress={onClose}
          style={({ pressed }) => [styles.quiet, pressed && styles.quietPressed]}>
          <Text style={styles.quietText}>{t('studyLater')}</Text>
        </Pressable>
        <Pressable testID="early-lesson-start" accessibilityRole="button" accessibilityLabel={t('studyAnyway')} onPress={onStart}>
          {({ pressed }) => (
            <View style={styles.ctaEdge}>
              <View style={[styles.cta, pressed && styles.ctaPressed]}>
                <Text style={styles.ctaText}>{t('studyAnyway')}</Text>
              </View>
            </View>
          )}
        </Pressable>
      </View>
    </PathDialog>
  );
}

export interface ChapterRow {
  id: string;
  name: string;
  intro: boolean;
  done: number;
  total: number;
  passed: boolean;
}

export function ChapterSheet({ rows, currentId, viewedId, onSelect, onClose }: {
  rows: readonly ChapterRow[];
  currentId?: string;
  viewedId: string;
  onSelect(id: string): void;
  onClose(): void;
}) {
  const t = pathFullMessages.useT();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const area = useRef(0);
  const content = useRef(0);
  const groupTop = useRef<Record<string, number>>({});
  const viewedRow = useRef<{ group: string; y: number; height: number } | undefined>(undefined);
  const placed = useRef(false);
  // Như web: mở bảng là thấy ngay chương đang xem.
  const reveal = () => {
    const row = viewedRow.current;
    if (placed.current || !row || !area.current || !content.current || groupTop.current[row.group] === undefined) return;
    placed.current = true;
    const bottom = groupTop.current[row.group] + row.y + row.height + 8;
    if (bottom > area.current) scroll.current?.scrollTo({ y: Math.min(bottom - area.current, content.current - area.current), animated: false });
  };

  const highlighted = (row: ChapterRow) => row.id === currentId || row.id === viewedId;
  const group = (key: string, list: readonly ChapterRow[], top = 0) => (
    <View style={{ marginTop: top }} onLayout={event => { groupTop.current[key] = event.nativeEvent.layout.y; reveal(); }}>
      {list.map((row, index) => {
        const number = rows.indexOf(row) + 1;
        const isDone = row.passed || (row.total > 0 && row.done >= row.total);
        const isCurrent = row.id === currentId;
        const isViewed = row.id === viewedId;
        const focused = isCurrent || isViewed;
        const next = list[index + 1];
        const progress = row.passed ? t('unitPassed') : `${row.done} / ${row.total} ${t('stepsWord')}`;
        const pct = row.passed ? 100 : row.total > 0 ? Math.min(100, Math.round((row.done / row.total) * 100)) : 0;
        return (
          <Pressable
            key={row.id}
            testID={`home-chapter-${row.id}`}
            accessibilityRole="button"
            accessibilityState={{ selected: isViewed }}
            accessibilityLabel={[row.name, t('chapterNumber', { n: number }), isCurrent ? t('currentChapter') : '', progress].filter(Boolean).join(', ')}
            onPress={() => onSelect(row.id)}
            onLayout={isViewed ? event => {
              const { y, height } = event.nativeEvent.layout;
              viewedRow.current = { group: key, y, height };
              reveal();
            } : undefined}
            style={[
              styles.row,
              !focused && next && !highlighted(next) && styles.rowDivider,
              focused && styles.rowFocused,
              isViewed && styles.rowViewed,
              isCurrent && styles.rowCurrent,
            ]}
          >
            <View style={[styles.badge, isCurrent && styles.badgeCurrent, isDone && styles.badgeDone]}>
              <Text style={[styles.badgeText, isCurrent && styles.badgeTextCurrent, isDone && styles.badgeTextDone]}>{number}</Text>
              {isDone ? <View style={styles.check}><CuIcon id="checkmark" size={10} color={theme.colors.accentText} /></View> : null}
            </View>
            <View style={styles.body}>
              <View style={styles.line}>
                <Text numberOfLines={1} style={[styles.chapter, isCurrent && styles.chapterCurrent]}>{t('chapterNumber', { n: number })}</Text>
                {isCurrent ? <Text style={styles.pill}>{t('currentChapter')}</Text> : null}
              </View>
              <Text style={styles.name}>{row.name}</Text>
              <View style={[styles.line, styles.progressLine]}>
                <View style={[styles.meter, isCurrent && styles.meterCurrent]}>
                  <View style={[styles.meterFill, { width: `${pct}%` }]} />
                </View>
                <Text style={[styles.progress, row.passed && styles.progressPassed]}>{progress}</Text>
              </View>
            </View>
          </Pressable>
        );
      })}
    </View>
  );

  const intro = rows.filter(row => row.intro);
  const rest = rows.filter(row => !row.intro);
  return (
    <PathDialog testID="home-chapters-sheet" title={t('chapters')} dismissLabel={t('closeInfo')} onClose={onClose}>
      <ScrollView
        ref={scroll}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        onLayout={event => { area.current = event.nativeEvent.layout.height; reveal(); }}
        onContentSizeChange={(_, height) => { content.current = height; reveal(); }}
      >
        {intro.length > 0 ? <Text style={styles.groupTitle}>{t('introTitle').toUpperCase()}</Text> : null}
        {intro.length > 0 ? group('intro', intro) : null}
        {rest.length > 0 ? group('rest', rest, intro.length > 0 ? 8 : 0) : null}
      </ScrollView>
    </PathDialog>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: theme.colors.backdrop, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  backdropSheet: { justifyContent: 'flex-end' },
  dialog: {
    width: '100%', maxWidth: 360, maxHeight: '100%', padding: 16, overflow: 'hidden',
    backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.line, borderRadius: theme.radius.md,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 8 },
  headerSheet: {
    alignItems: 'center', marginHorizontal: -16, paddingHorizontal: 16, paddingBottom: 8,
    borderBottomWidth: 1, borderBottomColor: theme.colors.line,
  },
  title: { flexShrink: 1, fontFamily: theme.fonts.display, fontSize: 23, lineHeight: 30, color: theme.colors.ink },
  description: { fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 23, color: theme.colors.ink, marginBottom: 16 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  quiet: {
    minWidth: 44, minHeight: 48, paddingHorizontal: 11, paddingVertical: 7, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: theme.colors.line, borderRadius: theme.radius.md,
  },
  quietPressed: { backgroundColor: theme.colors.surface2 },
  quietText: { fontFamily: theme.fonts.display, fontSize: 14, lineHeight: 18, color: theme.colors.ink },
  ctaEdge: { backgroundColor: theme.colors.btnEdge, borderRadius: theme.radius.md, paddingBottom: 3 },
  cta: { minHeight: 46, paddingHorizontal: 18, paddingVertical: 10, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.md, backgroundColor: theme.colors.accent },
  ctaPressed: { transform: [{ translateY: 2 }] },
  ctaText: { fontFamily: theme.fonts.display, fontSize: 17, lineHeight: 21, color: theme.colors.accentInk },
  list: { flexShrink: 1 },
  listContent: { paddingBottom: 4 },
  groupTitle: { fontFamily: theme.fonts.display, fontSize: 12, lineHeight: 16, letterSpacing: 1, color: theme.colors.inkMuted, marginBottom: 4 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 8, paddingVertical: 3,
    borderWidth: 1.5, borderColor: 'transparent',
  },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: theme.colors.line },
  rowFocused: { borderRadius: theme.radius.md, marginVertical: 3 },
  rowViewed: { borderStyle: 'dashed', borderColor: theme.colors.bookRim, backgroundColor: theme.colors.canvas },
  rowCurrent: { borderStyle: 'solid', borderColor: theme.colors.accentText, backgroundColor: theme.colors.surface2 },
  badge: {
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    backgroundColor: theme.colors.canvas, borderWidth: 1, borderColor: theme.colors.line,
  },
  badgeCurrent: { backgroundColor: theme.colors.surface, borderWidth: 2, borderColor: theme.colors.accentText },
  badgeDone: { backgroundColor: theme.colors.accentText, borderWidth: 1.5, borderColor: theme.colors.accentText },
  badgeText: { fontFamily: theme.fonts.display, fontSize: 15, lineHeight: 20, color: theme.colors.inkMuted, includeFontPadding: false },
  badgeTextCurrent: { color: theme.colors.accentText },
  badgeTextDone: { color: theme.colors.accentInk },
  check: {
    position: 'absolute', right: -5, bottom: -5, width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center',
    backgroundColor: theme.colors.surface, borderWidth: 1.5, borderColor: theme.colors.accentText,
  },
  body: { flex: 1, minWidth: 0, gap: 1 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chapter: { flex: 1, minWidth: 0, fontFamily: theme.fonts.bodySemiBold, fontSize: 12, lineHeight: 16, color: theme.colors.inkMuted },
  chapterCurrent: { fontFamily: theme.fonts.bodyBold, color: theme.colors.accentText },
  pill: {
    paddingHorizontal: 7, paddingVertical: 1, borderRadius: theme.radius.chip, overflow: 'hidden',
    backgroundColor: theme.colors.accentText, color: theme.colors.accentInk, fontFamily: theme.fonts.bodyExtraBold, fontSize: 12, lineHeight: 16,
  },
  name: { fontFamily: theme.fonts.display, fontSize: 15, lineHeight: 19, color: theme.colors.ink },
  progressLine: { marginTop: 1 },
  meter: { flex: 1, minWidth: 28, height: 6, borderRadius: 20, overflow: 'hidden', backgroundColor: theme.colors.line },
  meterCurrent: { backgroundColor: theme.colors.bookRim },
  meterFill: { height: '100%', borderRadius: 20, backgroundColor: theme.colors.accentText },
  progress: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, lineHeight: 15, color: theme.colors.inkMuted },
  progressPassed: { fontFamily: theme.fonts.bodyExtraBold, color: theme.colors.accentText },
});
