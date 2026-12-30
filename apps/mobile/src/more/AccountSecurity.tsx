import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { EmailSchema, OtpCodeSchema, PasswordSchema } from '@vietlearning/contracts/api';
import { session, authErrorMessage } from '../auth/session';
import { AuthPasswordField } from '../auth-ui/AuthParts';
import { BackupCode, PasswordStrength } from '../auth-ui/ForgotPasswordForm';
import { accountMessages } from '../i18n/account';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { PrimaryButton, QuietButton, SettingPaper, WebField } from './WebControls';

type Mode = 'email' | 'password' | 'backup';

export function AccountSecurity({
  hasPassword,
  open,
}: {
  hasPassword: boolean;
  open?: (route: string) => void;
}) {
  const t = accountMessages.useT();
  const lang = useUiLanguage();
  const [identities, setIdentities] = useState<Awaited<ReturnType<typeof session.identities>>>();
  const [locked, setLocked] = useState(false);
  const [mode, setMode] = useState<Mode>();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string>();
  const [otp, setOtp] = useState('');
  const [backup, setBackup] = useState<string>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  // Ở đây sai thông tin nghĩa là sai mật khẩu hiện tại, như `authError` của web.
  const errorText = (error: unknown) => {
    switch ((error as { code?: string } | null)?.code) {
      case 'invalid_credentials': return t('errCurrentPassword');
      case 'identity_in_use': return t(mode === 'email' ? 'errEmailInUse' : 'errInUse');
      case 'otp_invalid':
      case 'otp_expired': return t('errOtp');
      case 'otp_locked': return t('errOtpLocked');
      case 'provider_unavailable': return t('errProviderUnavailable');
      default: return authErrorMessage(error);
    }
  };
  useEffect(() => {
    let active = true;
    void session
      .identities()
      .then(value => {
        if (active) setIdentities(value);
      })
      .catch(error => {
        if (!active) return;
        if ((error as { code?: string } | null)?.code === 'account_locked') {
          setLocked(true);
        } else {
          setNotice(authErrorMessage(error));
        }
      });
    return () => {
      active = false;
    };
  }, []);
  const choose = (value?: Mode) => {
    setMode(value);
    setCurrent('');
    setNext('');
    setEmail('');
    setSentTo(undefined);
    setOtp('');
    setNotice('');
  };
  const run = async (operation: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setNotice('');
    try {
      await operation();
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  if (locked) {
    return (
      <SettingPaper>
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {t('errLocked')}
        </Text>
        {open ? (
          <QuietButton
            testID="account-locked-open"
            fullWidth
            label={t('lockedOpen')}
            onPress={() => open('/tai-khoan-bi-khoa')}
          />
        ) : null}
      </SettingPaper>
    );
  }

  if (backup) {
    return (
      <SettingPaper>
        <BackupCode code={backup} fresh onContinue={() => setBackup(undefined)} />
      </SettingPaper>
    );
  }
  return (
    <SettingPaper>
      <Text style={styles.heading}>{t('acctMethods')}</Text>
      {identities?.map(identity => (
        <View key={identity.id} style={styles.methodRow}>
          <Text style={styles.methodTitle}>
            {identity.provider === 'password'
              ? t('provPassword')
              : identity.provider === 'email'
                ? t('provEmail')
                : t('provGoogle')}
          </Text>
          <Text style={styles.methodValue}>{identity.display}</Text>
        </View>
      ))}
      {hasPassword && !mode ? (
        <View style={styles.actions}>
          <QuietButton
            fullWidth
            label={lang === 'en' ? 'Link email' : 'Gắn email'}
            onPress={() => choose('email')}
          />
          <QuietButton fullWidth label={t('changeTitle')} onPress={() => choose('password')} />
          <QuietButton fullWidth label={t('rotateSubmit')} onPress={() => choose('backup')} />
        </View>
      ) : null}
      {mode ? (
        <View style={styles.actions}>
          {!sentTo ? (
            <AuthPasswordField
              label={t('currentPassword')}
              value={current}
              onChangeText={setCurrent}
              autoComplete="current-password"
              editable={!busy}
            />
          ) : null}
          {mode === 'password' ? (
            <>
              <AuthPasswordField
                label={t('newPassword')}
                value={next}
                hint={t('passwordHint')}
                onChangeText={setNext}
                autoComplete="new-password"
                editable={!busy}
              />
              {next.length > 0 ? <PasswordStrength password={next} /> : null}
              <PrimaryButton
                fullWidth
                label={t('changeSubmit')}
                disabled={busy || !current || !PasswordSchema.safeParse(next).success}
                onPress={() =>
                  void run(async () => {
                    await session.changePassword(current, next);
                    choose();
                    setNotice(t('changeDone'));
                  })
                }
              />
            </>
          ) : null}
          {mode === 'backup' ? (
            <>
              <Text style={styles.note}>{t('rotateHint')}</Text>
              <PrimaryButton
                fullWidth
                label={t('rotateSubmit')}
                disabled={busy || !current}
                onPress={() =>
                  void run(async () => {
                    const result = await session.rotateBackupCode(current);
                    choose();
                    setBackup(result.backupCode);
                  })
                }
              />
            </>
          ) : null}
          {mode === 'email' ? (
            sentTo ? (
              <>
                <Text style={styles.note}>{t('emailSent', { email: sentTo })}</Text>
                <WebField
                  accessibilityLabel={t('codeInput')}
                  placeholder={t('codeInput')}
                  value={otp}
                  onChangeText={setOtp}
                  maxLength={6}
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  editable={!busy}
                />
                <PrimaryButton
                  fullWidth
                  label={t('emailVerify')}
                  disabled={busy || !OtpCodeSchema.safeParse(otp).success}
                  onPress={() =>
                    void run(async () => {
                      setIdentities(await session.verifyEmailLink(sentTo, otp));
                      choose();
                      setNotice(t('emailDone'));
                    })
                  }
                />
              </>
            ) : (
              <>
                <WebField
                  accessibilityLabel={t('email')}
                  placeholder={t('email')}
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  editable={!busy}
                />
                <PrimaryButton
                  fullWidth
                  label={t('emailSend')}
                  disabled={busy || !current || !EmailSchema.safeParse(email).success}
                  onPress={() =>
                    void run(async () => {
                      const address = EmailSchema.parse(email);
                      await session.startEmailLink(address, current);
                      setCurrent('');
                      setSentTo(address);
                    })
                  }
                />
              </>
            )
          ) : null}
          <QuietButton fullWidth label={t('cancel')} disabled={busy} onPress={() => choose()} />
        </View>
      ) : null}
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
    </SettingPaper>
  );
}

const styles = StyleSheet.create({
  heading: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 26,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  methodTitle: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.inkSoft,
  },
  methodValue: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    color: theme.colors.ink,
  },
  actions: {
    gap: 8,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  notice: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.ink,
    backgroundColor: theme.colors.surface2,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
