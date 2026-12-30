/**
 * Màn Trợ giúp & góp ý (`/tro-giup`) — dựng theo web `HelpRoute.tsx`
 * (`apps/host-shell/src/screens/ho-so/HelpRoute.tsx`, `packages/ui/src/cu/cu-settings.css`)
 * và ảnh mẫu `_ref/08-tro-giup.png`.
 */
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppPageText } from '../content/useAppPageText';
import { helpMessages } from '../i18n/help';
import { theme } from '../theme';
import { CuIcon, type CuIconId } from '../ui/CuIcon';
import { MoreBackButton, MoreIcon, MoreZoneHeader } from './MoreParts';
import type { SubRouteProps } from './index';

interface HelpRowItem {
  key: 'guide' | 'replay' | 'feedback' | 'status' | 'terms';
  icon: CuIconId;
  route: string;
}

const HELP_ROWS: readonly HelpRowItem[] = [
  { key: 'guide', icon: 'book', route: '/huong-dan?fromHelp=1' },
  { key: 'replay', icon: 'repeat', route: '/?learnerTour=1' },
  { key: 'feedback', icon: 'chat', route: '/gop-y' },
  { key: 'status', icon: 'repeat', route: '/tinh-trang' },
  { key: 'terms', icon: 'book', route: '/dieu-khoan' },
];

export function HelpSubScreen({ onBack, open }: SubRouteProps) {
  const t = useAppPageText('page-help', helpMessages.useT());
  return (
    <ScrollView
      testID="help-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <MoreZoneHeader
        zone="passport"
        eyebrow={t('eyebrow')}
        title={t('title')}
        marginBottom={12}
      />

      <View style={styles.backWrap}>
        <MoreBackButton
          testID="help-back"
          label={t('back')}
          withArrowIcon
          onPress={onBack}
        />
      </View>

      <View style={styles.card}>
        {HELP_ROWS.map((row, idx) => {
          const isLast = idx === HELP_ROWS.length - 1;
          const label = t(row.key);
          return (
            <Pressable
              key={row.key}
              testID={`help-row-${row.key}`}
              accessibilityRole="button"
              accessibilityLabel={label}
              onPress={() => open(row.route)}
              style={({ pressed }) => [
                styles.row,
                isLast && styles.rowLast,
                pressed && styles.rowPressed,
              ]}
            >
              <View style={styles.rowIcon}>
                <CuIcon id={row.icon} size={25} />
              </View>
              <Text style={styles.rowTitle}>{label}</Text>
              <View style={styles.arrowWrap} pointerEvents="none">
                <MoreIcon
                  id="arrow-right"
                  size={18}
                  color={theme.colors.inkMuted}
                />
              </View>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  content: {
    paddingHorizontal: 13,
    paddingTop: 14,
    paddingBottom: 24,
  },
  backWrap: {
    marginBottom: 13,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 13,
    paddingVertical: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 57,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  rowPressed: {
    backgroundColor: theme.colors.surface2,
  },
  rowIcon: {
    width: 25,
    height: 25,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rowTitle: {
    flex: 1,
    minWidth: 0,
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  arrowWrap: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
