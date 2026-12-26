import { Image, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { spotlightMessages, welcomeSheetMessages } from '../i18n/shell';
import { DetailButton, DetailText } from '../more/DetailParts';
import { theme } from '../theme';
import type { TabId } from './TabBar';

const coach = require('../assets/cutit/cutit-dong-vien.webp');

export const introSteps = [
  { tab: 'hoc' as TabId, titleKey: 'learn', bodyKey: 'learnInfo' },
  { tab: 'luyen-tap' as TabId, titleKey: 'practice', bodyKey: 'practiceInfo' },
  { tab: 'cu-tit' as TabId, titleKey: 'helper', bodyKey: 'helperInfo' },
  { tab: 'ban-be' as TabId, titleKey: 'friends', bodyKey: 'friendsInfo' },
  { tab: 'ho-so' as TabId, titleKey: 'profile', bodyKey: 'profileInfo' },
  { tab: 'hoc' as TabId, titleKey: 'lesson', bodyKey: 'lessonInfo' },
] as const;

export function WelcomeSheet({ bottomInset, start, open }: {
  bottomInset: number; start(): void; open(path: string): void;
}) {
  const t = welcomeSheetMessages.useT();
  return <Modal animationType="none" transparent visible onRequestClose={start} statusBarTranslucent navigationBarTranslucent>
    <View style={[styles.scrim, { paddingBottom: 12 + bottomInset }]}>
      <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetContent} bounces={false}>
        <Image source={coach} style={styles.mascot} />
        <DetailText title>{t('title')}</DetailText>
        <DetailText>{t('body')}</DetailText>
        <View style={styles.steps}>
          <DetailText>1　{t('learn')}</DetailText>
          <DetailText>2　{t('practice')}</DetailText>
          <DetailText>3　{t('progress')}</DetailText>
        </View>
        <DetailButton primary label={t('guest')} onPress={start} />
        <DetailButton label={`${t('guide')} →`} onPress={start} />
        <DetailText>{t('saved')}</DetailText>
        <View style={styles.controls}>
          <DetailButton label={t('signIn')} onPress={() => open('/dang-nhap')} />
          <DetailButton label={t('register')} onPress={() => open('/dang-nhap?tab=dang-ky')} />
        </View>
      </ScrollView>
    </View>
  </Modal>;
}

export function TourOverlay({ step, bottomInset, change, finish, open }: {
  step: number; bottomInset: number; change(step: number): void; finish(): void; open(path: string): void;
}) {
  const t = spotlightMessages.useT();
  const item = introSteps[step];
  const last = step + 1 === introSteps.length;
  return <View style={styles.tour} accessibilityViewIsModal>
    <View style={[styles.tourShade, { bottom: 60 + bottomInset }]} />
    <View style={[styles.tip, { bottom: 70 + bottomInset }]}>
      <DetailText>{t('count', { step: step + 1, total: introSteps.length })}</DetailText>
      <DetailText title>{t(item.titleKey)}</DetailText>
      <DetailText>{t(item.bodyKey)}</DetailText>
      <View style={styles.controls}>
        <DetailButton label={t('skip')} onPress={finish} />
        {step > 0 && <DetailButton label={t('back')} onPress={() => change(step - 1)} />}
        <DetailButton primary label={t(last ? 'finish' : 'next')} onPress={() => last ? finish() : change(step + 1)} />
      </View>
      {last && <DetailButton label={t('book')} onPress={() => open('/huong-dan?fromWelcome=1')} />}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,.45)', paddingHorizontal: 12, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { flexGrow: 0, width: '100%', maxWidth: 420, maxHeight: '93%', borderRadius: 24,
    borderColor: theme.colors.line, borderWidth: 1, backgroundColor: theme.colors.surface },
  sheetContent: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8, gap: 6, alignItems: 'center' },
  mascot: { width: 66, height: 66, resizeMode: 'contain' },
  steps: { alignSelf: 'stretch', padding: 10, borderRadius: 13, borderColor: theme.colors.line,
    borderWidth: 1, backgroundColor: theme.colors.surface2, gap: 5 },
  tour: { ...StyleSheet.absoluteFill, zIndex: 10 },
  tourShade: { ...StyleSheet.absoluteFill, backgroundColor: '#101b16b8' },
  tip: { position: 'absolute', left: 10, right: 10, maxWidth: 330, alignSelf: 'center', gap: 6,
    padding: 12, borderRadius: 15, borderWidth: 1, borderColor: theme.colors.line, backgroundColor: theme.colors.surface },
  controls: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 4 },
});
