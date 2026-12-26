/**
 * Khung trống cho các tab chưa dựng xong: chỉ hiện đầu trang đúng màu vùng
 * và tiêu đề như bản web (`CuFrame` trong `packages/ui/src/cu/CuFrame.tsx`).
 */
import { StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';

export interface PlaceholderTabProps {
  eyebrow: string;
  title: string;
  zoneColor: string;
}

export function PlaceholderTab({
  eyebrow,
  title,
  zoneColor,
}: PlaceholderTabProps) {
  return (
    <View style={styles.screen}>
      <View style={styles.headShadow}>
        <View style={[styles.head, { backgroundColor: zoneColor }]}>
          <View style={styles.eyebrowRow}>
            <View style={styles.eyebrowMark} />
            <Text style={styles.eyebrowText}>{eyebrow.toUpperCase()}</Text>
          </View>
          <Text style={styles.title}>{title}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
    paddingHorizontal: 13,
    paddingTop: 14,
  },
  headShadow: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 2,
  },
  head: {
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 5,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
  },
  eyebrowMark: {
    width: 6,
    height: 6,
    borderRadius: 2,
    backgroundColor: theme.colors.headerInk,
    transform: [{ rotate: '17deg' }],
  },
  eyebrowText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 9.5,
    lineHeight: 13,
    letterSpacing: 0.7,
    color: theme.colors.headerInk,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 33,
    letterSpacing: -0.3,
    color: theme.colors.ink,
  },
});
