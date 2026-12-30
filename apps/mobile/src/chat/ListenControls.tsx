import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { defineMessages } from '../i18n';
import { theme } from '../theme';
import { ChatIcon } from './ChatIcon';

// Chuỗi riêng của trạng thái thất bại nút Nghe, khớp apps/mfe-conversation/src/listen.tsx.
const listenMessages = defineMessages(
  {
    failure: 'Chưa phát được âm thanh.',
    hint: 'Hãy kiểm tra giọng tiếng Việt trên thiết bị hoặc thử lại.',
  },
  {
    failure: 'Could not play audio.',
    hint: 'Check Vietnamese voices on your device or try again.',
  },
);

/** Hai nút dưới câu của Cu Tít, khớp `ListenControls` ở `apps/mfe-conversation/src/listen.tsx`. */
export function ListenControls({ label, slowLabel, onListen }: {
  label: string;
  slowLabel: string;
  onListen(slow: boolean): Promise<boolean | void> | boolean | void;
}) {
  const feedback = listenMessages.useT();
  const [failed, setFailed] = useState(false);
  const attempt = useRef(0);

  useEffect(() => () => { attempt.current++; }, []);

  const play = async (slow: boolean) => {
    const current = ++attempt.current;
    setFailed(false);
    try {
      const ok = await onListen(slow);
      if (attempt.current === current && ok === false) setFailed(true);
    } catch {
      if (attempt.current === current) setFailed(true);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          onPress={() => void play(false)}
          style={({ pressed }) => [styles.button, styles.listen, pressed && styles.pressed]}
        >
          <ChatIcon name="loa" size={18} />
          <Text style={styles.listenText}>{label}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={slowLabel}
          onPress={() => void play(true)}
          style={({ pressed }) => [styles.button, styles.slow, pressed && styles.pressed]}
        >
          <Text style={styles.slowText}>0.75×</Text>
        </Pressable>
      </View>
      {failed ? (
        <View accessibilityLiveRegion="polite" style={styles.error}>
          <Text style={styles.errorText}>{feedback('failure')}</Text>
          <Text style={styles.errorText}>{feedback('hint')}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8, alignSelf: 'flex-start' },
  row: { flexDirection: 'row', gap: 8, alignSelf: 'flex-start' },
  error: { gap: 2 },
  errorText: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 18, color: theme.colors.dangerInk },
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
