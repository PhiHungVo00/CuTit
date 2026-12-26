import { useEffect, useRef, useState } from 'react';
import { EmailSchema, OtpCodeSchema, PasswordSchema } from '@vietlearning/contracts/api';
import { session, authErrorMessage } from '../auth/session';
import { AuthPasswordField } from '../auth-ui/AuthParts';
import { BackupCode } from '../auth-ui/ForgotPasswordForm';
import { DetailButton, DetailCard, DetailField, DetailText } from './DetailParts';

type Mode = 'email' | 'password' | 'backup';

export function AccountSecurity({ hasPassword }: { hasPassword: boolean }) {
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
    <DetailText title>Cách đăng nhập</DetailText>
    {identities?.map(identity => <DetailText key={identity.id}>
      {identity.provider === 'password' ? 'Tên đăng nhập' : identity.provider === 'email' ? 'Email' : 'Google'} · {identity.display}
    </DetailText>)}
    {hasPassword && !mode && <>
      <DetailButton label="Gắn email" onPress={() => choose('email')} />
      <DetailButton label="Đổi mật khẩu" onPress={() => choose('password')} />
      <DetailButton label="Tạo mã dự phòng mới" onPress={() => choose('backup')} />
    </>}
    {mode && <>
      {!sentTo && <AuthPasswordField label="Mật khẩu hiện tại" value={current} onChangeText={setCurrent}
        autoComplete="current-password" editable={!busy} />}
      {mode === 'password' && <>
        <AuthPasswordField label="Mật khẩu mới" value={next} onChangeText={setNext} autoComplete="new-password" editable={!busy} />
        <DetailButton primary label="Đổi mật khẩu" disabled={busy || !current || !PasswordSchema.safeParse(next).success}
          onPress={() => void run(async () => {
            await session.changePassword(current, next);
            choose();
            setNotice('Đã đổi mật khẩu.');
          })} />
      </>}
      {mode === 'backup' && <>
        <DetailText>Mã cũ sẽ hết hiệu lực. Hãy cất mã mới ở nơi an toàn.</DetailText>
        <DetailButton primary label="Tạo mã dự phòng mới" disabled={busy || !current} onPress={() => void run(async () => {
          const result = await session.rotateBackupCode(current);
          choose();
          setBackup(result.backupCode);
        })} />
      </>}
      {mode === 'email' && (sentTo ? <>
        <DetailText>Đã gửi mã đến {sentTo}.</DetailText>
        <DetailField accessibilityLabel="Mã gồm 6 chữ số" value={otp} onChangeText={setOtp} maxLength={6}
          keyboardType="number-pad" autoComplete="one-time-code" editable={!busy} />
        <DetailButton primary label="Xác nhận" disabled={busy || !OtpCodeSchema.safeParse(otp).success}
          onPress={() => void run(async () => {
            setIdentities(await session.verifyEmailLink(sentTo, otp));
            choose();
            setNotice('Đã gắn email.');
          })} />
      </> : <>
        <DetailField accessibilityLabel="Email" placeholder="Email" value={email} onChangeText={setEmail}
          keyboardType="email-address" autoCapitalize="none" autoComplete="email" editable={!busy} />
        <DetailButton primary label="Gửi mã" disabled={busy || !current || !EmailSchema.safeParse(email).success}
          onPress={() => void run(async () => {
            const address = EmailSchema.parse(email);
            await session.startEmailLink(address, current);
            setCurrent('');
            setSentTo(address);
          })} />
      </>)}
      <DetailButton label="Hủy" disabled={busy} onPress={() => choose()} />
    </>}
    {notice && <DetailText>{notice}</DetailText>}
  </DetailCard>;
}
