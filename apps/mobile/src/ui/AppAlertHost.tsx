import { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUiLanguage } from '../i18n';
import { useReduceMotion } from '../more/deviceSettings';
import { theme } from '../theme';
import { setAlertPresenter, type AppAlertRequest } from './appAlert';
import { CuIcon } from './CuIcon';

/** Hộp thoại chung của app, số đo theo `packages/ui/src/components/MediaConsent.tsx`. */
export function AppAlertHost({ open }: { open: (route: string) => void }) {
  const [queue, setQueue] = useState<AppAlertRequest[]>([]);
  // iOS không mở được hộp thứ hai khi màn chụp ảnh đang là Modal nên giữ hộp của hệ thống.
  useEffect(() => Platform.OS === 'android'
    ? setAlertPresenter(request => setQueue(current => [...current, request]))
    : undefined, []);
  const request = queue[0];
  if (!request) return null;
  return <AppAlertDialog request={request} close={() => setQueue(current => current.filter(item => item !== request))} open={open} />;
}

function AppAlertDialog({ request, close, open }: { request: AppAlertRequest; close: () => void; open: (route: string) => void }) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const lang = useUiLanguage();
  const [expanded, setExpanded] = useState(false);
  const { title, message, options } = request;
  const buttons = request.buttons?.length ? request.buttons : [{ text: lang === 'en' ? 'Got it' : 'Đã hiểu' }];
  const cancel = buttons.find(button => button.style === 'cancel');
  const dismiss = () => {
    if (options?.cancelable === false) return;
    close();
    if (options?.onDismiss) options.onDismiss();
    else cancel?.onPress?.();
  };
  return <Modal visible transparent statusBarTranslucent navigationBarTranslucent
    animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={dismiss}>
    <View style={[styles.backdrop, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessible={false} />
      <View testID="app-alert" accessibilityViewIsModal style={styles.dialog}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <View style={styles.head}>
            {options?.lockIcon && <CuIcon name="lock" size={18} color={theme.colors.ink} />}
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          </View>
          {message ? <Text style={styles.text}>{message}</Text> : null}
          {options?.details && <>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded }} style={styles.more}
              onPress={() => setExpanded(value => !value)}>
              <Text style={styles.moreText}>{options.details.label} {expanded ? '▴' : '▾'}</Text>
            </Pressable>
            {expanded && <Text style={styles.text}>{options.details.text}</Text>}
          </>}
          {options?.link && <Pressable accessibilityRole="link" style={styles.more} onPress={() => {
            const { route } = options.link!;
            dismiss();
            open(route);
          }}>
            <Text style={[styles.moreText, styles.link]}>{options.link.label}</Text>
          </Pressable>}
        </ScrollView>
        <View style={styles.actions}>
          {buttons.map((button, index) => {
            const quiet = button.style === 'cancel' && buttons.length > 1;
            return <Pressable key={index} testID={quiet ? 'app-alert-cancel' : 'app-alert-ok'}
              accessibilityRole="button" accessibilityLabel={button.text}
              onPress={() => { close(); button.onPress?.(); }}
              style={({ pressed }) => [styles.button, quiet ? styles.quiet : styles.primary,
                pressed && (quiet ? styles.quietPressed : styles.primaryPressed)]}>
              <Text style={[styles.buttonText, !quiet && styles.primaryText]}>{button.text}</Text>
            </Pressable>;
          })}
        </View>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, backgroundColor: theme.colors.backdrop },
  dialog: {
    width: '100%', maxWidth: 420, maxHeight: '100%', padding: 16, gap: 8,
    borderWidth: 1, borderColor: theme.colors.lineStrong, borderRadius: 16, backgroundColor: theme.colors.canvas,
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 16, lineHeight: 23, color: theme.colors.ink },
  text: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 21, color: theme.colors.inkSoft },
  more: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  moreText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, lineHeight: 21, color: theme.colors.ink },
  link: { textDecorationLine: 'underline' },
  actions: { flexDirection: 'row', gap: 8, paddingTop: 4 },
  button: { flex: 1, minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  quiet: { borderWidth: 1, borderColor: theme.colors.line, backgroundColor: theme.colors.surface },
  quietPressed: { backgroundColor: theme.colors.surface2 },
  primary: { backgroundColor: theme.colors.accent, borderBottomWidth: 3, borderBottomColor: theme.colors.btnEdge },
  primaryPressed: { borderBottomWidth: 1, transform: [{ translateY: 1 }] },
  buttonText: { fontFamily: theme.fonts.bodyBold, fontSize: 15, lineHeight: 21, color: theme.colors.ink, textAlign: 'center' },
  primaryText: { color: theme.colors.accentInk },
});
