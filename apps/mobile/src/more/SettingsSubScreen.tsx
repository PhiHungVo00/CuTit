/**
 * Màn Cài đặt (`/cai-dat`) — dựng theo web `SettingsIndex.tsx` + `UpdateCheckRow.tsx`
 * (`apps/mfe-learner/src/settings/`, `packages/ui/src/cu/cu-social.css`, `cu-settings.css`)
 * và ảnh mẫu `_ref/03-cai-dat.png`.
 */
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  getSpeechPreferences,
  playSample,
  setSpeechPreferences,
  speechVoices,
  type Dialect,
  type SpeechPreferences,
} from '../audio/playSample';
import { theme } from '../theme';
import { CuIcon, type CuIconId } from '../ui/CuIcon';
import { MoreBackButton, MoreIcon, MoreZoneHeader } from './MoreParts';
import type { SubRouteProps } from './index';
import { ExerciseSettings } from './SettingsPages';
import { updateDeviceSettings, useDeviceSettings } from './deviceSettings';
import { DetailText } from './DetailParts';
import { request } from '@vietlearning/api-client';
import { AppVersionResponseSchema } from '@vietlearning/contracts/api/appVersion';

const APP_VERSION = '1.0';

interface SettingRowItem {
  key: string;
  route: string;
  icon: CuIconId | 'sparkle';
  label: string;
  hint: string;
}

const SETTING_ROWS: readonly SettingRowItem[] = [
  {
    key: 'giao-dien',
    route: '/cai-dat/giao-dien',
    icon: 'sun',
    label: 'Giao diện',
    hint: 'Sáng, tối hoặc theo máy',
  },
  {
    key: 'ngon-ngu',
    route: '/cai-dat/ngon-ngu',
    icon: 'chat',
    label: 'Ngôn ngữ',
    hint: 'Ngôn ngữ của ứng dụng',
  },
  {
    key: 'hoc',
    route: '/cai-dat/hoc',
    icon: 'book',
    label: 'Học',
    hint: 'Phương ngữ, giọng đọc, gia sư',
  },
  {
    key: 'am-thanh',
    route: '/cai-dat/am-thanh',
    icon: 'mic',
    label: 'Âm thanh',
    hint: 'Âm hiệu ứng, rung, nhạc nền',
  },
  {
    key: 'chuyen-dong',
    route: '/cai-dat/chuyen-dong',
    icon: 'repeat',
    label: 'Chuyển động',
    hint: 'Giảm hiệu ứng chuyển cảnh',
  },
  {
    key: 'quyen-rieng-tu',
    route: '/cai-dat/quyen-rieng-tu',
    icon: 'lock',
    label: 'Quyền riêng tư',
    hint: 'Đồng ý micro, camera, chính sách',
  },
  {
    key: 'tai-khoan',
    route: '/cai-dat/tai-khoan',
    icon: 'user',
    label: 'Tài khoản',
    hint: 'Mã khôi phục, đồng bộ, xóa tài khoản',
  },
  {
    key: 'huong-dan',
    route: '/huong-dan',
    icon: 'sparkle',
    label: 'Hướng dẫn sử dụng',
    hint: 'Xem cách học, luyện và tìm từng mục',
  },
];

export function SettingsSubScreen({ onBack, open }: SubRouteProps) {
  const [checking, setChecking] = useState(false);
  const [updateHint, setUpdateHint] = useState(`Phiên bản ${APP_VERSION}`);

  const handleCheckUpdate = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const release = await request('/v1/app/version?channel=apk&build=1', {
        schema: AppVersionResponseSchema, getToken: async () => '',
      });
      setUpdateHint(`Bản APK công khai: ${release.latestVersion}`);
    } catch {
      setUpdateHint('Chưa kiểm tra được cập nhật. Thử lại nhé.');
    } finally {
      setChecking(false);
    }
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
        eyebrow="HỘ CHIẾU · TÙY CHỈNH"
        title="Cài đặt"
        marginBottom={12}
      />

      <View style={styles.backWrap}>
        <MoreBackButton
          testID="settings-back"
          label="← Hồ sơ"
          onPress={onBack}
        />
      </View>

      {/* Thẻ .card.setting-paper */}
      <View style={styles.paper}>
        <View style={styles.insetHead}>
          <View style={styles.insetCopy}>
            <Text style={styles.insetEyebrow}>HỘ CHIẾU · TÙY CHỈNH</Text>
            <Text style={styles.insetTitle}>Trải nghiệm học</Text>
          </View>
          <View style={styles.insetProp} pointerEvents="none">
            <MoreIcon id="dial-control-prop" width={48} height={42} />
          </View>
        </View>

        <View accessibilityRole="menu" style={styles.list}>
          {SETTING_ROWS.map(row => (
            <Pressable
              key={row.key}
              testID={`settings-row-${row.key}`}
              accessibilityRole="button"
              accessibilityLabel={`${row.label}: ${row.hint}`}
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
                <Text style={styles.rowTitle}>{row.label}</Text>
                <Text style={styles.rowHint}>{row.hint}</Text>
              </View>
              <Text style={styles.chev} accessible={false}>
                ›
              </Text>
            </Pressable>
          ))}

          {/* Hàng Kiểm tra cập nhật — khớp UpdateCheckRow.tsx (không có ›) */}
          <Pressable
            testID="settings-row-update"
            accessibilityRole="button"
            accessibilityLabel="Kiểm tra cập nhật"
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
              <Text style={styles.rowTitle}>Kiểm tra cập nhật</Text>
              <Text accessibilityLiveRegion="polite" style={styles.rowHint}>
                {checking ? 'Đang kiểm tra…' : updateHint}
              </Text>
            </View>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const DIALECT_LABELS: Record<Dialect, string> = { north: 'Bắc', central: 'Trung', south: 'Nam' };

export function StudySettingsSubScreen({ onBack }: SubRouteProps) {
  const [prefs, setPrefs] = useState<SpeechPreferences>();
  const settings = useDeviceSettings();
  const [error, setError] = useState('');
  const apply = (patch: Parameters<typeof updateDeviceSettings>[0]) => {
    setError('');
    void updateDeviceSettings(patch).catch(() => setError('Chưa lưu được cài đặt.'));
  };
  useEffect(() => { void getSpeechPreferences().then(setPrefs); }, []);

  const update = (next: SpeechPreferences) => {
    setSpeechPreferences(next);
    setPrefs(next);
  };
  const choice = (label: string, selected: boolean, onPress: () => void) => (
    <Pressable key={label} accessibilityRole="radio" accessibilityState={{ checked: selected }}
      onPress={onPress} style={[styles.preferenceChoice, selected && styles.preferenceSelected]}>
      <Text style={styles.rowTitle}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <MoreZoneHeader zone="passport" eyebrow="HỘ CHIẾU · TÙY CHỈNH" title="Học" marginBottom={12} />
      <View style={styles.backWrap}><MoreBackButton label="← Cài đặt" onPress={onBack} /></View>
      {prefs ? (
        <View style={[styles.paper, styles.preferences]}>
          <Text style={styles.insetTitle}>Giọng đọc</Text>
          <Text style={styles.rowTitle}>Phương ngữ</Text>
          <View style={styles.preferenceRow} accessibilityRole="radiogroup" accessibilityLabel="Phương ngữ">
            {(Object.keys(DIALECT_LABELS) as Dialect[]).map(dialect => choice(
              DIALECT_LABELS[dialect], dialect === prefs.dialect,
              () => update({ ...prefs, dialect, voiceId: speechVoices[dialect][0].id }),
            ))}
          </View>
          <Text style={styles.rowTitle}>Giọng</Text>
          <View style={styles.preferenceRow} accessibilityRole="radiogroup" accessibilityLabel="Giọng">
            {speechVoices[prefs.dialect].map(voice => choice(
              voice.name, voice.id === prefs.voiceId, () => update({ ...prefs, voiceId: voice.id }),
            ))}
          </View>
          <Text style={styles.rowTitle}>Tốc độ đọc</Text>
          <View style={styles.preferenceRow} accessibilityRole="radiogroup" accessibilityLabel="Tốc độ đọc">
            {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map(speed => choice(
              `${speed}×`, speed === prefs.speed, () => update({ ...prefs, speed }),
            ))}
          </View>
          <Pressable accessibilityRole="button" style={styles.preferenceChoice}
            onPress={() => void playSample('Xin chào, mình là Bé Cu Tít. Hôm nay mình cùng học tiếng Việt nhé!', { baseRate: 1 })}>
            <Text style={styles.rowTitle}>Nghe thử</Text>
          </Pressable>
          <Text style={styles.insetTitle}>Gia sư</Text>
          <View style={styles.preferenceRow} accessibilityRole="radiogroup" accessibilityLabel="Tính cách gia sư">
            {choice('Bé Cu Tít', settings.persona === 'be_cu_tit', () => apply({ persona: 'be_cu_tit' }))}
            {choice('Cô giáo', settings.persona === 'co_giao', () => apply({ persona: 'co_giao' }))}
          </View>
          <Text style={styles.rowTitle}>Mức sửa lỗi</Text>
          <View style={styles.preferenceRow} accessibilityRole="radiogroup" accessibilityLabel="Mức sửa lỗi">
            {choice('Nhẹ nhàng', settings.correctionLevel === 'gentle', () => apply({ correctionLevel: 'gentle' }))}
            {choice('Kỹ', settings.correctionLevel === 'strict', () => apply({ correctionLevel: 'strict' }))}
            {choice('Tắt', settings.correctionLevel === 'off', () => apply({ correctionLevel: 'off' }))}
          </View>
          {error && <DetailText>{error}</DetailText>}
          <ExerciseSettings />
        </View>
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
    paddingTop: 13,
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
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 6,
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
  preferences: { gap: 10, paddingBottom: 16 },
  preferenceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  preferenceChoice: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: 12,
    borderWidth: 1, borderColor: theme.colors.line, borderRadius: theme.radius.md,
  },
  preferenceSelected: { backgroundColor: theme.colors.zonePassport, borderColor: theme.colors.accent },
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
    fontSize: 11.5,
    lineHeight: 16,
    color: theme.colors.inkMuted,
    marginTop: 1,
    includeFontPadding: false,
  },
  chev: {
    fontFamily: theme.fonts.display,
    fontSize: 26,
    lineHeight: 26,
    color: theme.colors.inkMuted,
    paddingLeft: 4,
    includeFontPadding: false,
  },
});
