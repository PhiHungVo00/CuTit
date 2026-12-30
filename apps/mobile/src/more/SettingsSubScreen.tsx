/**
 * Màn Cài đặt (`/cai-dat`) — dựng theo web `SettingsIndex.tsx` + `UpdateCheckRow.tsx`
 * (`apps/mfe-learner/src/settings/`, `packages/ui/src/cu/cu-social.css`, `cu-settings.css`)
 * và ảnh mẫu `_ref/03-cai-dat.png`.
 */
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { request } from '@vietlearning/api-client';
import { VoiceListResponseSchema } from '@vietlearning/contracts/api/endpoints';
import {
  getSpeechPreferences,
  playSample,
  setSpeechPreferences,
  speechVoices,
  type Dialect,
  type SpeechPreferences,
} from '../audio/playSample';
import { learnerFullMessages, settingsFullMessages } from '../i18n/learner';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { CuIcon, type CuIconId } from '../ui/CuIcon';
import { MoreBackButton, MoreIcon, MoreZoneHeader } from './MoreParts';
import type { SubRouteProps } from './index';
import { ExerciseSettings } from './SettingsPages';
import { SyncLine } from './SyncLine';
import { updateDeviceSettings, useDeviceSettings } from './deviceSettings';
import { PrefRadioGroup, QuietButton, SettingPaper, WebSlider } from './WebControls';
import { getAppVersion } from '../update/appInfo';
import { type CheckResult } from '../update/scheduler';
import { engine } from '../update/start';
import { updateRowMessages } from '../update/updateI18n';

type SettingGroupKey =
  | 'giao-dien'
  | 'ngon-ngu'
  | 'hoc'
  | 'am-thanh'
  | 'chuyen-dong'
  | 'quyen-rieng-tu'
  | 'tai-khoan';

interface SettingRowItem {
  key: SettingGroupKey | 'huong-dan';
  route: string;
  icon: CuIconId | 'sparkle';
}

const SETTING_ROWS: readonly SettingRowItem[] = [
  { key: 'giao-dien', route: '/cai-dat/giao-dien', icon: 'sun' },
  { key: 'ngon-ngu', route: '/cai-dat/ngon-ngu', icon: 'chat' },
  { key: 'hoc', route: '/cai-dat/hoc', icon: 'book' },
  { key: 'am-thanh', route: '/cai-dat/am-thanh', icon: 'mic' },
  { key: 'chuyen-dong', route: '/cai-dat/chuyen-dong', icon: 'repeat' },
  { key: 'quyen-rieng-tu', route: '/cai-dat/quyen-rieng-tu', icon: 'lock' },
  { key: 'tai-khoan', route: '/cai-dat/tai-khoan', icon: 'user' },
  { key: 'huong-dan', route: '/huong-dan', icon: 'sparkle' },
];

export function SettingsSubScreen({ onBack, open }: SubRouteProps) {
  const t = settingsFullMessages.useT();
  const tu = updateRowMessages.useT();
  const [checkState, setCheckState] = useState<CheckResult | { kind: 'checking' } | null>(null);
  const checking = checkState?.kind === 'checking';
  const version = getAppVersion();
  const updateHint = checkState?.kind === 'checking'
    ? tu('checking')
    : checkState?.kind === 'latest'
      ? tu('latest')
      : checkState?.kind === 'unsupported'
        ? tu('unsupported')
        : checkState?.kind === 'failed'
        ? tu('failed')
        : checkState?.kind === 'available'
          ? (checkState.version ? tu('available', { version: checkState.version }) : tu('availableNoVersion'))
          : tu('version', { version });

  const handleCheckUpdate = async () => {
    if (checking) return;
    setCheckState({ kind: 'checking' });
    let result: CheckResult;
    try {
      result = await engine.checkNow();
    } catch {
      result = { kind: 'failed' };
    }
    setCheckState(result);
  };

  return (
    <ScrollView
      testID="settings-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <MoreZoneHeader
        zone="passport"
        eyebrow={t('settingsEyebrow')}
        title={t('settingsTitle')}
        marginBottom={12}
      />

      <View style={styles.backWrap}>
        <MoreBackButton
          testID="settings-back"
          label={t('settingsToProfile')}
          onPress={onBack}
        />
      </View>

      {/* Thẻ .card.setting-paper */}
      <View style={styles.paper}>
        <View style={styles.insetHead}>
          <View style={styles.insetCopy}>
            <Text style={styles.insetEyebrow}>{t('settingsPaperEyebrow')}</Text>
            <Text style={styles.insetTitle}>{t('settingsHeadline')}</Text>
          </View>
          <View style={styles.insetProp} pointerEvents="none">
            <MoreIcon id="dial-control-prop" width={48} height={42} />
          </View>
        </View>

        <View accessibilityRole="menu" style={styles.list}>
          {SETTING_ROWS.map(row => {
            const label = row.key === 'huong-dan' ? t('learnerGuide') : t(`group.${row.key}`);
            const hint = row.key === 'huong-dan' ? t('learnerGuideHint') : t(`group.${row.key}.hint`);
            return (
            <Pressable
              key={row.key}
              testID={`settings-row-${row.key}`}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${hint}`}
              onPress={() => open(row.route)}
              style={({ pressed }) => [
                styles.row,
                pressed && styles.rowPressed,
              ]}
            >
              <View style={styles.rowIcon}>
                {row.icon === 'sparkle' ? (
                  <MoreIcon id="sparkle" size={25} />
                ) : (
                  <CuIcon id={row.icon} size={25} />
                )}
              </View>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{label}</Text>
                <Text style={styles.rowHint}>{hint}</Text>
              </View>
              <Text style={styles.chev} accessible={false}>
                ›
              </Text>
            </Pressable>
            );
          })}

          {/* Hàng Kiểm tra cập nhật — khớp UpdateCheckRow.tsx (không có ›) */}
          <Pressable
            testID="settings-row-update"
            accessibilityRole="button"
            accessibilityLabel={tu('label')}
            accessibilityState={{ busy: checking }}
            disabled={checking}
            onPress={() => void handleCheckUpdate()}
            style={({ pressed }) => [
              styles.row,
              styles.rowLast,
              pressed && styles.rowPressed,
            ]}
          >
            <View style={styles.rowIcon}>
              <MoreIcon id="update" size={25} />
            </View>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{tu('label')}</Text>
              <Text accessibilityLiveRegion="polite" style={styles.rowHint}>
                {updateHint}
              </Text>
            </View>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

export function StudySettingsSubScreen({ onBack }: SubRouteProps) {
  const ts = settingsFullMessages.useT();
  const tl = learnerFullMessages.useT();
  const lang = useUiLanguage();
  const [prefs, setPrefs] = useState<SpeechPreferences>();
  const settings = useDeviceSettings();
  const [error, setError] = useState('');
  const [speakError, setSpeakError] = useState<string | null>(null);
  const [remoteVoices, setRemoteVoices] = useState<Array<{ id: string; name: string; dialect: Dialect }> | null>(null);
  const apply = (patch: Parameters<typeof updateDeviceSettings>[0]) => {
    setError('');
    void updateDeviceSettings(patch).catch(() =>
      setError(lang === 'en' ? 'Could not save settings.' : 'Chưa lưu được cài đặt.'),
    );
  };
  useEffect(() => {
    void getSpeechPreferences().then(setPrefs);
  }, []);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void request('/v1/speech/voices', {
      schema: VoiceListResponseSchema,
      signal: controller.signal,
    })
      .then(list => {
        if (!active || !list.length) return;
        setRemoteVoices(
          list.map(v => ({ id: v.id, name: v.name, dialect: v.dialect as Dialect })),
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const update = (next: SpeechPreferences) => {
    setSpeechPreferences(next);
    setPrefs(next);
  };

  const formatSpeed = (speed: number) => `${speed.toFixed(2).replace(/\.?0+$/, '')}×`;
  const voiceName = (id: string, fallback: string) => {
    if (lang === 'en') {
      if (id === 'vi-VN-Standard-A') return 'Northern female (Hanoi)';
      if (id === 'vi-VN-Standard-B') return 'Northern male (Hanoi)';
      if (id === 'vi-VN-Standard-C') return 'Southern female (Saigon)';
      if (id === 'vi-VN-Standard-D') return 'Central female (Huế)';
    }
    return fallback;
  };
  const tryLabel = tl('tryVoice').replace(/^[^\p{L}\p{N}]+/u, '').trim();
  const allVoices =
    remoteVoices ??
    (['north', 'central', 'south'] as Dialect[]).flatMap(dialect =>
      speechVoices[dialect].map(v => ({ id: v.id, name: voiceName(v.id, v.name), dialect })),
    );
  const voicesForDialect = prefs
    ? allVoices.filter(v => v.dialect === prefs.dialect)
    : [];
  const shownVoices = voicesForDialect.length ? voicesForDialect : allVoices;

  const listen = () => {
    setSpeakError(null);
    void playSample(
      'Xin chào, mình là Bé Cu Tít. Hôm nay mình cùng học tiếng Việt nhé!',
      {
        baseRate: 1,
        onUnavailable: () => setSpeakError(tl('voiceFailed')),
      },
    ).catch((err: unknown) => {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'interrupted') return;
      setSpeakError(code === 'no-vietnamese-voice' ? tl('noViVoice') : tl('voiceFailed'));
    });
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <MoreZoneHeader
        zone="passport"
        eyebrow={ts('settingsEyebrow')}
        title={ts('group.hoc')}
        marginBottom={12}
      />
      <View style={styles.backWrap}>
        <MoreBackButton label={ts('settingsBack')} onPress={onBack} />
      </View>
      <SyncLine />
      {prefs ? (
        <SettingPaper>
          <View style={styles.studySection}>
            <Text style={styles.studyHeading}>{tl('voiceSection')}</Text>
            <PrefRadioGroup
              legend={tl('dialectLegend')}
              value={prefs.dialect}
              options={(['north', 'central', 'south'] as Dialect[]).map(dialect => ({
                value: dialect,
                label: tl(`dialect.${dialect}`),
              }))}
              onChange={dialect => {
                const first = allVoices.find(v => v.dialect === dialect);
                const keep = allVoices.some(v => v.id === prefs.voiceId && v.dialect === dialect);
                update({
                  ...prefs,
                  dialect,
                  voiceId: keep ? prefs.voiceId : (first?.id ?? speechVoices[dialect][0].id),
                });
              }}
            />
            <PrefRadioGroup
              legend={tl('voiceLegend')}
              value={prefs.voiceId}
              options={shownVoices.map(voice => ({
                value: voice.id,
                label: voiceName(voice.id, voice.name),
              }))}
              onChange={voiceId => update({ ...prefs, voiceId })}
            />
            <WebSlider
              testID="study-speed-slider"
              label={tl('speed')}
              valueText={formatSpeed(prefs.speed)}
              value={prefs.speed}
              min={0.5}
              max={2}
              step={0.25}
              accessibilityValueText={tl('speedValue', { n: prefs.speed })}
              onValueChange={speed => update({ ...prefs, speed })}
            />
            <QuietButton
              testID="study-try-voice"
              fullWidth
              icon={<MoreIcon id="speaker" size={18} />}
              label={tryLabel}
              onPress={listen}
            />
            {speakError ? (
              <Text accessibilityRole="alert" style={styles.speakError}>
                {speakError}
              </Text>
            ) : null}
          </View>

          <View style={styles.studySection}>
            <Text style={styles.studyHeading}>{tl('tutorSection')}</Text>
            <PrefRadioGroup
              legend={tl('personaLegend')}
              value={settings.persona}
              options={[
                {
                  value: 'be_cu_tit',
                  label: 'Bé Cu Tít',
                  hint: tl('persona.be_cu_tit.hint'),
                },
                {
                  value: 'co_giao',
                  label: tl('persona.co_giao'),
                  hint: tl('persona.co_giao.hint'),
                },
              ]}
              onChange={persona => apply({ persona })}
            />
            <PrefRadioGroup
              legend={tl('correctionLegend')}
              value={settings.correctionLevel}
              options={[
                {
                  value: 'gentle',
                  label: tl('correction.gentle'),
                  hint: tl('correction.gentle.hint'),
                },
                {
                  value: 'strict',
                  label: tl('correction.strict'),
                  hint: tl('correction.strict.hint'),
                },
                {
                  value: 'off',
                  label: tl('correction.off'),
                  hint: tl('correction.off.hint'),
                },
              ]}
              onChange={correctionLevel => apply({ correctionLevel })}
            />
          </View>

          {error ? <Text style={styles.studyError}>{error}</Text> : null}
          <ExerciseSettings />
        </SettingPaper>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  content: {
    paddingHorizontal: 13,
    paddingTop: 14,
    paddingBottom: 24,
  },
  backWrap: {
    marginBottom: 8,
  },
  paper: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 16,
    paddingBottom: 6,
    overflow: 'hidden',
  },
  insetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: theme.colors.zonePassport,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 14,
    minHeight: 65,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 24,
  },
  insetCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  insetEyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.3,
    textTransform: 'uppercase',
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  insetTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 23,
    lineHeight: 27,
    letterSpacing: -0.25,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  insetProp: {
    width: 48,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  studySection: { gap: 12 },
  studyHeading: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  studyError: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13.5,
    color: theme.colors.dangerInk,
  },
  list: {
    width: '100%',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 57,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  rowPressed: {
    backgroundColor: theme.colors.surface2,
  },
  rowIcon: {
    width: 25,
    height: 25,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  rowHint: {
    fontFamily: theme.fonts.body,
    fontSize: 11,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    marginTop: 1,
    includeFontPadding: false,
  },
  chev: {
    fontFamily: theme.fonts.displayBold,
    fontSize: 24,
    lineHeight: 24,
    color: theme.colors.inkMuted,
    width: 14,
    textAlign: 'center',
    includeFontPadding: false,
  },
  speakError: {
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
