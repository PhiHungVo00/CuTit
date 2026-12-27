import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReduceMotion } from '../more/deviceSettings';
import { theme } from '../theme';
import { updateMessages } from './updateI18n';

const mascotChao = require('../assets/cutit/cutit-chao.webp');
const mascotDongVien = require('../assets/cutit/cutit-dong-vien.webp');
const mascotBuon = require('../assets/cutit/cutit-buon.webp');

export function InstallPermission() {
  const t = updateMessages.useT();
  return (
    <View style={styles.permissionList}>
      <Text style={styles.permissionItem}>{`1. ${t('apkAllowEnable')}`}</Text>
      <Text style={styles.permissionItem}>{`2. ${t('apkAllowReturn')}`}</Text>
    </View>
  );
}

export function UpdateProgress({ percent, label }: { percent: number; label: string }) {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: clamped }}
      style={styles.progressTrack}
    >
      <View style={[styles.progressFill, { width: `${clamped}%` }]} />
    </View>
  );
}

export function UpdateBusy({ label }: { label: string }) {
  const reduceMotion = useReduceMotion();
  const pulse = useRef(new Animated.Value(reduceMotion ? 1 : 0.45)).current;

  useEffect(() => {
    if (reduceMotion) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);

  return (
    <Animated.View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={[styles.busyBar, { opacity: pulse }]}
    />
  );
}

export function UpdateAction({
  label,
  run,
  secondary,
  disabled,
  testID,
}: {
  label: string;
  run: () => unknown;
  secondary?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={() => void run()}
      style={({ pressed }) => [
        styles.button,
        secondary ? styles.buttonSecondary : styles.buttonPrimary,
        disabled && styles.buttonDisabled,
        pressed && !disabled && (secondary ? styles.buttonSecondaryPressed : styles.buttonPrimaryPressed),
      ]}
    >
      <Text style={[styles.buttonText, secondary ? styles.buttonSecondaryText : styles.buttonPrimaryText]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function UpdateDialog({
  required = false,
  mood,
  title,
  description,
  children,
  actions,
  dismiss,
  testID,
}: {
  required?: boolean;
  mood?: 'buon';
  stage: string;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  dismiss?: () => void;
  testID?: string;
}) {
  const mascot = mood === 'buon' ? mascotBuon : required ? mascotDongVien : mascotChao;
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {
        // Bản bắt buộc không được đóng bằng nút back.
        if (!required) dismiss?.();
      }}
    >
      <View style={styles.backdrop}>
        <View
          testID={testID ?? (required ? 'update-forced-dialog' : 'update-prompt-dialog')}
          accessibilityViewIsModal
          accessibilityRole={required ? 'alert' : undefined}
          accessibilityLabel={title}
          style={styles.dialog}
        >
          <Image source={mascot} style={styles.mascot} resizeMode="contain" accessibilityIgnoresInvertColors />
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          {description ? <View style={styles.description}>{description}</View> : null}
          {children}
          {actions ? <View style={styles.actions}>{actions}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: theme.colors.canvas,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
  },
  mascot: {
    width: 56,
    height: 56,
    marginBottom: 4,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 27,
    color: theme.colors.heading,
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 4,
  },
  description: {
    marginTop: 4,
    alignItems: 'center',
    width: '100%',
  },
  permissionList: {
    alignSelf: 'stretch',
    paddingLeft: 12,
    gap: 4,
  },
  permissionItem: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.inkSoft,
    textAlign: 'left',
  },
  progressTrack: {
    marginTop: 10,
    width: '100%',
    height: 8,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.line,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.accent,
  },
  busyBar: {
    marginTop: 10,
    width: '100%',
    height: 8,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.accent,
  },
  actions: {
    marginTop: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  button: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPrimary: {
    backgroundColor: theme.colors.accent,
    borderBottomWidth: 2,
    borderBottomColor: theme.colors.btnEdge,
  },
  buttonPrimaryPressed: {
    borderBottomWidth: 0,
    transform: [{ translateY: 1 }],
  },
  buttonSecondary: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
  },
  buttonSecondaryPressed: {
    backgroundColor: theme.colors.surface2,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  buttonText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 20,
    textAlign: 'center',
  },
  buttonPrimaryText: {
    color: theme.colors.accentInk,
  },
  buttonSecondaryText: {
    color: theme.colors.ink,
  },
});
