import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { accountMessages } from '../i18n/account';
import { theme } from '../theme';

export const authColors = {
  panelEdge: '#afc2b5',
  layer: '#e4e8d6',
  headerInk: '#3f514a',
};
export const fonts = {
  display: 'Baloo2_800ExtraBold',
  sans: 'BeVietnamPro_400Regular',
  sansBold: 'BeVietnamPro_700Bold',
  sansHeavy: 'BeVietnamPro_800ExtraBold',
};

export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <View style={styles.cardEdge}>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

export function AuthButton({
  label,
  onPress,
  testID,
  accessibilityLabel,
  primary,
  selected,
  disabled,
  compact,
}: {
  label: string;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
  primary?: boolean;
  selected?: boolean;
  disabled?: boolean;
  compact?: boolean;
}) {
  const isTab = selected !== undefined;
  return (
    <Pressable
      testID={testID}
      accessibilityRole={isTab ? 'tab' : 'button'}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        isTab && styles.tab,
        compact && styles.compact,
        selected && styles.selected,
        primary && styles.primary,
        disabled && styles.disabled,
        pressed && !primary && styles.quietPressed,
        pressed && primary && styles.primaryPressed,
      ]}
    >
      {selected ? (
        <View pointerEvents="none" style={styles.selectedFace} />
      ) : null}
      <Text
        style={[
          styles.buttonText,
          primary && styles.primaryText,
          disabled && primary && styles.disabledText,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

type FieldProps = TextInputProps & {
  label: string;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
  hint?: string;
  tone?: 'error' | 'success';
  error?: string;
  trailing?: ReactNode;
};

export function AuthField({
  label,
  inputRef,
  hint,
  tone,
  error,
  trailing,
  ...props
}: FieldProps) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          underlineColorAndroid="transparent"
          {...props}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[
            styles.input,
            focused && styles.inputFocus,
            error && styles.inputInvalid,
          ]}
        />
        {trailing}
      </View>
      {!error && hint ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[
            styles.hint,
            tone === 'error' && styles.errorText,
            tone === 'success' && styles.successText,
          ]}
        >
          {tone === 'success' ? '✓ ' : ''}
          {hint}
        </Text>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={[styles.hint, styles.errorText]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function AuthPasswordField({
  suggestion,
  ...props
}: FieldProps & { suggestion?: () => void }) {
  const t = accountMessages.useT();
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.field}>
      <AuthField
        {...props}
        secureTextEntry={!shown}
        maxLength={128}
        trailing={
          <AuthButton
            compact
            label={t(shown ? 'hideWord' : 'showWord')}
            accessibilityLabel={t(shown ? 'hidePassword' : 'showPassword')}
            onPress={() => setShown(!shown)}
          />
        }
      />
      {suggestion ? (
        <View style={styles.suggest}>
          <AuthButton
            label={t('suggestPassword')}
            disabled={props.editable === false}
            onPress={() => {
              suggestion();
              setShown(true);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

export function AuthMessage({
  children,
  error,
  style,
}: {
  children: string;
  error?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.message, error && styles.errorMessage, style]}>
      <Text
        accessibilityRole={error ? 'alert' : undefined}
        accessibilityLiveRegion="polite"
        style={[styles.body, error && styles.errorText]}
      >
        {children}
      </Text>
    </View>
  );
}

export const authStyles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  stack: { gap: 12 },
  caption: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
});

const styles = StyleSheet.create({
  cardEdge: {
    backgroundColor: authColors.layer,
    borderRadius: 20,
    paddingBottom: 3,
  },
  card: {
    borderWidth: 1,
    borderColor: authColors.panelEdge,
    borderRadius: 20,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    paddingTop: 13,
    paddingBottom: 16,
    gap: 12,
  },
  button: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 14,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  tab: { flex: 1, minHeight: 46 },
  compact: { minWidth: 56, paddingHorizontal: 12 },
  selected: {
    backgroundColor: theme.colors.accentText,
    borderColor: theme.colors.accentText,
  },
  selectedFace: {
    ...StyleSheet.absoluteFill,
    bottom: 3,
    borderRadius: 13,
    backgroundColor: theme.colors.surface2,
  },
  primary: {
    minHeight: 46,
    backgroundColor: theme.colors.accent,
    borderColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
  },
  primaryPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  buttonText: {
    fontFamily: fonts.display,
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  primaryText: { fontSize: 16, lineHeight: 20, color: theme.colors.accentInk },
  quietPressed: { backgroundColor: theme.colors.surface2 },
  disabled: {
    backgroundColor: theme.colors.line,
    borderColor: theme.colors.line,
    boxShadow: 'none',
  },
  disabledText: { color: theme.colors.inkMuted },
  field: { gap: 4 },
  row: { flexDirection: 'row', gap: 8 },
  label: {
    fontFamily: fonts.sansBold,
    fontSize: 15,
    lineHeight: 23,
    includeFontPadding: false,
    color: theme.colors.inkSoft,
  },
  input: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 14,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 13,
    paddingVertical: 8,
    fontFamily: fonts.sans,
    fontSize: 16,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  inputFocus: { borderColor: theme.colors.accentText },
  inputInvalid: {
    borderColor: theme.colors.dangerInk,
    backgroundColor: theme.colors.dangerSoft,
  },
  hint: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  successText: { color: theme.colors.accent },
  errorText: { color: theme.colors.dangerInk, fontFamily: fonts.sansBold },
  suggest: { alignSelf: 'flex-start' },
  body: {
    fontFamily: fonts.sans,
    fontSize: 15,
    lineHeight: 23,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  message: {
    backgroundColor: theme.colors.surface2,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
  },
  errorMessage: { backgroundColor: theme.colors.dangerSoft },
});
