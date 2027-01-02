import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { spotlightMessages } from '../i18n/shell';
import { pagesMessages } from '../i18n/help';
import { theme } from '../theme';
import {
  AppKeyboardAvoidingScrollView,
  useRevealFocusedInput,
} from '../ui/AppKeyboardAvoidingView';
import { MoreBackButton, MoreZoneHeader, type MoreHeaderZone } from './MoreParts';

export function DetailPage({ title, eyebrow, subtitle, headerRight, back, onBack, children, zone = 'passport', hideBack = false, withArrowIcon = true, backTestID }: {
  title: string; eyebrow?: string; subtitle?: string; headerRight?: ReactNode; back?: string; onBack(): void; children: ReactNode; zone?: MoreHeaderZone; hideBack?: boolean; withArrowIcon?: boolean; backTestID?: string;
}) {
  const tp = pagesMessages.useT();
  const ts = spotlightMessages.useT();
  return <AppKeyboardAvoidingScrollView iosPadding={false} style={styles.screen} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <MoreZoneHeader zone={zone} eyebrow={eyebrow ?? tp('eyebrow')} title={title} subtitle={subtitle} right={headerRight} marginBottom={hideBack ? 12 : 2} />
    {!hideBack ? <MoreBackButton testID={backTestID} label={back ?? ts('back')} onPress={onBack} withArrowIcon={withArrowIcon} /> : null}
    {children}
  </AppKeyboardAvoidingScrollView>;
}
export function DetailCard({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}
export function DetailText({ children, title = false }: { children: ReactNode; title?: boolean }) {
  return <Text style={title ? styles.title : styles.text}>{children}</Text>;
}
export function DetailButton({ label, onPress, primary, disabled, selected, testID }: {
  label: string; onPress(): void; primary?: boolean; disabled?: boolean; selected?: boolean; testID?: string;
}) {
  return <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ disabled, selected }} disabled={disabled}
    onPress={onPress} style={[styles.button, selected && styles.selected, primary && styles.primary, disabled && styles.disabled]}>
    <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
  </Pressable>;
}
export function DetailField({ onFocus, ...props }: TextInputProps) {
  const revealFocusedInput = useRevealFocusedInput();
  return <TextInput {...props} placeholderTextColor={theme.colors.inkMuted}
    onFocus={event => {
      onFocus?.(event);
      revealFocusedInput();
    }}
    style={[styles.field, props.multiline && styles.multiline, props.style]} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.canvas },
  page: { paddingHorizontal: 13, paddingTop: 14, paddingBottom: 24, gap: 12 },
  card: { padding: 14, gap: 10, borderWidth: 1, borderColor: theme.colors.line, borderRadius: theme.radius.lg, backgroundColor: theme.colors.surface },
  title: { fontFamily: theme.fonts.display, color: theme.colors.heading, fontSize: 20 },
  text: { fontFamily: theme.fonts.body, color: theme.colors.ink, fontSize: 14, lineHeight: 22 },
  button: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1,
    borderColor: theme.colors.line, borderRadius: theme.radius.md, backgroundColor: theme.colors.surface },
  selected: { borderColor: theme.colors.accent, backgroundColor: theme.colors.zonePassport },
  primary: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent, boxShadow: `0 3px 0 ${theme.colors.btnEdge}` },
  disabled: { opacity: 0.55 },
  buttonText: { fontFamily: theme.fonts.display, color: theme.colors.ink, fontSize: 16 },
  primaryText: { color: theme.colors.accentInk },
  field: { minHeight: 46, padding: 10, borderWidth: 1, borderColor: theme.colors.line, borderRadius: theme.radius.md,
    fontFamily: theme.fonts.body, fontSize: 15, color: theme.colors.ink, backgroundColor: theme.colors.surface },
  multiline: { textAlignVertical: 'top', minHeight: 120 },
});
