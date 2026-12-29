import { Pressable, StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';
import { ChatIcon } from './ChatIcon';

/** Hai nút dưới câu của Cu Tít, khớp `ListenControls` ở `apps/mfe-conversation/src/listen.tsx`. */
export function ListenControls({ label, slowLabel, onListen }: {
  label: string;
  slowLabel: string;
  onListen(slow: boolean): void;
}) {
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        onPress={() => onListen(false)}
        style={({ pressed }) => [styles.button, styles.listen, pressed && styles.pressed]}
      >
        <ChatIcon name="loa" size={18} />
        <Text style={styles.listenText}>{label}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={slowLabel}
        onPress={() => onListen(true)}
        style={({ pressed }) => [styles.button, styles.slow, pressed && styles.pressed]}
      >
        <Text style={styles.slowText}>0.75×</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, alignSelf: 'flex-start' },
  button: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    backgroundColor: theme.colors.surface2,
  },
  listen: { gap: 8, paddingHorizontal: 20, borderRadius: 14, borderColor: theme.colors.lineStrong },
  slow: { minWidth: 44, paddingHorizontal: 12, borderRadius: 12, borderColor: theme.colors.line },
  pressed: { opacity: 0.8 },
  listenText: { fontFamily: theme.fonts.display, fontSize: 16, color: theme.colors.ink, includeFontPadding: false },
  slowText: { fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.ink, includeFontPadding: false },
});
