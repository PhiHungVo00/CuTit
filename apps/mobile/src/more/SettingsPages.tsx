import { shareAccountExport } from '../auth/accountExport';
import { copySensitive } from '../auth/sensitiveClipboard';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Linking, StyleSheet, Text, View } from 'react-native';
import { authErrorMessage, session, type AuthUser } from '../auth/session';
import { setUiLanguage, useUiLanguage } from '../i18n';
import { learnerFullMessages, settingsFullMessages } from '../i18n/learner';
import { accountMessages, dataMessages } from '../i18n/account';
import { pagesMessages } from '../i18n/help';
import { cancelSignOut, flush, pullAndReplace, requestSignOut, signOutKeepLocal, syncNow, useSyncStatus } from '../sync/syncEngine';
import { theme } from '../theme';
import { type CuIconId } from '../ui/CuIcon';
import { DetailPage } from './DetailParts';
import {
  PrefRadioGroup,
  PrimaryButton,
  QuietButton,
  SettingPaper,
  SettingSwitchRow,
  WebField,
  WebSlider,
} from './WebControls';
import {
  updateDeviceSettings,
  useDeviceSettings,
  type MusicChoice,
  type ThemeChoice,
} from './deviceSettings';
import type { SubRouteProps } from './index';
import { AccountSecurity } from './AccountSecurity';
import { EventPrivacyPage } from './EventPrivacyPage';
import { BlockedUsersPage } from './BlockedUsersPage';
import { SyncLine } from './SyncLine';
import { getLearningState } from '../lesson/learningStore';
import { AnnouncementPushCard, SocialPushCard } from '../push/PushPromptCard';
import { isEventSharingEnabled, resolveFriendActivityFlags, type FriendActivityFlags } from '../friends/featureFlags';
import { loadFriendActivityFlags } from '../friends/friendsApi';
import { useSocialChatAvailable } from '../friends/SocialRoutes';

const THEMES: readonly ThemeChoice[] = ['light', 'dark', 'system'];
const TRACKS: readonly MusicChoice[] = ['rotate', 'sang-lang', 'chieu-dong', 'trau-ve'];

async function downloadAccountData(): Promise<boolean> {
  if (!(await session.info())) return false;
  await flush().catch(() => undefined);
  return shareAccountExport();
}

/** Giữ tên export cho caller cũ, vẽ bằng công tắc web `SettingSwitchRow`. */
export function SettingSwitch({
  label,
  hint,
  icon,
  value,
  disabled,
  last,
  testID,
  onChange,
}: {
  label: string;
  hint?: string;
  icon: CuIconId | 'sparkle';
  value: boolean;
  disabled?: boolean;
  last?: boolean;
  testID?: string;
  onChange(value: boolean): void;
}) {
  return (
    <SettingSwitchRow
      testID={testID}
      icon={icon}
      label={label}
      hint={hint}
      checked={value}
      disabled={disabled}
      last={last}
      onChange={onChange}
    />
  );
}

export function ExerciseSettings() {
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const settings = useDeviceSettings();
  const [error, setError] = useState('');
  const saveErr = lang === 'en' ? 'Could not save settings.' : 'Chưa lưu được cài đặt.';
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{ts('exercisesSection')}</Text>
      <View style={styles.switchList}>
        <SettingSwitchRow
          icon="chat"
          label={ts('listeningExercises')}
          hint={ts('listeningExercisesHint')}
          checked={settings.listening}
          onChange={listening =>
            void updateDeviceSettings({ listening }).catch(() => setError(saveErr))
          }
        />
        <SettingSwitchRow
          icon="mic"
          testID="setting-speaking"
          label={ts('speakingExercises')}
          hint={ts('speakingExercisesHint')}
          checked={settings.speaking}
          last
          onChange={speaking =>
            void updateDeviceSettings({ speaking }).catch(() => setError(saveErr))
          }
        />
      </View>
      <Text style={styles.note}>{ts('deviceOnly')}</Text>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
}

export function AppearancePage({ onBack }: SubRouteProps) {
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const settings = useDeviceSettings();
  const [error, setError] = useState('');
  const choose = (next: ThemeChoice) => {
    setError('');
    void updateDeviceSettings({ theme: next }).catch(() =>
      setError(lang === 'en' ? 'Could not save settings.' : 'Chưa lưu được cài đặt.'),
    );
  };
  return (
    <DetailPage
      title={ts('group.giao-dien')}
      eyebrow={ts('settingsEyebrow')}
      back={ts('settingsBack')}
      withArrowIcon={false}
      onBack={onBack}
    >
      <SettingPaper>
        <PrefRadioGroup
          legend={ts('themeLegend')}
          value={settings.theme}
          options={THEMES.map(value => ({
            value,
            label: ts(`theme.${value}`),
            testID: `theme-${value}`,
          }))}
          onChange={choose}
        />
        <Text style={styles.note}>{ts('deviceOnly')}</Text>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
      </SettingPaper>
    </DetailPage>
  );
}

export function LanguagePage({ onBack }: SubRouteProps) {
  const ts = settingsFullMessages.useT();
  const tl = learnerFullMessages.useT();
  const lang = useUiLanguage();
  const [error, setError] = useState('');
  const choose = (next: 'en' | 'vi') => {
    setError('');
    void setUiLanguage(next).catch(() =>
      setError(lang === 'en' ? 'Could not save settings.' : 'Chưa lưu được cài đặt.'),
    );
  };
  return (
    <DetailPage
      title={ts('group.ngon-ngu')}
      eyebrow={ts('settingsEyebrow')}
      back={ts('settingsBack')}
      withArrowIcon={false}
      onBack={onBack}
    >
      <SettingPaper>
        <SyncLine />
        <PrefRadioGroup
          legend={tl('uiLangLegend')}
          value={lang}
          options={[
            { value: 'en', label: 'English', testID: 'lang-en' },
            { value: 'vi', label: 'Tiếng Việt', testID: 'lang-vi' },
          ]}
          onChange={choose}
        />
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
      </SettingPaper>
    </DetailPage>
  );
}

export function SoundPage({ onBack }: SubRouteProps) {
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const settings = useDeviceSettings();
  const [error, setError] = useState('');
  const apply = (patch: Parameters<typeof updateDeviceSettings>[0]) => {
    setError('');
    void updateDeviceSettings(patch).catch(() =>
      setError(lang === 'en' ? 'Could not save settings.' : 'Chưa lưu được cài đặt.'),
    );
  };
  return (
    <DetailPage
      title={ts('group.am-thanh')}
      eyebrow={ts('settingsEyebrow')}
      back={ts('settingsBack')}
      withArrowIcon={false}
      onBack={onBack}
    >
      <SettingPaper>
        <View style={styles.switchList}>
          <SettingSwitchRow
            icon="sparkle"
            label={ts('sfx')}
            checked={settings.sfx}
            onChange={sfx => apply({ sfx })}
          />
          <SettingSwitchRow
            icon="repeat"
            label={ts('haptics')}
            checked={settings.haptics}
            onChange={haptics => apply({ haptics })}
          />
          <SettingSwitchRow
            icon="mic"
            label={ts('music')}
            checked={settings.music}
            last
            onChange={music => apply({ music })}
          />
        </View>
        <PrefRadioGroup
          legend={ts('musicTrackLegend')}
          value={settings.musicTrack}
          options={TRACKS.map(track => ({
            value: track,
            label: ts(`track.${track}`),
            testID: `sound-track-${track}`,
          }))}
          onChange={musicTrack => apply({ musicTrack })}
        />
        <WebSlider
          testID="sound-volume-slider"
          label={ts('musicVolume')}
          value={settings.musicVolume}
          min={0}
          max={1}
          step={0.05}
          disabled={!settings.music}
          accessibilityValueText={`${Math.round(settings.musicVolume * 100)}%`}
          onValueChange={musicVolume => apply({ musicVolume })}
        />
        <Text style={styles.note}>{ts('deviceOnly')}</Text>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
      </SettingPaper>
    </DetailPage>
  );
}

export function MotionPage({ onBack }: SubRouteProps) {
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const settings = useDeviceSettings();
  const [system, setSystem] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (active) setSystem(value);
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystem);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return (
    <DetailPage
      title={ts('group.chuyen-dong')}
      eyebrow={ts('settingsEyebrow')}
      back={ts('settingsBack')}
      withArrowIcon={false}
      onBack={onBack}
    >
      <SettingPaper>
        <SettingSwitchRow
          icon="repeat"
          label={ts('reducedMotion')}
          hint={ts('reducedMotionHint')}
          checked={system || settings.reducedMotion}
          disabled={system}
          last
          onChange={reducedMotion =>
            void updateDeviceSettings({ reducedMotion }).catch(() =>
              setError(lang === 'en' ? 'Could not save settings.' : 'Chưa lưu được cài đặt.'),
            )
          }
        />
        <Text style={styles.note}>{ts('deviceOnly')}</Text>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
      </SettingPaper>
    </DetailPage>
  );
}

export function PrivacySettingsPage(props: SubRouteProps) {
  const { onBack, open, route } = props;
  const ts = settingsFullMessages.useT();
  const tl = learnerFullMessages.useT();
  const td = dataMessages.useT();
  const tp = pagesMessages.useT();
  const lang = useUiLanguage();
  const settings = useDeviceSettings();
  const [error, setError] = useState('');
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloadMsg, setDownloadMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  // Vừa rút lại hoặc đã từng hỏi trước đó thì mục vẫn đứng yên ở trạng thái tắt.
  const [revoked, setRevoked] = useState<Partial<typeof settings>>({});
  const liveAsked = Boolean(settings.liveConsentAsked || settings.liveConsent || revoked.liveConsent === false);
  const liveVideoAsked = Boolean(settings.liveVideoConsentAsked || settings.liveVideoConsent || revoked.liveVideoConsent === false);
  // Chỉ tài khoản mới chặn được ai. Không theo cờ tạm tắt chat: bỏ chặn luôn mở. Không tạo khách.
  const [hasAccount, setHasAccount] = useState(false);
  useEffect(() => {
    let active = true;
    void session
      .info()
      .then(info => {
        if (active) setHasAccount(info?.kind === 'account');
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const isBoardSubpage = Boolean(route && /[?&]muc=bang-diem(?:&|$)/.test(route));
  const chatAvailable = useSocialChatAvailable(!isBoardSubpage);
  const [activityFlags, setActivityFlags] = useState<FriendActivityFlags>();

  useEffect(() => {
    if (isBoardSubpage || chatAvailable !== true) {
      setActivityFlags(undefined);
      return;
    }
    const controller = new AbortController();
    void loadFriendActivityFlags(controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setActivityFlags(result);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [isBoardSubpage, chatAvailable]);

  if (isBoardSubpage) {
    return <EventPrivacyPage {...props} />;
  }
  if (route && /[?&]muc=da-chan(?:&|$)/.test(route)) {
    return <BlockedUsersPage {...props} />;
  }

  const resolvedFlags = resolveFriendActivityFlags(activityFlags);
  const showEventSharing = isEventSharingEnabled(chatAvailable === true, resolvedFlags);
  const showDiligenceNote = chatAvailable === true && resolvedFlags.diligenceEnabled;

  const revoke = (patch: Partial<typeof settings>) => {
    setError('');
    setRevoked(current => ({ ...current, ...patch }));
    void updateDeviceSettings(patch).catch(() =>
      setError(lang === 'en' ? 'Could not save settings.' : 'Chưa lưu được cài đặt.'),
    );
  };

  const downloadData = async () => {
    if (downloadBusy) return;
    setDownloadBusy(true);
    setDownloadMsg(null);
    try {
      const saved = await downloadAccountData();
      setDownloadMsg({ kind: 'ok', text: td(saved ? 'dataDone' : 'dataNone') });
    } catch (err) {
      const kind = (err as { kind?: string } | null)?.kind;
      setDownloadMsg({
        kind: 'error',
        text: td(kind === 'offline' ? 'errOffline' : kind === 'quota' ? 'errQuota' : 'errData'),
      });
    } finally {
      setDownloadBusy(false);
    }
  };

  return (
    <DetailPage
      title={ts('group.quyen-rieng-tu')}
      eyebrow={ts('settingsEyebrow')}
      back={ts('settingsBack')}
      withArrowIcon={false}
      onBack={onBack}
    >
      <SettingPaper>
        {showEventSharing ? (
          <QuietButton
            testID="privacy-what-others-see"
            fullWidth
            label={lang === 'en' ? 'What others see' : 'Người khác thấy gì'}
            onPress={() => open('/cai-dat/quyen-rieng-tu?muc=bang-diem')}
          />
        ) : null}
        {hasAccount && <QuietButton
          testID="privacy-blocked"
          fullWidth
          label={lang === 'en' ? 'Blocked people' : 'Người đã chặn'}
          onPress={() => open('/cai-dat/quyen-rieng-tu?muc=da-chan')}
        />}
        <Text style={styles.note}>{tl('privacyAi')}</Text>
        <Text style={styles.note}>{tl('privacyLocal')}</Text>
        {showDiligenceNote ? (
          <Text style={styles.note}>{lang === 'en'
            ? 'When you turn on sharing in Study habits and have agreed to send your voice, tone practice recordings go to the Bé Cu Tít server for scoring. They are deleted right after scoring and never sent to AI; the server only keeps whether each answer was right.'
            : 'Khi bạn bật chia sẻ ở Chăm chỉ và đã đồng ý gửi giọng nói, bản ghi luyện thanh được gửi lên máy chủ Bé Cu Tít để chấm. Bản ghi bị xóa ngay sau khi chấm, không gửi cho AI; máy chủ chỉ lưu đúng hay sai.'}</Text>
        ) : null}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{tl('consentHeading')}</Text>
          <View style={styles.switchList}>
            <SettingSwitchRow
              icon="mic"
              label={tl('consent.voice')}
              hint={settings.voiceConsent ? tl('consentOn') : tl('consentOff')}
              checked={settings.voiceConsent}
              disabled={!settings.voiceConsent}
              onChange={() => revoke({ voiceConsent: false })}
            />
            <SettingSwitchRow
              icon="camera"
              label={tl('consent.camera')}
              hint={settings.cameraConsent ? tl('consentOn') : tl('consentOff')}
              checked={settings.cameraConsent}
              disabled={!settings.cameraConsent}
              last={!liveAsked && !liveVideoAsked}
              onChange={() => revoke({ cameraConsent: false })}
            />
            {/* Web chỉ hiện hai mục gọi trực tiếp khi đã từng hỏi. */}
            {liveAsked && <SettingSwitchRow
              icon="mic"
              label={tl('consent.live')}
              hint={settings.liveConsent ? tl('consentOn') : tl('consentOff')}
              checked={settings.liveConsent}
              disabled={!settings.liveConsent}
              last={!liveVideoAsked}
              onChange={() => revoke({ liveConsent: false })}
            />}
            {liveVideoAsked && <SettingSwitchRow
              icon="camera"
              label={tl('consent.liveVideo')}
              hint={settings.liveVideoConsent ? tl('consentOn') : tl('consentOff')}
              checked={settings.liveVideoConsent}
              disabled={!settings.liveVideoConsent}
              last
              onChange={() => revoke({ liveVideoConsent: false })}
            />}
          </View>
        </View>
        <Text style={styles.note}>{tl('consentRevokeHint')}</Text>
        <SocialPushCard revokeOnly />
        <AnnouncementPushCard />
        <View style={styles.downloadCard}>
          <Text style={styles.sectionTitle}>{td('dataTitle')}</Text>
          <Text style={styles.note}>{td('dataHint')}</Text>
          <QuietButton
            testID="privacy-download-data"
            fullWidth
            label={downloadBusy ? td('dataBusy') : td('dataButton')}
            disabled={downloadBusy}
            onPress={() => void downloadData()}
          />
          {downloadMsg ? (
            <Text
              style={
                downloadMsg.kind === 'error' ? styles.errorBox : styles.noticeBox
              }
            >
              {downloadMsg.text}
            </Text>
          ) : null}
        </View>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        <QuietButton
          fullWidth
          label={lang === 'en' ? 'Manage mic & camera permissions' : 'Quản lý quyền micro và camera'}
          onPress={() => {
            void Linking.openSettings().catch(() => undefined);
          }}
        />
        <QuietButton
          fullWidth
          label={tl('privacyPolicy')}
          onPress={() => open('/quyen-rieng-tu')}
        />
        <QuietButton
          fullWidth
          label={tp('termsTitle')}
          onPress={() => open('/dieu-khoan')}
        />
      </SettingPaper>
    </DetailPage>
  );
}

export function AccountPage({ onBack, open }: SubRouteProps) {
  const ts = settingsFullMessages.useT();
  const tl = learnerFullMessages.useT();
  const ta = accountMessages.useT();
  const td = dataMessages.useT();
  const lang = useUiLanguage();
  const sync = useSyncStatus();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const read = () => {
      void session
        .info()
        .then(info => {
          if (active) setUser(info);
        })
        .catch(err => {
          if (active) setError(authErrorMessage(err));
        });
    };
    const off = session.onUserChange(read);
    read();
    return () => {
      active = false;
      off();
    };
  }, []);

  const run = async (operation: () => Promise<string | void | unknown>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const message = await operation();
      setUser(await session.info());
      setCode('');
      setCopied(false);
      if (typeof message === 'string' && message) setNotice(message);
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const formattedTime = sync.lastSyncAt
    ? new Date(sync.lastSyncAt).toLocaleTimeString(lang === 'en' ? 'en-US' : 'vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;
  const syncLine = sync.syncing
    ? tl('syncing')
    : sync.error
      ? tl('syncOffline')
      : sync.pending > 0
        ? tl('syncPending', { n: sync.pending })
        : formattedTime
          ? tl('syncDone', { time: formattedTime })
          : tl('syncNever');

  const canRecover = code.replace(/[\s-]/g, '').length >= 16;

  return (
    <DetailPage
      title={ts('group.tai-khoan')}
      eyebrow={ts('settingsEyebrow')}
      back={ts('settingsBack')}
      withArrowIcon={false}
      onBack={onBack}
    >
      {user?.kind === 'account' ? (
        <>
          <AccountSecurity key={user.userId} hasPassword={user.providers.includes('password')} open={open} />
          <SettingPaper>
            <Text style={styles.cardHeading}>{ta('acctSync')}</Text>
            <Text style={styles.note}>{syncLine}</Text>
            <QuietButton
              testID="account-sync-now"
              fullWidth
              label={sync.syncing ? tl('syncing') : tl('syncNow')}
              disabled={busy || sync.syncing}
              onPress={() => void run(async () => { await syncNow(); })}
            />
          </SettingPaper>
          <SettingPaper>
            <Text style={styles.cardHeading}>{ta('logoutTitle')}</Text>
            <Text style={styles.body}>{ta('logoutHint')}</Text>
            {sync.signOutPending ? (
              <>
                <Text style={styles.note}>{sync.pending
                  ? ta('logoutWaiting', { n: sync.pending }) : ta('logoutWaitingNone')}</Text>
                <QuietButton fullWidth label={ta('logoutCancel')} disabled={busy}
                  onPress={() => void run(cancelSignOut)} />
              </>
            ) : (
              <>
                <QuietButton fullWidth label={ta('logoutBtn')} disabled={busy}
                  onPress={() => void run(async () => { if (await requestSignOut(false)) open('/'); })} />
                <QuietButton fullWidth label={ta('logoutEverywhere')} disabled={busy}
                  onPress={() => void run(async () => { if (await requestSignOut(true)) open('/'); })} />
              </>
            )}
          </SettingPaper>
        </>
      ) : (
        <>
          <SettingPaper>
            <Text style={styles.body}>{ta('guestAcctBody')}</Text>
            <PrimaryButton
              fullWidth
              label={ta('profileSignIn')}
              onPress={() => open('/dang-nhap')}
            />
          </SettingPaper>

          <SettingPaper>
            <Text style={styles.cardHeading}>{tl('accountSection')}</Text>
            <Text style={styles.label}>{tl('recoveryLabel')}</Text>
            {user?.recoveryCode ? (
              <>
                <View style={styles.codeBox}>
                  <Text selectable style={styles.codeText}>
                    {user.recoveryCode}
                  </Text>
                </View>
                <QuietButton
                  fullWidth
                  label={copied ? tl('copied') : tl('copy')}
                  onPress={() => {
                    copySensitive(user.recoveryCode ?? '');
                    setCopied(true);
                  }}
                />
                <Text style={styles.note}>{tl('recoveryHint')}</Text>
              </>
            ) : (
              <>
                <Text style={styles.note}>{tl('accountNone')}</Text>
                <QuietButton
                  fullWidth
                  label={tl('accountCreate')}
                  disabled={busy}
                  onPress={() => void run(() => session.getToken())}
                />
              </>
            )}

            <Text style={styles.note}>{syncLine}</Text>
            <QuietButton
              testID="account-sync-now"
              fullWidth
              label={sync.syncing ? tl('syncing') : tl('syncNow')}
              disabled={busy || sync.syncing}
              onPress={() => void run(async () => { await syncNow(); })}
            />

            <View style={styles.divider} />

            <Text style={styles.subHeading}>{tl('recoverTitle')}</Text>
            <Text style={styles.label}>{tl('recoverInput')}</Text>
            <WebField
              accessibilityLabel={tl('recoverInput')}
              placeholder="XXXX-XXXX-XXXX-XXXX"
              autoCapitalize="characters"
              autoCorrect={false}
              value={code}
              editable={!busy}
              maxLength={40}
              onChangeText={setCode}
              style={styles.codeInput}
            />
            <Text style={styles.note}>{tl('recoverWarn')}</Text>
            <QuietButton
              fullWidth
              label={tl('recoverBtn')}
              disabled={busy || !canRecover}
              onPress={() =>
                void run(async () => {
                  await pullAndReplace(() => session.recover(code.trim()));
                  return tl('recoverOk', { n: Object.keys(getLearningState().srs).length });
                })
              }
            />
          </SettingPaper>
        </>
      )}

      {notice ? <Text accessibilityLiveRegion="polite" style={styles.noticeBox}>{notice}</Text> : null}
      {error ? <Text style={styles.errorBox}>{error}</Text> : null}

      <SettingPaper>
        <Text style={styles.cardHeading}>{tl('dataSection')}</Text>
        <Text style={styles.body}>{tl('dataHint')}</Text>
        {user ? (
          <QuietButton
            fullWidth
            label={td('dataButton')}
            disabled={busy}
            onPress={() =>
              void run(async () => {
                const saved = await downloadAccountData();
                return td(saved ? 'dataDone' : 'dataNone');
              })
            }
          />
        ) : null}
        <QuietButton
          fullWidth
          label={tl('resetAsk')}
          onPress={() => open('/xoa-tai-khoan')}
        />
      </SettingPaper>
    </DetailPage>
  );
}

export function LockedAccountPage({ onBack, open }: SubRouteProps) {
  const td = dataMessages.useT();
  const tp = pagesMessages.useT();
  const lang = useUiLanguage();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [opened, setOpened] = useState(false);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      await action();
    } catch (error) {
      setNotice(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <DetailPage title={tp('lockedTitle')} back={tp('back')} onBack={onBack}>
      <SettingPaper>
        <Text style={styles.body}>{td('lockedBody')}</Text>
        <Text style={styles.note}>{td('lockedContact')}</Text>
        <QuietButton
          fullWidth
          label={td('lockedCheck')}
          disabled={busy}
          onPress={() =>
            void run(async () => {
              const active = await flush({ pull: true });
              setOpened(active);
              setNotice(td(active ? 'lockedOpened' : 'lockedStill'));
            })
          }
        />
        {opened && <PrimaryButton fullWidth label={td('lockedHome')} onPress={() => open('/')} />}
        <QuietButton fullWidth label={td('terms')} onPress={() => open('/dieu-khoan')} />
        {notice ? <Text style={styles.note}>{notice}</Text> : null}
      </SettingPaper>
      <SettingPaper>
        <QuietButton
          fullWidth
          label={td('dataButton')}
          disabled={busy}
          onPress={() =>
            void run(async () => {
              const saved = await downloadAccountData();
              setNotice(td(saved ? 'dataDone' : 'dataNone'));
            })
          }
        />
        <Text style={styles.note}>{td('lockedLogoutAsk')}</Text>
        <QuietButton
          fullWidth
          label={td('lockedLogout')}
          disabled={busy}
          onPress={() =>
            void run(async () => {
              await signOutKeepLocal();
              open('/');
            })
          }
        />
        <QuietButton fullWidth label={td('lockedDelete')} onPress={() => open('/xoa-tai-khoan')} />
      </SettingPaper>
    </DetailPage>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
  },
  sectionTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  cardHeading: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 26,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  subHeading: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  switchList: {
    width: '100%',
  },
  label: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  body: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.inkSoft,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  codeBox: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeText: {
    fontFamily: 'monospace',
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: 1.4,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  codeInput: {
    fontFamily: 'monospace',
    fontSize: 16,
  },
  divider: {
    height: 1,
    backgroundColor: theme.colors.line,
    marginVertical: 4,
  },
  downloadCard: {
    gap: 10,
    padding: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.canvas,
  },
  noticeBox: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.ink,
    backgroundColor: theme.colors.surface2,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13.5,
    color: theme.colors.dangerInk,
  },
  errorBox: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.dangerInk,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
