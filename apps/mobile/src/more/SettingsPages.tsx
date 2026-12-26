import { useEffect, useState } from 'react';
import { Clipboard, Linking, Switch, View } from 'react-native';
import { authErrorMessage, logout, session, type AuthUser } from '../auth/session';
import { theme } from '../theme';
import { CuIcon, type CuIconId } from '../ui/CuIcon';
import { DetailButton, DetailCard, DetailField, DetailPage, DetailText } from './DetailParts';
import { updateDeviceSettings, useDeviceSettings } from './deviceSettings';
import type { SubRouteProps } from './index';

const deviceOnly = 'Cài đặt này chỉ áp dụng trên máy này.';
const eyebrow = 'HỘ CHIẾU · TÙY CHỈNH';

export function SettingSwitch({ label, hint, icon, value, onChange }: {
  label: string; hint?: string; icon: CuIconId; value: boolean; onChange(value: boolean): void;
}) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52,
    borderBottomWidth: 1, borderColor: theme.colors.line }}>
    <CuIcon id={icon} size={25} />
    <View style={{ flex: 1 }}><DetailText title>{label}</DetailText>{hint && <DetailText>{hint}</DetailText>}</View>
    <Switch accessibilityLabel={label} value={value} trackColor={{ true: theme.colors.accent }} onValueChange={onChange} />
  </View>;
}

export function ExerciseSettings() {
  const settings = useDeviceSettings();
  const [error, setError] = useState('');
  return <>
    <DetailText title>Bài nghe và bài nói</DetailText>
    <SettingSwitch icon={'chat'} label={'Bài nghe'} hint="Tắt thì câu cần nghe không hiện trong bài; bài vẫn tính xong."
      value={settings.listening} onChange={listening => void updateDeviceSettings({ listening }).catch(() => setError('Chưa lưu được cài đặt.'))} />
    <SettingSwitch icon={'mic'} label={'Bài nói'} hint="Tắt thì câu cần đọc vào micro không hiện trong bài; bài vẫn tính xong."
      value={settings.speaking} onChange={speaking => void updateDeviceSettings({ speaking }).catch(() => setError('Chưa lưu được cài đặt.'))} />
    <DetailText>{deviceOnly}</DetailText>
    {error && <DetailText>{error}</DetailText>}
  </>;
}

export function AppearancePage({ onBack }: SubRouteProps) {
  return <DetailPage title={'Giao diện'} eyebrow={eyebrow} back={'Cài đặt'} onBack={onBack}><DetailCard>
    <DetailText title>Giao diện màu</DetailText>
    <DetailText>Sáng</DetailText>
    <DetailText>{deviceOnly}</DetailText>
  </DetailCard></DetailPage>;
}

export function LanguagePage({ onBack }: SubRouteProps) {
  return <DetailPage title={'Ngôn ngữ'} eyebrow={eyebrow} back={'Cài đặt'} onBack={onBack}><DetailCard>
    <DetailText title>Ngôn ngữ ứng dụng</DetailText>
    <DetailText>Tiếng Việt</DetailText>
  </DetailCard></DetailPage>;
}

export function SoundPage({ onBack }: SubRouteProps) {
  const settings = useDeviceSettings();
  const [error, setError] = useState('');
  return <DetailPage title={'Âm thanh'} eyebrow={eyebrow} back={'Cài đặt'} onBack={onBack}><DetailCard>
    <SettingSwitch icon={'repeat'} label={'Rung'} value={settings.haptics}
      onChange={haptics => void updateDeviceSettings({ haptics }).catch(() => setError('Chưa lưu được cài đặt.'))} />
    <DetailText>{deviceOnly}</DetailText>
    {error && <DetailText>{error}</DetailText>}
  </DetailCard></DetailPage>;
}

export function MotionPage({ onBack }: SubRouteProps) {
  return <DetailPage title={'Chuyển động'} eyebrow={eyebrow} back={'Cài đặt'} onBack={onBack}><DetailCard>
    <DetailText title={true}>{'Giảm chuyển động'}</DetailText>
    <DetailButton label={'Mở Cài đặt thiết bị'} onPress={() => { void Linking.sendIntent('android.settings.ACCESSIBILITY_SETTINGS').catch(() => Linking.openSettings().catch(() => undefined)); }} />
  </DetailCard></DetailPage>;
}

export function PrivacySettingsPage({ onBack, open }: SubRouteProps) {
  return <DetailPage title={'Quyền riêng tư'} eyebrow={eyebrow} back={'Cài đặt'} onBack={onBack}><DetailCard>
    <DetailText title={true}>{'Quyền đã cấp'}</DetailText>
    <DetailButton label={'Quản lý quyền micro và camera'} onPress={() => { void Linking.openSettings().catch(() => undefined); }} />
    <DetailButton label={'Chính sách quyền riêng tư'} onPress={() => open('/quyen-rieng-tu')} />
    <DetailButton label={'Điều khoản sử dụng'} onPress={() => open('/dieu-khoan')} />
  </DetailCard></DetailPage>;
}

export function AccountPage({ onBack, open }: SubRouteProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const read = () => { void session.info().then(info => { if (active) setUser(info); })
      .catch(err => { if (active) setError(authErrorMessage(err)); }); };
    const off = session.onUserChange(read);
    read();
    return () => { active = false; off(); };
  }, []);

  const run = async (operation: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await operation();
      setUser(await session.info());
      setCode('');
      setCopied(false);
    } catch (err) { setError(authErrorMessage(err)); }
    finally { setBusy(false); }
  };
  return <DetailPage title={'Tài khoản'} eyebrow={eyebrow} back={'Cài đặt'} onBack={onBack}>
    {user?.kind === 'account' ? <DetailCard>
      <DetailButton label={'Đăng xuất'} disabled={busy} onPress={() => void run(() => logout())} />
      <DetailButton label={'Đăng xuất trên mọi thiết bị'} disabled={busy} onPress={() => void run(() => logout(true))} />
    </DetailCard> : <>
      <DetailCard><DetailButton primary label={'Đăng nhập'} onPress={() => open('/dang-nhap')} />
        <DetailButton label={'Đăng ký'} onPress={() => open('/dang-nhap?tab=dang-ky')} /></DetailCard>
      <DetailCard>
        <DetailText title={true}>{'Mã khôi phục'}</DetailText>
        {user?.recoveryCode ? <>
          <DetailText>{user.recoveryCode}</DetailText>
          <DetailButton label={copied ? 'Đã chép' : 'Chép mã'} onPress={() => {
            Clipboard.setString(user.recoveryCode ?? ''); setCopied(true);
          }} />
        </> : <DetailButton label={'Lấy mã khôi phục'} disabled={busy} onPress={() => void run(() => session.getToken())} />}
        <DetailField accessibilityLabel={'Mã khôi phục'} placeholder={'Nhập mã khôi phục'} autoCapitalize={'characters'}
          autoCorrect={false} value={code} editable={!busy} onChangeText={setCode} />
        <DetailButton label={'Khôi phục'} disabled={busy || !code.trim()} onPress={() => void run(() => session.recover(code.trim()))} />
      </DetailCard>
    </>}
    {error && <DetailText>{error}</DetailText>}
    <DetailButton label={'Xóa tài khoản và dữ liệu'} onPress={() => open('/xoa-tai-khoan')} />
  </DetailPage>;
}
