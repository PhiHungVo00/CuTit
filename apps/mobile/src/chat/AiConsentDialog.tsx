import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { AI_PROVIDERS_VERSION } from '../../../../packages/state/src/consentVersions';
import { conversationMessages } from '../i18n/tools';
import { getDeviceSettings, updateDeviceSettings } from '../more/deviceSettings';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';

type Capability = 'voice' | 'camera';
type Ask = { wants: Capability; resolve(ok: boolean): void; commitIf?: () => boolean };

/** Hỏi một lần cho mỗi bản danh sách dịch vụ AI, trước lần đầu dùng micro, camera hay gọi trong trò chuyện. */
export function useAiConsent(onOpenRoute?: (route: string) => void) {
  const [ask, setAsk] = useState<Ask>();
  const pending = useRef<Ask | undefined>(undefined);
  pending.current = ask;
  useEffect(() => () => pending.current?.resolve(false), []);
  const finish = (ok: boolean) => {
    ask?.resolve(ok);
    setAsk(undefined);
  };
  return {
    ensure: (wants: Capability, commitIf?: () => boolean): Promise<boolean> => {
      if (commitIf && !commitIf()) return Promise.resolve(false);
      const { aiProvidersAck, voiceConsent, cameraConsent } = getDeviceSettings();
      if (aiProvidersAck >= AI_PROVIDERS_VERSION && (wants === 'voice' ? voiceConsent : cameraConsent)) return Promise.resolve(true);
      if (pending.current) return Promise.resolve(false);
      return new Promise(resolve => setAsk({ wants, resolve, commitIf }));
    },
    dialog: ask ? (
      <AiConsentDialog
        wants={ask.wants}
        commitIf={ask.commitIf}
        onDone={finish}
        onPrivacy={onOpenRoute && (() => {
          finish(false);
          onOpenRoute('/quyen-rieng-tu');
        })}
      />
    ) : null,
  };
}

/** Khớp `apps/mfe-conversation/src/chat/AiConsentDialog.tsx`. */
function AiConsentDialog({ wants, onDone, onPrivacy, commitIf }: { wants: Capability; onDone(ok: boolean): void; onPrivacy?: () => void; commitIf?: () => boolean }) {
  const t = conversationMessages.useT();
  const [voice, setVoice] = useState(() => getDeviceSettings().voiceConsent || wants === 'voice');
  const [camera, setCamera] = useState(() => getDeviceSettings().cameraConsent || wants === 'camera');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const agree = async () => {
    setSaving(true);
    setFailed(false);
    try {
      await updateDeviceSettings({ voiceConsent: voice, cameraConsent: camera, aiProvidersAck: AI_PROVIDERS_VERSION }, commitIf);
      onDone((!commitIf || commitIf()) && (wants === 'voice' ? voice : camera));
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };
  const check = (testID: string, label: string, on: boolean, set: (value: boolean) => void) => (
    <Pressable testID={testID} accessibilityRole="switch" accessibilityState={{ checked: on }} onPress={() => set(!on)} style={styles.check}>
      <View style={[styles.box, on && styles.boxOn]}>{on ? <Text style={styles.tick}>✓</Text> : null}</View>
      <Text style={styles.checkText}>{label}</Text>
    </Pressable>
  );
  return (
    <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={() => onDone(false)}>
      <View style={styles.backdrop}>
        <View testID="ai-consent" accessibilityViewIsModal style={styles.sheet}>
          <View style={styles.head}>
            <CuIcon id="lock" size={20} color={theme.colors.ink} />
            <Text accessibilityRole="header" style={styles.title}>{t('aiConsentTitle')}</Text>
          </View>
          <Text style={styles.body}>{t('aiConsentBody')}</Text>
          {check('ai-consent-voice', t('aiConsentVoice'), voice, setVoice)}
          {check('ai-consent-camera', t('aiConsentCamera'), camera, setCamera)}
          {onPrivacy ? (
            <Pressable accessibilityRole="link" onPress={onPrivacy} style={styles.link}>
              <Text style={styles.linkText}>{t('privacyPolicy')}</Text>
            </Pressable>
          ) : null}
          {failed ? <Text accessibilityLiveRegion="polite" style={styles.failed}>{t('retry')}</Text> : null}
          <View style={styles.actions}>
            <Pressable testID="ai-consent-later" accessibilityRole="button" onPress={() => onDone(false)} style={[styles.button, styles.quiet]}>
              <Text style={styles.buttonText}>{t('aiConsentLater')}</Text>
            </Pressable>
            <Pressable testID="ai-consent-ok" accessibilityRole="button" disabled={saving} onPress={() => void agree()} style={[styles.button, styles.primary]}>
              <Text style={[styles.buttonText, styles.primaryText]}>{t('aiConsentOk')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', padding: 16, paddingBottom: 32, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    width: '100%', maxWidth: 560, gap: 12, borderRadius: 16, borderWidth: 1, borderColor: theme.colors.lineStrong,
    padding: 16, backgroundColor: theme.colors.surface,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontFamily: theme.fonts.bodyExtraBold, fontSize: 17, lineHeight: 24, color: theme.colors.ink },
  body: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.inkSoft },
  check: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  box: {
    width: 20, height: 20, borderRadius: 4, borderWidth: 1.5, borderColor: theme.colors.inkMuted,
    alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface,
  },
  boxOn: { borderColor: theme.colors.accent, backgroundColor: theme.colors.accent },
  tick: { fontFamily: theme.fonts.bodyBold, fontSize: 13, lineHeight: 16, color: theme.colors.accentInk },
  checkText: { flex: 1, fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 21, color: theme.colors.ink },
  link: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  linkText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, textDecorationLine: 'underline', color: theme.colors.ink },
  failed: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: theme.colors.dangerInk },
  actions: { flexDirection: 'row', gap: 8 },
  button: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, paddingHorizontal: 10 },
  quiet: { borderWidth: 1, borderColor: theme.colors.lineStrong, backgroundColor: theme.colors.surface2 },
  primary: { backgroundColor: theme.colors.accent, boxShadow: `0 3px 0 ${theme.colors.btnEdge}` },
  buttonText: { fontFamily: theme.fonts.display, fontSize: 16, textAlign: 'center', color: theme.colors.ink },
  primaryText: { color: theme.colors.accentInk },
});
