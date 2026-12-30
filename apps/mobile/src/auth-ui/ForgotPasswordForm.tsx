import { copySensitive } from '../auth/sensitiveClipboard';
import { useEffect, useRef, useState } from 'react';
import {
  Image,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { PASSWORD_MIN, UsernameSchema } from '@vietlearning/contracts/api';
import { fetchEmailResetAvailable } from '@vietlearning/api-client/session';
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

export function PasswordStrength({ password }: { password: string }) {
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

type RecoveryMethod = 'backup' | 'email';
type RecoveryContext = 'backup' | 'request' | 'email-reset';

function recoveryError(err: unknown, t: ReturnType<typeof accountMessages.useT>, context: RecoveryContext): string {
  const issue = err as { code?: string; kind?: string } | null;
  const code = issue?.code;
  // Do not distinguish an unknown account from an invalid/expired/locked recovery code.
  if (context === 'email-reset' && (code === 'otp_invalid' || code === 'otp_expired' ||
      code === 'otp_locked' || code === 'invalid_credentials' || (issue?.kind === 'invalid-request' && !code))) {
    return t('errOtp');
  }
  if (context === 'backup' && (code === 'invalid_credentials' || (issue?.kind === 'invalid-request' && !code))) {
    return t('errBackupBad');
  }
  if (code === 'weak_password') return t('errWeakPassword');
  if (issue?.kind === 'offline' || issue?.kind === 'timeout') return t('errNetwork');
  if (code === 'rate_limited' || issue?.kind === 'quota') return t('errRateLimited');
  if (code === 'provider_unavailable') return t('errProviderUnavailable');
  return t('errGeneric');
}

export function ForgotPasswordForm({ onBack }: { onBack: () => void }) {
  const t = accountMessages.useT();
  const [mailAvailable, setMailAvailable] = useState(false);
  const [method, setMethod] = useState<RecoveryMethod>('backup');
  const [username, setUsername] = useState('');
  const [backup, setBackup] = useState('');
  const [backupPassword, setBackupPassword] = useState('');
  const [who, setWho] = useState('');
  const [sentTo, setSentTo] = useState<string>();
  const [code, setCode] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [newCode, setNewCode] = useState<string>();
  const [emailDone, setEmailDone] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    mounted.current = true;
    // Old/offline/malformed gateways cannot enable email reset. Never send an identifier here.
    void fetchEmailResetAvailable(abort.signal)
      .then(available => {
        if (!abort.signal.aborted && available === true) setMailAvailable(true);
      })
      .catch(() => undefined);
    return () => {
      mounted.current = false;
      abort.abort();
    };
  }, []);

  const run = async (context: RecoveryContext, action: () => Promise<void>) => {
    if (submitting.current || !mounted.current) return;
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    Keyboard.dismiss();
    try {
      await action();
    } catch (err) {
      if (mounted.current) setError(recoveryError(err, t, context));
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const choose = (next: RecoveryMethod) => {
    if (submitting.current || next === method || (next === 'email' && !mailAvailable)) return;
    setMethod(next);
    setError(undefined);
    // A code/password belongs only to its current method and identifier.
    setBackup('');
    setBackupPassword('');
    setSentTo(undefined);
    setCode('');
    setEmailPassword('');
  };

  const submitBackup = () => {
    if (submitting.current || method !== 'backup' || !username || !backup || !backupPassword) return;
    const name = UsernameSchema.safeParse(username);
    if (!name.success) return setError(t('errBackupBad'));
    if (backupPassword.length < PASSWORD_MIN) return setError(t('errPasswordShort'));
    void run('backup', async () => {
      const result = await session.resetPasswordWithBackup(name.data, backup, backupPassword);
      if (!mounted.current) return;
      setBackupPassword('');
      setBackup('');
      setNewCode(result.backupCode);
    });
  };

  const identifier = who.trim();
  const sent = sentTo === identifier && Boolean(identifier);

  const changeIdentifier = (value: string) => {
    if (submitting.current) return;
    setWho(value);
    if (value.trim() !== sentTo) {
      setSentTo(undefined);
      setCode('');
      setEmailPassword('');
      setError(undefined);
    }
  };

  const sendCode = () => {
    if (submitting.current || !mailAvailable || method !== 'email' || !identifier) return;
    void run('request', async () => {
      await session.forgotPassword(identifier);
      if (!mounted.current) return;
      // The server's neutral 202 only says the request was accepted, not that mail/account exists.
      setSentTo(identifier);
      setCode('');
    });
  };

  const submitEmail = () => {
    if (submitting.current || !mailAvailable || method !== 'email' || !sent ||
        !/^\d{6}$/.test(code) || !emailPassword) return;
    if (emailPassword.length < PASSWORD_MIN) return setError(t('errPasswordShort'));
    void run('email-reset', async () => {
      await session.resetPasswordWithEmail(identifier, code, emailPassword);
      if (!mounted.current) return;
      setCode('');
      setEmailPassword('');
      setWho('');
      setSentTo(undefined);
      setEmailDone(true);
    });
  };

  if (newCode)
    return (
      <AuthCard>
        <BackupCode fresh code={newCode} onContinue={onBack} />
      </AuthCard>
    );

  if (emailDone)
    return (
      <AuthCard>
        <Text accessibilityRole="header" style={styles.heading}>{t('forgotTitle')}</Text>
        <AuthMessage>{t('resetDone')}</AuthMessage>
        <AuthButton primary testID="forgot-done" label={t('resetDoneGo')} onPress={onBack} />
      </AuthCard>
    );

  return (
    <AuthCard>
      <Text accessibilityRole="header" style={styles.heading}>
        {t('forgotTitle')}
      </Text>
      <Text style={authStyles.caption}>
        {t(mailAvailable ? 'forgotIntro' : 'forgotIntroBackupOnly')}
      </Text>
      {mailAvailable && (
        <View style={authStyles.row} accessibilityRole="tablist" accessibilityLabel={t('forgotMethods')}>
          <AuthButton
            testID="forgot-method-backup"
            label={t('methodBackup')}
            selected={method === 'backup'}
            disabled={busy}
            onPress={() => choose('backup')}
          />
          <AuthButton
            testID="forgot-method-email"
            label={t('methodEmail')}
            selected={method === 'email'}
            disabled={busy}
            onPress={() => choose('email')}
          />
        </View>
      )}

      {method === 'backup' || !mailAvailable ? (
        <>
          <AuthField
            testID="forgot-username"
            label={t('username')}
            value={username}
            onChangeText={setUsername}
            autoComplete="username"
            editable={!busy}
            maxLength={64}
          />
          <AuthField
            testID="forgot-backup-code"
            label={t('backupInput')}
            value={backup}
            onChangeText={setBackup}
            editable={!busy}
            maxLength={40}
          />
          <AuthPasswordField
            testID="forgot-backup-password"
            label={t('newPassword')}
            value={backupPassword}
            onChangeText={setBackupPassword}
            autoComplete="new-password"
            hint={t('passwordHint')}
            editable={!busy}
            onSubmitEditing={submitBackup}
          />
          {backupPassword ? <PasswordStrength password={backupPassword} /> : null}
          <AuthButton
            primary
            testID="forgot-backup-submit"
            label={t(busy ? 'working' : 'resetSubmit')}
            disabled={busy || !username || !backup || !backupPassword}
            onPress={submitBackup}
          />
          {!mailAvailable && <Text style={authStyles.caption}>{t('forgotNoMail')}</Text>}
        </>
      ) : (
        <>
          <AuthField
            testID="forgot-email-identifier"
            label={t('emailOrUser')}
            value={who}
            onChangeText={changeIdentifier}
            autoComplete="username"
            editable={!busy}
            maxLength={254}
            onSubmitEditing={sent ? undefined : sendCode}
          />
          {sent && (
            <>
              <AuthMessage>{t('codeSentNeutral')}</AuthMessage>
              <AuthField
                testID="forgot-email-code"
                label={t('codeInput')}
                value={code}
                onChangeText={value => { if (!submitting.current) setCode(value.replace(/\D/g, '').slice(0, 6)); }}
                keyboardType="number-pad"
                inputMode="numeric"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                maxLength={6}
                editable={!busy}
              />
              <AuthPasswordField
                testID="forgot-email-password"
                label={t('newPassword')}
                value={emailPassword}
                onChangeText={setEmailPassword}
                autoComplete="new-password"
                hint={t('passwordHint')}
                editable={!busy}
                onSubmitEditing={submitEmail}
              />
              {emailPassword ? <PasswordStrength password={emailPassword} /> : null}
            </>
          )}
          <AuthButton
            primary
            testID={sent ? 'forgot-email-submit' : 'forgot-email-send'}
            label={t(busy ? 'working' : sent ? 'resetSubmit' : 'sendCode')}
            disabled={busy || !identifier || (sent && (!/^\d{6}$/.test(code) || !emailPassword))}
            onPress={sent ? submitEmail : sendCode}
          />
          {sent && (
            <AuthButton testID="forgot-email-resend" label={t('sendCode')} disabled={busy} onPress={sendCode} />
          )}
        </>
      )}
      {error ? <AuthMessage error>{error}</AuthMessage> : null}
      <AuthButton testID="forgot-back" label={t('authBack')} disabled={busy} onPress={onBack} />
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
