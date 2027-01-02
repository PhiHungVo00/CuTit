/**
 * Thành phần dùng chung khớp giao diện & CSS web (`cu-base.css`, `cu-settings.css`,
 * `cu-social.css`, `cu-start.css`) cho các màn con.
 */
import { useMemo, useRef, type ComponentRef, type ReactNode } from 'react';
import {
  Image,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { theme } from '../theme';
import { useRevealFocusedInput } from '../ui/AppKeyboardAvoidingView';
import { CuIcon, type CuIconId } from '../ui/CuIcon';
import { MoreIcon } from './MoreParts';

const cutitWave = require('../assets/cutit/cutit-chao.webp');

/** Thẻ `.card.setting-paper` của bản web. */
export function SettingPaper({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.paper, style]}>{children}</View>;
}

export interface RadioOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  testID?: string;
}

/**
 * Nhóm radio khớp `.pref-choice` (hoặc `.choice` của `cu-start.css`).
 * Có vòng tròn radio thật (20px, chấm 10px màu xanh khi chọn).
 */
export function PrefRadioGroup<T extends string>({
  legend,
  value,
  options,
  disabled,
  columns = 1,
  showDot = true,
  pressedEdge = false,
  centered = false,
  tint = false,
  onChange,
}: {
  legend: string;
  value: T | null | undefined;
  options: readonly RadioOption<T>[];
  disabled?: boolean;
  columns?: 1 | 2;
  showDot?: boolean;
  pressedEdge?: boolean;
  centered?: boolean;
  /** Nền xanh nhạt, viền dày như `ChoiceGroup` ở màn Góp ý của web. */
  tint?: boolean;
  onChange(value: T): void;
}) {
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={legend}
      style={styles.radioGroup}
    >
      <Text style={styles.radioLegend}>{legend}</Text>
      <View style={[styles.radioList, columns === 2 && styles.radioGrid]}>
        {options.map(option => {
          const selected = value === option.value;
          return (
            <Pressable
              key={option.value}
              testID={option.testID}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: Boolean(disabled) }}
              accessibilityLabel={option.hint ? `${option.label}. ${option.hint}` : option.label}
              disabled={disabled}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => [
                styles.radioItem,
                columns === 2 && styles.radioItemHalf,
                centered && styles.radioItemCentered,
                tint && styles.radioItemTint,
                selected && styles.radioItemOn,
                selected && tint && styles.radioItemTintOn,
                selected && pressedEdge && styles.radioItemEdge,
                disabled && styles.dimmed,
                pressed && !disabled && !selected && styles.pressedSoft,
              ]}
            >
              {showDot ? (
                <View
                  style={[
                    styles.radioDot,
                    columns === 2 && styles.radioDotSmall,
                    selected && styles.radioDotOn,
                  ]}
                  accessible={false}
                >
                  {selected ? (
                    <View
                      style={[
                        styles.radioDotFill,
                        columns === 2 && styles.radioDotFillSmall,
                      ]}
                    />
                  ) : null}
                </View>
              ) : null}
              <View style={[styles.radioCopy, centered && styles.radioCopyCentered]}>
                <Text
                  style={[
                    styles.radioLabel,
                    centered && styles.radioLabelCentered,
                  ]}
                >
                  {option.label}
                </Text>
                {option.hint ? (
                  <Text style={[styles.radioHint, centered && styles.radioHintCentered]}>
                    {option.hint}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Hàng công tắc `.checkpref` khớp `cu-social.css` (41×24, nút trượt 16px). */
export function SettingSwitchRow({
  icon,
  label,
  hint,
  checked,
  disabled,
  last = false,
  testID,
  onChange,
}: {
  icon: CuIconId | 'sparkle';
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  last?: boolean;
  testID?: string;
  onChange(value: boolean): void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={hint ? `${label}. ${hint}` : label}
      accessibilityState={{ checked, disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={({ pressed }) => [
        styles.switchRow,
        last && styles.switchRowLast,
        pressed && !disabled && styles.pressedSoft,
      ]}
    >
      <View style={styles.switchIcon} accessible={false}>
        {icon === 'sparkle' ? (
          <MoreIcon id="sparkle" size={25} />
        ) : (
          <CuIcon id={icon} size={25} />
        )}
      </View>
      <View style={styles.switchCopy}>
        <Text style={styles.switchTitle}>{label}</Text>
        {hint ? <Text style={styles.switchHint}>{hint}</Text> : null}
      </View>
      <View
        style={[styles.switchTrack, checked && styles.switchTrackOn]}
        accessible={false}
      >
        <View style={[styles.switchKnob, checked && styles.switchKnobOn]} />
      </View>
    </Pressable>
  );
}

/** Thanh trượt thuần RN khớp `input[type=range]` trong `.pref-range`. */
export function WebSlider({
  label,
  valueText,
  value,
  min,
  max,
  step,
  disabled,
  testID,
  accessibilityValueText,
  onValueChange,
}: {
  label: string;
  valueText?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  testID?: string;
  accessibilityValueText?: string;
  onValueChange(next: number): void;
}) {
  const trackWidth = useRef(0);
  const trackX = useRef(0);
  const trackRef = useRef<ComponentRef<typeof View>>(null);
  const stateRef = useRef({ value, min, max, step, disabled, onValueChange });
  stateRef.current = { value, min, max, step, disabled, onValueChange };

  const clampStep = (raw: number) => {
    const s = stateRef.current;
    const stepped = Math.round((raw - s.min) / s.step) * s.step + s.min;
    const rounded = Number(stepped.toFixed(4));
    return Math.max(s.min, Math.min(s.max, rounded));
  };

  const applyFromPageX = (pageX: number) => {
    const s = stateRef.current;
    if (s.disabled || trackWidth.current <= 0) return;
    const ratio = Math.max(0, Math.min(1, (pageX - trackX.current) / trackWidth.current));
    const next = clampStep(s.min + ratio * (s.max - s.min));
    if (next !== s.value) s.onValueChange(next);
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !stateRef.current.disabled,
        onMoveShouldSetPanResponder: () => !stateRef.current.disabled,
        onPanResponderGrant: evt => {
          const pageX = evt.nativeEvent.pageX;
          trackRef.current?.measureInWindow((x: number, _y: number, w: number) => {
            if (w > 0) {
              trackX.current = x;
              trackWidth.current = w;
            }
            applyFromPageX(pageX);
          });
        },
        onPanResponderMove: evt => {
          applyFromPageX(evt.nativeEvent.pageX);
        },
      }),
    [],
  );

  const ratio = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
  const pct = `${ratio * 100}%` as const;

  return (
    <View style={[styles.sliderBlock, disabled && styles.dimmed]}>
      <View style={styles.sliderHead}>
        <Text style={styles.sliderLabel}>{label}</Text>
        {valueText !== undefined ? (
          <Text style={styles.sliderValue}>{valueText}</Text>
        ) : null}
      </View>
      <View
        ref={trackRef}
        testID={testID}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityState={{ disabled: Boolean(disabled) }}
        accessibilityValue={{
          min,
          max,
          now: value,
          text: accessibilityValueText ?? valueText,
        }}
        accessibilityActions={[
          { name: 'increment' },
          { name: 'decrement' },
        ]}
        onAccessibilityAction={evt => {
          if (disabled) return;
          if (evt.nativeEvent.actionName === 'increment') {
            onValueChange(clampStep(value + step));
          } else if (evt.nativeEvent.actionName === 'decrement') {
            onValueChange(clampStep(value - step));
          }
        }}
        onLayout={evt => {
          trackWidth.current = evt.nativeEvent.layout.width;
          trackRef.current?.measureInWindow((x: number, _y: number, w: number) => {
            if (w > 0) {
              trackX.current = x;
              trackWidth.current = w;
            }
          });
        }}
        {...responder.panHandlers}
        style={styles.sliderTouch}
      >
        <View style={styles.sliderTrack}>
          <View
            style={[
              styles.sliderFill,
              { width: pct },
              disabled && styles.sliderFillDisabled,
            ]}
          />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.sliderThumb,
            { left: pct },
            disabled && styles.sliderThumbDisabled,
          ]}
        />
      </View>
    </View>
  );
}

/** Nút chính `.cta` khớp `cu-base.css`. */
export function PrimaryButton({
  label,
  onPress,
  disabled,
  fullWidth = false,
  icon,
  iconRight,
  testID,
  style,
}: {
  label: string;
  onPress(): void;
  disabled?: boolean;
  fullWidth?: boolean;
  icon?: ReactNode;
  iconRight?: ReactNode;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.cta,
        fullWidth && styles.fullWidth,
        disabled && styles.ctaDisabled,
        pressed && !disabled && styles.ctaPressed,
        style,
      ]}
    >
      {icon}
      <Text style={[styles.ctaText, disabled && styles.ctaTextDisabled]}>
        {label}
      </Text>
      {iconRight}
    </Pressable>
  );
}

/** Nút phụ `.quiet` khớp `cu-base.css` và `cu-social.css`. */
export function QuietButton({
  label,
  onPress,
  disabled,
  fullWidth = false,
  icon,
  testID,
  style,
}: {
  label: string;
  onPress(): void;
  disabled?: boolean;
  fullWidth?: boolean;
  icon?: ReactNode;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.quiet,
        fullWidth && styles.fullWidth,
        disabled && styles.dimmed,
        pressed && !disabled && styles.pressedSoft,
        style,
      ]}
    >
      {icon}
      <Text style={styles.quietText}>{label}</Text>
    </Pressable>
  );
}

/** Ô nhập `.field` khớp `cu-start.css` và `cu-social.css`. */
export function WebField({
  invalid,
  tint = false,
  onFocus,
  style,
  ...props
}: TextInputProps & { invalid?: boolean; tint?: boolean }) {
  const revealFocusedInput = useRevealFocusedInput();
  return (
    <TextInput
      {...props}
      placeholderTextColor={theme.colors.inkMuted}
      onFocus={event => {
        onFocus?.(event);
        revealFocusedInput();
      }}
      style={[
        styles.field,
        tint && styles.fieldTint,
        props.multiline && styles.fieldMultiline,
        invalid && styles.fieldInvalid,
        style,
      ]}
    />
  );
}

/** Cụm nhân vật + vòng nét đứt + đạo cụ `.mock-art` khớp `cu-settings.css` / `cu-social.css`. */
export function MockHeroArt({
  image = cutitWave,
  prop,
}: {
  image?: ImageSourcePropType;
  prop: 'letter-note-prop' | 'card-book-prop';
}) {
  return (
    <View style={styles.mockArt} pointerEvents="none">
      <View style={styles.mockCircle} />
      <Image
        source={image}
        style={styles.mockCast}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
      <View style={styles.mockProp}>
        <MoreIcon id={prop} width={44} height={36} />
      </View>
    </View>
  );
}

/** Thẻ `.card.route-mock` khớp `CuMockCard.tsx` và `cu-settings.css`. */
export function WebMockCard({
  eyebrow,
  title,
  copy,
  prop,
  zoneBg = theme.colors.zonePassport,
  children,
  actions,
}: {
  eyebrow: string;
  title: string;
  copy: string;
  prop: 'letter-note-prop' | 'card-book-prop';
  zoneBg?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <View style={styles.mockShadow}>
      <View style={styles.mockCard}>
        <View style={[styles.mockHero, { backgroundColor: zoneBg }]}>
          <View style={styles.mockCopy}>
            <Text style={styles.mockEyebrow}>{eyebrow}</Text>
            <Text style={styles.mockTitle}>{title}</Text>
            <Text style={styles.mockDesc}>{copy}</Text>
          </View>
          <MockHeroArt prop={prop} />
        </View>
        <View style={styles.mockBody}>{children}</View>
        {actions ? <View style={styles.mockActions}>{actions}</View> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  paper: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 14,
  },
  radioGroup: {
    gap: 8,
  },
  radioLegend: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  radioList: {
    gap: 8,
  },
  radioGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  radioItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 49,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
  },
  radioItemHalf: {
    width: '48.7%',
    flexGrow: 1,
    minHeight: 48,
    paddingHorizontal: 9,
    gap: 6,
  },
  radioItemCentered: {
    justifyContent: 'center',
  },
  radioItemOn: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accentText,
  },
  radioItemEdge: {
    borderBottomWidth: 3,
    borderBottomColor: theme.colors.accentText,
  },
  radioDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#76827a',
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  radioDotSmall: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  radioDotOn: {
    borderColor: theme.colors.accentText,
  },
  radioDotFill: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: theme.colors.accentText,
  },
  radioDotFillSmall: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  radioCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  radioCopyCentered: {
    flex: 0,
    alignItems: 'center',
  },
  radioItemTint: {
    gap: 21,
    borderWidth: 2,
    backgroundColor: theme.colors.surface2,
  },
  radioItemTintOn: {
    borderColor: theme.colors.accent,
    backgroundColor: '#e4ebe5',
  },
  radioLabel: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  radioLabelCentered: {
    fontFamily: theme.fonts.display,
    fontSize: 15.5,
    lineHeight: 19,
    textAlign: 'center',
  },
  radioHint: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  radioHintCentered: {
    textAlign: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 57,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  switchRowLast: {
    borderBottomWidth: 0,
  },
  switchIcon: {
    width: 25,
    height: 25,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  switchCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  switchTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  switchHint: {
    fontFamily: theme.fonts.body,
    fontSize: 11.5,
    lineHeight: 15.5,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  switchTrack: {
    width: 41,
    height: 24,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    backgroundColor: theme.colors.line,
    padding: 3,
    justifyContent: 'center',
    flexShrink: 0,
  },
  switchTrackOn: {
    backgroundColor: theme.colors.accent,
    borderColor: theme.colors.accent,
  },
  switchKnob: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: theme.colors.surface,
    boxShadow: '0 1px 0 rgba(35, 58, 52, 0.33)',
  },
  switchKnobOn: {
    transform: [{ translateX: 16 }],
  },
  sliderBlock: {
    gap: 4,
  },
  sliderHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sliderLabel: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  sliderValue: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  sliderTouch: {
    height: 44,
    justifyContent: 'center',
    position: 'relative',
  },
  sliderTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#efefe9',
    borderWidth: 0.75,
    borderColor: '#b7beb6',
    overflow: 'hidden',
  },
  sliderFill: {
    height: '100%',
    backgroundColor: theme.colors.accent,
    borderRadius: 3,
  },
  sliderFillDisabled: {
    backgroundColor: theme.colors.bookRim,
  },
  sliderThumb: {
    position: 'absolute',
    width: 16,
    height: 16,
    borderRadius: 8,
    marginLeft: -8,
    backgroundColor: theme.colors.accent,
  },
  sliderThumbDisabled: {
    backgroundColor: theme.colors.inkMuted,
  },
  cta: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    minHeight: 48,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    marginBottom: 3,
  },
  ctaDisabled: {
    backgroundColor: theme.colors.line,
    borderColor: theme.colors.line,
    boxShadow: 'none',
    marginBottom: 0,
  },
  ctaPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 20,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  ctaTextDisabled: {
    color: theme.colors.inkMuted,
  },
  quiet: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  quietText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  fullWidth: {
    alignSelf: 'stretch',
    width: '100%',
  },
  field: {
    width: '100%',
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    color: theme.colors.ink,
  },
  fieldTint: {
    backgroundColor: theme.colors.surface2,
    borderWidth: 1.5,
    borderColor: theme.colors.line,
  },
  fieldMultiline: {
    minHeight: 124,
    textAlignVertical: 'top',
  },
  fieldInvalid: {
    borderColor: theme.colors.dangerInk,
    backgroundColor: theme.colors.dangerSoft,
  },
  mockShadow: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 3,
  },
  mockCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
  },
  mockHero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 126,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderStyle: 'dashed',
    borderBottomColor: theme.colors.bookRim,
  },
  mockCopy: {
    flex: 1,
    minWidth: 0,
  },
  mockEyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.9,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  mockTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 27,
    lineHeight: 30,
    letterSpacing: -0.6,
    color: theme.colors.ink,
    marginTop: 4,
    marginBottom: 6,
    includeFontPadding: false,
  },
  mockDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  mockArt: {
    width: 82,
    height: 92,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  mockCircle: {
    position: 'absolute',
    top: 4,
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
    backgroundColor: theme.colors.surface,
  },
  mockCast: {
    position: 'absolute',
    top: 2,
    left: 2,
    width: 58,
    height: 66,
  },
  mockProp: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 44,
    height: 36,
  },
  mockBody: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 14,
    gap: 12,
  },
  mockActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  dimmed: {
    opacity: 0.55,
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
});
