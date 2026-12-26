import { useEffect, useState } from 'react';
import { AccessibilityInfo, Clipboard, Linking, Share, Switch, View } from 'react-native';
import { authErrorMessage, logout, session, type AuthUser } from '../auth/session';
import { setUiLanguage, useUiLanguage } from '../i18n';
import { learnerMessages, settingsMessages } from '../i18n/messages';
import { accountMessages, dataMessages } from '../i18n/account';
import { pagesMessages } from '../i18n/help';
import { pullAndReplace, syncNow, useSyncStatus } from '../sync/syncEngine';
import { theme } from '../theme';
import { CuIcon, type CuIconId } from '../ui/CuIcon';
import { DetailButton, DetailCard, DetailField, DetailPage, DetailText } from './DetailParts';
import { updateDeviceSettings, useDeviceSettings, type MusicChoice } from './deviceSettings';
import type { SubRouteProps } from './index';
import { AccountSecurity } from './AccountSecurity';

const TRACKS: MusicChoice[] = ['rotate', 'sang-lang', 'chieu-dong', 'trau-ve'];
const VOLUMES = [0.1, 0.25, 0.35, 0.5, 0.75, 1] as const;

export function SettingSwitch({ label, hint, icon, value, disabled, onChange }: {
  label: string; hint?: string; icon: CuIconId; value: boolean; disabled?: boolean; onChange(value: boolean): void;
}) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52,
    borderBottomWidth: 1, borderColor: theme.colors.line }}>
    <CuIcon id={icon} size={25} />
    <View style={{ flex: 1 }}><DetailText title>{label}</DetailText>{hint && <DetailText>{hint}</DetailText>}</View>
    <Switch accessibilityLabel={label} value={value} disabled={disabled} trackColor={{ true: theme.colors.accent }} onValueChange={onChange} />
  </View>;
}

export function ExerciseSettings() {
  const ts = settingsMessages.useT();
  const lang = useUiLanguage();
  const settings = useDeviceSettings();
  const [error, setError] = useState('');
  const saveErr = lang === 'en' ? 'Could not save settings.' : 'Chưa lưu được cài đặt.';
  return <>
    <DetailText title>{ts('exercisesSection')}</DetailText>
    <SettingSwitch icon={'chat'} label={ts('listeningExercises')} hint={ts('listeningExercisesHint')}
      value={settings.listening} onChange={listening => void updateDeviceSettings({ listening }).catch(() => setError(saveErr))} />
    <SettingSwitch icon={'mic'} label={ts('speakingExercises')} hint={ts('speakingExercisesHint')}
      value={settings.speaking} onChange={speaking => void updateDeviceSettings({ speaking }).catch(() => setError(saveErr))} />
    <DetailText>{ts('deviceOnly')}</DetailText>
    {error && <DetailText>{error}</DetailText>}
  </>;
}

export function AppearancePage({ onBack }: SubRouteProps) {
  const ts = settingsMessages.useT();
  return <DetailPage title={ts('group.giao-dien')} eyebrow={ts('settingsEyebrow')} back={ts('settingsTitle')} onBack={onBack}><DetailCard>
    <DetailText title>{ts('themeLegend')}</DetailText>
    <DetailText>{ts('theme.light')}</DetailText>
    <DetailText>{ts('deviceOnly')}</DetailText>
  </DetailCard></DetailPage>;
}

export function LanguagePage({ onBack }: SubRouteProps) {
  const ts = settingsMessages.useT();
  const tl = learnerMessages.useT();
  const lang = useUiLanguage();
  const [error, setError] = useState('');
  const choose = (next: 'en' | 'vi') => {
    setError('');
    void setUiLanguage(next).catch(() => setError(lang === 'en' ? 'Could not save settings.' : 'Chưa lưu được cài đặt.'));
  };
  return <DetailPage title={ts('group.ngon-ngu')} eyebrow={ts('settingsEyebrow')} back={ts('settingsTitle')} onBack={onBack}>
    <DetailCard>
      <DetailText title>{tl('uiLangLegend')}</DetailText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={tl('uiLangLegend')}>
        <DetailButton testID="lang-en" label="English" selected={lang === 'en'} onPress={() => choose('en')} />
        <DetailButton testID="lang-vi" label="Tiếng Việt" selected={lang === 'vi'} onPress={() => choose('vi')} />
      </View>
      {error && <DetailText>{error}</DetailText>}
    </DetailCard>
  </DetailPage>;
}

export function SoundPage({ onBack }: SubRouteProps) {
  const ts = settingsMessages.useT();
  const lang = useUiLanguage();
  const settings = useDeviceSettings();
  const [error, setError] = useState('');
  const apply = (patch: Parameters<typeof updateDeviceSettings>[0]) => {
    setError('');
    void updateDeviceSettings(patch).catch(() => setError(lang === 'en' ? 'Could not save settings.' : 'Chưa lưu được cài đặt.'));
  };
  return <DetailPage title={ts('group.am-thanh')} eyebrow={ts('settingsEyebrow')} back={ts('settingsTitle')} onBack={onBack}>
    <DetailCard>
      <SettingSwitch icon="repeat" label={ts('sfx')} value={settings.sfx}
        onChange={sfx => apply({ sfx })} />
      <SettingSwitch icon="repeat" label={ts('haptics')} value={settings.haptics}
        onChange={haptics => apply({ haptics })} />
      <SettingSwitch icon="mic" label={ts('music')} value={settings.music}
        onChange={music => apply({ music })} />
      <DetailText title>{ts('musicTrackLegend')}</DetailText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={ts('musicTrackLegend')}>
        {TRACKS.map(track => (
          <DetailButton
            key={track}
            testID={`sound-track-${track}`}
            label={ts(`track.${track}`)}
            selected={settings.musicTrack === track}
            disabled={!settings.music}
            onPress={() => apply({ musicTrack: track })}
          />
        ))}
      </View>
      <DetailText title>{`${ts('musicVolume')}: ${Math.round(settings.musicVolume * 100)}%`}</DetailText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={ts('musicVolume')}>
        {VOLUMES.map(vol => (
          <DetailButton
            key={String(vol)}
            testID={`sound-vol-${Math.round(vol * 100)}`}
            label={`${Math.round(vol * 100)}%`}
            selected={Math.abs(settings.musicVolume - vol) < 0.03}
            disabled={!settings.music}
            onPress={() => apply({ musicVolume: vol })}
          />
        ))}
      </View>
      <DetailText>{ts('deviceOnly')}</DetailText>
      {error && <DetailText>{error}</DetailText>}
    </DetailCard>
  </DetailPage>;
}

export function MotionPage({ onBack }: SubRouteProps) {
  const ts = settingsMessages.useT();
  const lang = useUiLanguage();
  const settings = useDeviceSettings();
  const [system, setSystem] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setSystem(value); });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystem);
    return () => { active = false; subscription.remove(); };
  }, []);
  return <DetailPage title={ts('group.chuyen-dong')} eyebrow={ts('settingsEyebrow')} back={ts('settingsTitle')} onBack={onBack}><DetailCard>
    <SettingSwitch icon="repeat" label={ts('reducedMotion')}
      hint={ts('reducedMotionHint')}
      value={system || settings.reducedMotion} disabled={system}
      onChange={reducedMotion => void updateDeviceSettings({ reducedMotion }).catch(() => setError(lang === 'en' ? 'Could not save settings.' : 'Chưa lưu được cài đặt.'))} />
    <DetailText>{ts('deviceOnly')}</DetailText>
    {error && <DetailText>{error}</DetailText>}
  </DetailCard></DetailPage>;
}

export function PrivacySettingsPage({ onBack, open }: SubRouteProps) {
  const ts = settingsMessages.useT();
  const tl = learnerMessages.useT();
  const tp = pagesMessages.useT();
  const lang = useUiLanguage();
  const settings = useDeviceSettings();
  const [error, setError] = useState('');
  const revoke = (patch: Partial<typeof settings>) => {
    setError('');
    void updateDeviceSettings(patch).catch(() => setError(lang === 'en' ? 'Could not save settings.' : 'Chưa lưu được cài đặt.'));
  };
  return <DetailPage title={ts('group.quyen-rieng-tu')} eyebrow={ts('settingsEyebrow')} back={ts('settingsTitle')} onBack={onBack}><DetailCard>
    <DetailText title>{tl('consentHeading')}</DetailText>
    <SettingSwitch icon="mic" label={tl('consent.voice')} value={settings.voiceConsent} disabled={!settings.voiceConsent}
      onChange={() => revoke({ voiceConsent: false })} />
    <SettingSwitch icon="lock" label={tl('consent.camera')} value={settings.cameraConsent} disabled={!settings.cameraConsent}
      onChange={() => revoke({ cameraConsent: false })} />
    <SettingSwitch icon="mic" label={tl('consent.live')} value={settings.liveConsent} disabled={!settings.liveConsent}
      onChange={() => revoke({ liveConsent: false })} />
    <SettingSwitch icon="lock" label={tl('consent.liveVideo')} value={settings.liveVideoConsent} disabled={!settings.liveVideoConsent}
      onChange={() => revoke({ liveVideoConsent: false })} />
    {error && <DetailText>{error}</DetailText>}
    <DetailButton label={lang === 'en' ? 'Manage mic & camera permissions' : 'Quản lý quyền micro và camera'} onPress={() => { void Linking.openSettings().catch(() => undefined); }} />
    <DetailButton label={tl('privacyPolicy')} onPress={() => open('/quyen-rieng-tu')} />
    <DetailButton label={tp('termsTitle')} onPress={() => open('/dieu-khoan')} />
  </DetailCard></DetailPage>;
}

export function AccountPage({ onBack, open }: SubRouteProps) {
  const ts = settingsMessages.useT();
  const tl = learnerMessages.useT();
  const ta = accountMessages.useT();
  const td = dataMessages.useT();
  const lang = useUiLanguage();
  const sync = useSyncStatus();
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

  const syncLine = sync.syncing
    ? tl('syncing')
    : sync.error
      ? tl('syncOffline')
      : sync.pending > 0
        ? tl('syncPending', { n: sync.pending })
        : sync.lastSyncAt
          ? tl('syncDone', { time: new Date(sync.lastSyncAt).toLocaleTimeString() })
          : tl('syncNever');

  return <DetailPage title={ts('group.tai-khoan')} eyebrow={ts('settingsEyebrow')} back={ts('settingsTitle')} onBack={onBack}>
    <DetailCard>
      <DetailText title>{tl('syncNow')}</DetailText>
      <DetailText>{syncLine}</DetailText>
      <DetailButton testID="account-sync-now" label={sync.syncing ? tl('syncing') : tl('syncNow')} disabled={busy || sync.syncing}
        onPress={() => void run(async () => { await syncNow(); })} />
    </DetailCard>
    {user?.kind === 'account' ? <>
      <AccountSecurity key={user.userId} hasPassword={user.providers.includes('password')} />
      <DetailCard>
      <DetailButton label={ta('logoutBtn')} disabled={busy} onPress={() => void run(() => logout())} />
      <DetailButton label={lang === 'en' ? ta('logoutEverywhere') : 'Đăng xuất trên mọi thiết bị'} disabled={busy} onPress={() => void run(() => logout(true))} />
      </DetailCard>
    </> : <>
      <DetailCard><DetailButton primary label={ts('profileSignIn')} onPress={() => open('/dang-nhap')} />
        <DetailButton label={ts('profileRegister')} onPress={() => open('/dang-nhap?tab=dang-ky')} /></DetailCard>
      <DetailCard>
        <DetailText title={true}>{tl('recoveryLabel')}</DetailText>
        {user?.recoveryCode ? <>
          <DetailText>{user.recoveryCode}</DetailText>
          <DetailButton label={copied ? tl('copied') : tl('copy')} onPress={() => {
            Clipboard.setString(user.recoveryCode ?? ''); setCopied(true);
          }} />
        </> : <DetailButton label={lang === 'en' ? 'Get recovery code' : 'Lấy mã khôi phục'} disabled={busy} onPress={() => void run(() => session.getToken())} />}
        <DetailField accessibilityLabel={lang === 'en' ? 'Recovery code' : 'Mã khôi phục'} placeholder={lang === 'en' ? 'Enter recovery code' : 'Nhập mã khôi phục'} autoCapitalize={'characters'}
          autoCorrect={false} value={code} editable={!busy} onChangeText={setCode} />
        <DetailButton label={tl('recoverBtn')} disabled={busy || !code.trim()}
          onPress={() => void run(() => pullAndReplace(() => session.recover(code.trim())))} />
      </DetailCard>
    </>}
    {error && <DetailText>{error}</DetailText>}
    {user && <DetailButton label={td('dataButton')} disabled={busy} onPress={() => void run(async () => {
      await Share.share({ title: lang === 'en' ? 'Bé Cu Tít data' : 'Dữ liệu Bé Cu Tít', message: await session.exportData() });
    })} />}
    <DetailButton label={tl('dataSection')} onPress={() => open('/xoa-tai-khoan')} />
  </DetailPage>;
}

export function LockedAccountPage({ onBack, open }: SubRouteProps) {
  const td = dataMessages.useT();
  const tp = pagesMessages.useT();
  const lang = useUiLanguage();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try { await action(); }
    catch (error) { setNotice(authErrorMessage(error)); }
    finally { setBusy(false); }
  };
  return <DetailPage title={lang === 'en' ? tp('lockedTitle') : 'Tài khoản bị khóa'} onBack={onBack}>
    <DetailCard>
      <DetailText>{td('lockedBody')}</DetailText>
      <DetailText>{td('lockedContact')}</DetailText>
      <DetailButton label={td('lockedCheck')} disabled={busy} onPress={() => void run(async () => {
        await session.identities();
        setNotice(td('lockedOpened'));
      })} />
      <DetailButton label={td('terms')} onPress={() => open('/dieu-khoan')} />
      {notice && <DetailText>{notice}</DetailText>}
    </DetailCard>
    <DetailCard>
      <DetailButton label={td('dataButton')} disabled={busy} onPress={() => void run(async () => {
        await Share.share({ title: lang === 'en' ? 'Bé Cu Tít data' : 'Dữ liệu Bé Cu Tít', message: await session.exportData() });
      })} />
      <DetailText>{td('lockedLogoutAsk')}</DetailText>
      <DetailButton label={td('lockedLogout')} disabled={busy}
        onPress={() => void run(async () => { await logout(); open('/'); })} />
      <DetailButton label={td('lockedDelete')} onPress={() => open('/xoa-tai-khoan')} />
    </DetailCard>
  </DetailPage>;
}
