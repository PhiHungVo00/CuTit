import { useEffect, useRef, useState } from 'react';
import { EmailSchema, OtpCodeSchema, PasswordSchema } from '@vietlearning/contracts/api';
import { session, authErrorMessage } from '../auth/session';
import { AuthPasswordField } from '../auth-ui/AuthParts';
import { BackupCode } from '../auth-ui/ForgotPasswordForm';
import { accountMessages } from '../i18n/account';
import { useUiLanguage } from '../i18n';
import { DetailButton, DetailCard, DetailField, DetailText } from './DetailParts';

type Mode = 'email' | 'password' | 'backup';

export function AccountSecurity({ hasPassword }: { hasPassword: boolean }) {
  const t = accountMessages.useT();
  const lang = useUiLanguage();
  const [identities, setIdentities] = useState<Awaited<ReturnType<typeof session.identities>>>();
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
  useEffect(() => {
    let active = true;
    void session.identities().then(value => { if (active) setIdentities(value); })
      .catch(error => { if (active) setNotice(authErrorMessage(error)); });
    return () => { active = false; };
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
    try { await operation(); }
    catch (error) { setNotice(authErrorMessage(error)); }
    finally { running.current = false; setBusy(false); }
  };

  if (backup) return <DetailCard><BackupCode code={backup} onContinue={() => setBackup(undefined)} /></DetailCard>;
  return <DetailCard>
    <DetailText title>{lang === 'en' ? t('acctMethods') : 'Cách đăng nhập'}</DetailText>
    {identities?.map(identity => <DetailText key={identity.id}>
      {identity.provider === 'password' ? t('provPassword') : identity.provider === 'email' ? t('email') : t('provGoogle')} · {identity.display}
    </DetailText>)}
    {hasPassword && !mode && <>
      <DetailButton label={lang === 'en' ? 'Link email' : 'Gắn email'} onPress={() => choose('email')} />
      <DetailButton label={t('changeTitle')} onPress={() => choose('password')} />
      <DetailButton label={t('rotateSubmit')} onPress={() => choose('backup')} />
    </>}
    {mode && <>
      {!sentTo && <AuthPasswordField label={t('currentPassword')} value={current} onChangeText={setCurrent}
        autoComplete="current-password" editable={!busy} />}
      {mode === 'password' && <>
        <AuthPasswordField label={t('newPassword')} value={next} onChangeText={setNext} autoComplete="new-password" editable={!busy} />
        <DetailButton primary label={t('changeSubmit')} disabled={busy || !current || !PasswordSchema.safeParse(next).success}
          onPress={() => void run(async () => {
            await session.changePassword(current, next);
            choose();
            setNotice(lang === 'en' ? t('changeDone') : 'Đã đổi mật khẩu.');
          })} />
      </>}
      {mode === 'backup' && <>
        <DetailText>{lang === 'en' ? t('rotateHint') : 'Mã cũ sẽ hết hiệu lực. Hãy cất mã mới ở nơi an toàn.'}</DetailText>
        <DetailButton primary label={t('rotateSubmit')} disabled={busy || !current} onPress={() => void run(async () => {
          const result = await session.rotateBackupCode(current);
          choose();
          setBackup(result.backupCode);
        })} />
      </>}
      {mode === 'email' && (sentTo ? <>
        <DetailText>{lang === 'en' ? t('emailSent', { email: sentTo }) : `Đã gửi mã đến ${sentTo}.`}</DetailText>
        <DetailField accessibilityLabel={lang === 'en' ? t('codeInput') : 'Mã gồm 6 chữ số'} value={otp} onChangeText={setOtp} maxLength={6}
          keyboardType="number-pad" autoComplete="one-time-code" editable={!busy} />
        <DetailButton primary label={lang === 'en' ? t('emailVerify') : 'Xác nhận'} disabled={busy || !OtpCodeSchema.safeParse(otp).success}
          onPress={() => void run(async () => {
            setIdentities(await session.verifyEmailLink(sentTo, otp));
            choose();
            setNotice(t('emailDone'));
          })} />
      </> : <>
        <DetailField accessibilityLabel={t('email')} placeholder={t('email')} value={email} onChangeText={setEmail}
          keyboardType="email-address" autoCapitalize="none" autoComplete="email" editable={!busy} />
        <DetailButton primary label={t('sendCode')} disabled={busy || !current || !EmailSchema.safeParse(email).success}
          onPress={() => void run(async () => {
            const address = EmailSchema.parse(email);
            await session.startEmailLink(address, current);
            setCurrent('');
            setSentTo(address);
          })} />
      </>)}
      <DetailButton label={t('cancel')} disabled={busy} onPress={() => choose()} />
    </>}
    {notice && <DetailText>{notice}</DetailText>}
  </DetailCard>;
}
