import { copySensitive } from '../auth/sensitiveClipboard';
import { useRef, useState } from 'react';
import {
  Image,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { PASSWORD_MIN, UsernameSchema } from '@vietlearning/contracts/api';
import { session } from '../auth/session';
import { accountMessages } from '../i18n/account';
import { theme } from '../theme';
import {
  AuthButton,
  AuthCard,
  AuthField,
  AuthMessage,
  AuthPasswordField,
  authStyles,
  fonts,
} from './AuthParts';

export function BackupCode({
  code,
  fresh,
  onContinue,
}: {
  code: string;
  fresh?: boolean;
  onContinue: () => void;
}) {
  const t = accountMessages.useT();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  return (
    <View style={authStyles.stack}>
      <View style={styles.backupHeading}>
        <Image
          source={require('../assets/cutit/cutit-khen.webp')}
          style={styles.mascot}
          resizeMode="contain"
        />
        <Text accessibilityRole="header" style={styles.heading}>
          {t(fresh ? 'backupNewTitle' : 'backupTitle')}
        </Text>
      </View>
      <Text style={authStyles.caption}>
        {t(fresh ? 'backupNewBody' : 'backupBody')}
      </Text>
      <Text style={styles.label}>{t('backupLabel')}</Text>
      <Text selectable style={styles.code}>
        {code}
      </Text>
      <AuthButton
        label={t(copied ? 'backupCopied' : 'backupCopy')}
        onPress={() => {
          copySensitive(code);
          setCopied(true);
        }}
      />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: saved }}
        onPress={() => setSaved(!saved)}
        style={styles.checkRow}
      >
        <Text style={[styles.checkbox, saved && styles.checkboxChecked]}>
          {saved ? '✓' : ''}
        </Text>
        <Text style={styles.label}>{t('backupSaved')}</Text>
      </Pressable>
      <AuthButton
        primary
        disabled={!saved}
        label={t('backupContinue')}
        onPress={onContinue}
      />
    </View>
  );
}

function PasswordStrength({ password }: { password: string }) {
  const t = accountMessages.useT();
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(pattern =>
    pattern.test(password),
  ).length;
  const strong = password.length >= 12 || (password.length >= 10 && kinds >= 3);
  const level = password.length < PASSWORD_MIN ? 0 : strong ? 2 : 1;
  const labels = [t('strengthShort'), t('strengthOk'), t('strengthGood')];

  return (
    <View accessibilityLiveRegion="polite" style={styles.strength}>
      <View
        importantForAccessibility="no-hide-descendants"
        style={styles.strengthBars}
      >
        {[0, 1, 2].map(index => (
          <View
            key={index}
            style={[
              styles.strengthBar,
              index <= level &&
                (level === 0 ? styles.shortBar : styles.goodBar),
            ]}
          />
        ))}
      </View>
      <Text style={authStyles.caption}>{t('strengthLabel')}: {labels[level]}</Text>
    </View>
  );
}

export function ForgotPasswordForm({ onBack }: { onBack: () => void }) {
  const t = accountMessages.useT();
  const [username, setUsername] = useState('');
  const [backup, setBackup] = useState('');
  const [password, setPassword] = useState('');
  const [newCode, setNewCode] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const submit = async () => {
    if (submitting.current || !username || !backup || !password) return;
    const name = UsernameSchema.safeParse(username);
    if (!name.success) return setError(t('errBackupBad'));
    if (password.length < PASSWORD_MIN)
      return setError(t('errPasswordShort'));
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    Keyboard.dismiss();
    try {
      const result = await session.resetPasswordWithBackup(
        name.data,
        backup,
        password,
      );
      setPassword('');
      setBackup('');
      setNewCode(result.backupCode);
    } catch (err) {
      const issue = err as { code?: string; kind?: string } | null;
      if (
        issue?.code === 'invalid_credentials' ||
        (issue?.kind === 'invalid-request' && !issue.code)
      )
        setError(t('errBackupBad'));
      else if (issue?.code === 'weak_password')
        setError(t('errWeakPassword'));
      else if (issue?.kind === 'offline' || issue?.kind === 'timeout')
        setError(t('errNetwork'));
      else if (issue?.code === 'rate_limited' || issue?.kind === 'quota')
        setError(t('errRateLimited'));
      else setError(t('errGeneric'));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  if (newCode)
    return (
      <AuthCard>
        <BackupCode fresh code={newCode} onContinue={onBack} />
      </AuthCard>
    );

  return (
    <AuthCard>
      <Text accessibilityRole="header" style={styles.heading}>
        {t('forgotTitle')}
      </Text>
      <Text style={authStyles.caption}>
        {t('forgotIntro')}
      </Text>
      <AuthField
        label={t('username')}
        value={username}
        onChangeText={setUsername}
        autoComplete="username"
        editable={!busy}
        maxLength={64}
      />
      <AuthField
        label={t('backupInput')}
        value={backup}
        onChangeText={setBackup}
        editable={!busy}
        maxLength={40}
      />
      <AuthPasswordField
        label={t('newPassword')}
        value={password}
        onChangeText={setPassword}
        autoComplete="new-password"
        hint={t('passwordHint')}
        editable={!busy}
        onSubmitEditing={submit}
      />
      {password ? <PasswordStrength password={password} /> : null}
      <AuthButton
        primary
        label={t(busy ? 'working' : 'resetSubmit')}
        disabled={busy || !username || !backup || !password}
        onPress={submit}
      />
      <Text style={authStyles.caption}>
        {t('forgotNoMail')}
      </Text>
      {error ? <AuthMessage error>{error}</AuthMessage> : null}
      <AuthButton label={t('authBack')} disabled={busy} onPress={onBack} />
    </AuthCard>
  );
}

const styles = StyleSheet.create({
  strength: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  strengthBars: { width: 80, flexDirection: 'row', gap: 4 },
  strengthBar: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.colors.lineStrong,
  },
  shortBar: { backgroundColor: theme.colors.danger },
  goodBar: { backgroundColor: theme.colors.accent },
  backupHeading: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  mascot: { width: 72, height: 72 },
  heading: {
    flexShrink: 1,
    fontFamily: fonts.display,
    fontSize: 22,
    color: theme.colors.heading,
  },
  label: {
    fontFamily: fonts.sansBold,
    fontSize: 15,
    color: theme.colors.inkSoft,
  },
  code: {
    fontFamily: 'monospace',
    fontSize: 20,
    letterSpacing: 1,
    textAlign: 'center',
    padding: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.surface2,
    color: theme.colors.ink,
  },
  checkRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: theme.colors.surface2,
  },
  checkbox: {
    width: 20,
    height: 20,
    textAlign: 'center',
    borderWidth: 1,
    borderColor: theme.colors.accent,
    borderRadius: 4,
    color: theme.colors.accentInk,
  },
  checkboxChecked: { backgroundColor: theme.colors.accent },
});
