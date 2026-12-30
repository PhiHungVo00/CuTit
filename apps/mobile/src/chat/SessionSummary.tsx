import { Pressable, StyleSheet, Text, View } from 'react-native';
import { conversationMessages } from '../i18n/tools';
import { addCard, useLearningState } from '../lesson/learningStore';
import { theme } from '../theme';
import type { SummaryItem } from './summaryItems';

const add = (item: SummaryItem) =>
  addCard({ itemRef: item.key, front: item.front, back: item.back, source: 'conversation' });

/** Lỗi hay gặp + từ mới của buổi nói: chạm một lần thành thẻ ôn tập. Khớp `SessionSummary.tsx` của web. */
export function SessionSummary({ items }: { items: SummaryItem[] }) {
  const t = conversationMessages.useT();
  const srs = useLearningState().srs ?? {};
  const pending = items.filter(item => !srs[item.key]);
  if (items.length === 0) return <Text style={styles.body}>{t('nothingToReview')}</Text>;

  const group = (kind: SummaryItem['kind'], title: 'mistakes' | 'newWordsTitle') => {
    const list = items.filter(item => item.kind === kind);
    if (list.length === 0) return null;
    return (
      <View style={styles.group}>
        <Text accessibilityRole="header" style={styles.heading}>{t(title, { n: list.length })}</Text>
        {list.map(item => {
          const added = Boolean(srs[item.key]);
          return (
            <View key={item.key} style={styles.row}>
              <Text style={styles.body}>
                <Text style={styles.front}>{item.front}</Text>
                <Text style={styles.back}> · {item.back}</Text>
              </Text>
              <Pressable
                testID={`summary-add-${item.key}`}
                accessibilityRole="button"
                accessibilityLabel={added ? `${item.front}: ${t('added')}` : `${t('addToReview')}: ${item.front}`}
                accessibilityState={{ disabled: added }}
                disabled={added}
                onPress={() => add(item)}
                style={[styles.button, added && styles.disabled]}
              >
                <Text style={styles.buttonText}>{t(added ? 'added' : 'addToReview')}</Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <View style={styles.wrap}>
      {group('mistake', 'mistakes')}
      {group('word', 'newWordsTitle')}
      {pending.length > 1 && (
        <Pressable testID="summary-add-all" accessibilityRole="button" onPress={() => pending.forEach(add)} style={[styles.button, styles.all]}>
          <Text style={styles.buttonText}>{t('addAll', { n: pending.length })}</Text>
        </Pressable>
      )}
      <Text style={styles.hint}>{t('srsHint')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', gap: 12 },
  group: { gap: 8 },
  heading: { fontFamily: theme.fonts.display, fontSize: 18, color: theme.colors.ink },
  row: { gap: 8, borderRadius: 12, padding: 12, backgroundColor: theme.colors.surface2 },
  body: { fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 22, color: theme.colors.inkSoft },
  front: { fontFamily: theme.fonts.bodyBold, color: theme.colors.ink },
  back: { color: theme.colors.inkSoft },
  button: {
    alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', borderRadius: 12, borderWidth: 1,
    borderColor: theme.colors.lineStrong, paddingHorizontal: 14, backgroundColor: theme.colors.surface,
  },
  all: { alignSelf: 'stretch', alignItems: 'center' },
  disabled: { opacity: 0.55 },
  buttonText: { fontFamily: theme.fonts.display, fontSize: 15, color: theme.colors.ink },
  hint: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.inkMuted },
});
