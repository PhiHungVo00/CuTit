/** Màn chào và hướng dẫn lần đầu, khớp `WelcomeSheet.tsx`, `LearnerSpotlight.tsx` và CSS cùng tên của web. */
import { useEffect, useState, type ReactNode } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { spotlightMessages, welcomeSheetMessages } from '../i18n/shell';
import { theme } from '../theme';
import type { TabId } from './TabBar';
import { measureTourTarget, placeTourTip, tourLesson, type Box } from './tourTargets';

const coach = require('../assets/cutit/cutit-dong-vien.webp');

export const introSteps = [
  { tab: 'hoc' as TabId, titleKey: 'learn', bodyKey: 'learnInfo' },
  { tab: 'luyen-tap' as TabId, titleKey: 'practice', bodyKey: 'practiceInfo' },
  { tab: 'cu-tit' as TabId, titleKey: 'helper', bodyKey: 'helperInfo' },
  { tab: 'ban-be' as TabId, titleKey: 'friends', bodyKey: 'friendsInfo' },
  { tab: 'ho-so' as TabId, titleKey: 'profile', bodyKey: 'profileInfo' },
  { tab: undefined, titleKey: 'lesson', bodyKey: 'lessonInfo' },
] as const;

function SheetButton({ children, label, onPress, variant }: {
  children: ReactNode; label: string; onPress(): void; variant: 'primary' | 'secondary' | 'link';
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => [styles.sheetButton, styles[variant], pressed && styles.pressed]}>
    <Text style={[styles.sheetButtonText, variant === 'primary' && styles.onAccent, variant === 'link' && styles.underline]}>{children}</Text>
  </Pressable>;
}

export function WelcomeSheet({ bottomInset, start, open }: {
  bottomInset: number; start(): void; open(path: string): void;
}) {
  const t = welcomeSheetMessages.useT();
  return <Modal animationType="none" transparent visible onRequestClose={start} statusBarTranslucent navigationBarTranslucent>
    <View style={[styles.scrim, { paddingBottom: 12 + bottomInset }]}>
      <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetContent} bounces={false}>
        <Image source={coach} style={styles.mascot} />
        <Text accessibilityRole="header" style={styles.sheetTitle}>{t('title')}</Text>
        <Text style={styles.sheetText}>{t('body')}</Text>
        <View style={styles.steps}>
          {(['learn', 'practice', 'progress'] as const).map((key, index) => (
            <View key={key} style={styles.stepRow}>
              <View style={styles.stepNumber} accessible={false}><Text style={styles.stepNumberText}>{index + 1}</Text></View>
              <Text style={styles.stepText}>{t(key)}</Text>
            </View>
          ))}
        </View>
        <SheetButton variant="primary" label={t('guest')} onPress={start}>{t('guest')}</SheetButton>
        <SheetButton variant="secondary" label={t('guide')} onPress={start}>{t('guide')} →</SheetButton>
        <Text style={styles.note}>{t('saved')}</Text>
        <View style={styles.account}>
          <SheetButton variant="link" label={t('signIn')} onPress={() => open('/dang-nhap')}>{t('signIn')}</SheetButton>
          <SheetButton variant="link" label={t('register')} onPress={() => open('/dang-nhap?tab=dang-ky')}>{t('register')}</SheetButton>
        </View>
      </ScrollView>
    </View>
  </Modal>;
}

function TipButton({ label, onPress, primary }: { label: string; onPress(): void; primary?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => [styles.tipButton, primary && styles.tipPrimary, pressed && styles.pressed]}>
    <Text style={[styles.tipButtonText, primary && styles.onAccent]}>{label}</Text>
  </Pressable>;
}

/** Phủ tối cả màn, chừa đúng mục đang nói tới (bo góc 14, viền vàng như `.spotlight-hole`). */
function Spotlight({ hole, width, height }: { hole: Box | null; width: number; height: number }) {
  if (!hole) return <View style={styles.shade} />;
  const { x, y, width: w, height: h } = hole;
  const r = Math.min(14, w / 2, h / 2);
  return <Svg style={StyleSheet.absoluteFill} width={width} height={height} pointerEvents="none">
    <Path fill="#101b16" fillOpacity={0.72} fillRule="evenodd"
      d={`M0 0H${width}V${height}H0Z M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`} />
    <Rect x={x - 1} y={y - 1} width={w + 2} height={h + 2} rx={r + 1} fill="none" stroke="#f3cf76" strokeWidth={2} />
  </Svg>;
}

export function TourOverlay({ step, topInset = 0, bottomInset, change, finish, open }: {
  step: number; topInset?: number; bottomInset: number; change(step: number): void; finish(): void; open(path: string): void;
}) {
  const t = spotlightMessages.useT();
  const { width } = useWindowDimensions();
  const [area, setArea] = useState<{ width: number; height: number }>();
  const [hole, setHole] = useState<Box | null>(null);
  const [tipHeight, setTipHeight] = useState(0);
  const item = introSteps[step];
  const last = step + 1 === introSteps.length;
  const lesson = last ? tourLesson() : undefined;

  useEffect(() => {
    if (!area) return;
    let active = true;
    const measure = () => measureTourTarget(item.tab ? `tab:${item.tab}` : 'lesson').then(box => {
      if (!active) return;
      const pad = 5;
      const bottom = area.height - (item.tab ? bottomInset : 0);
      const y = box ? Math.max(topInset, box.y - pad) : 0;
      const visible = box && Math.min(bottom, box.y + box.height + pad) - y > 0;
      setHole(visible ? {
        x: Math.max(0, box.x - pad), y,
        width: Math.min(area.width, box.x + box.width + pad) - Math.max(0, box.x - pad),
        height: Math.min(bottom, box.y + box.height + pad) - y,
      } : null);
    });
    if (last) tourLesson()?.reveal();
    void measure();
    // Bài đang mở phải cuộn vào giữa màn trước, đo lại khi đã đứng yên.
    const timer = last ? setTimeout(() => void measure(), 250) : undefined;
    return () => { active = false; clearTimeout(timer); };
  }, [area, bottomInset, item.tab, last, step, topInset]);

  const top = area ? placeTourTip({ top: topInset, bottom: area.height - bottomInset }, hole, tipHeight) : 0;
  return <View style={styles.tour} accessibilityViewIsModal testID="learner-tour"
    onLayout={event => setArea({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
    onStartShouldSetResponder={() => true}>
    {area ? <Spotlight hole={hole} width={area.width} height={area.height} /> : <View style={styles.shade} />}
    <View style={[styles.tip, { top, width: Math.min(330, width - 20) }, !tipHeight && styles.measuring]}
      onLayout={event => setTipHeight(event.nativeEvent.layout.height)}>
      <Text style={styles.count}>{t('count', { step: step + 1, total: introSteps.length })}</Text>
      <Text accessibilityRole="header" style={styles.tipTitle}>{t(item.titleKey)}</Text>
      <Text style={styles.tipText}>{t(last && !lesson ? 'lessonFallback' : item.bodyKey)}</Text>
      {lesson ? <Pressable testID="tour-open-lesson" accessibilityRole="button" accessibilityLabel={t('start')}
        onPress={() => open(lesson.path)} style={({ pressed }) => [styles.tipButton, styles.tipPrimary, styles.tipLesson, pressed && styles.pressed]}>
        <Text style={[styles.tipButtonText, styles.onAccent, styles.underline]}>{t('start')}</Text>
      </Pressable> : null}
      <View style={styles.controls}>
        <TipButton label={t('skip')} onPress={finish} />
        {step > 0 && <TipButton label={t('back')} onPress={() => change(step - 1)} />}
        <TipButton primary label={t(last ? 'finish' : 'next')} onPress={() => last ? finish() : change(step + 1)} />
      </View>
      {last && <Pressable accessibilityRole="button" accessibilityLabel={t('book')} onPress={() => open('/huong-dan?fromWelcome=1')} style={styles.book}>
        <Text style={[styles.tipButtonText, styles.underline]}>{t('book')}</Text>
      </Pressable>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,.45)', paddingHorizontal: 12, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { flexGrow: 0, width: '100%', maxWidth: 420, maxHeight: '93%', borderRadius: 24,
    borderColor: theme.colors.line, borderWidth: 1, backgroundColor: theme.colors.surface },
  sheetContent: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8, alignItems: 'center' },
  mascot: { width: 66, height: 66, resizeMode: 'contain' },
  sheetTitle: { marginTop: 2, marginBottom: 4, fontFamily: theme.fonts.display, fontSize: 22, lineHeight: 28, color: theme.colors.heading, textAlign: 'center' },
  sheetText: { fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 21, color: theme.colors.ink, textAlign: 'center' },
  steps: { alignSelf: 'stretch', marginVertical: 10, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 13, borderColor: theme.colors.line,
    borderWidth: 1, backgroundColor: theme.colors.surface2, gap: 5 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  stepNumber: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.accent },
  stepNumberText: { fontFamily: theme.fonts.bodyExtraBold, fontSize: 14, lineHeight: 18, color: theme.colors.accentInk, includeFontPadding: false },
  stepText: { flex: 1, fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 20, color: theme.colors.ink },
  sheetButton: { alignSelf: 'stretch', minHeight: 44, paddingVertical: 5, paddingHorizontal: 8, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  primary: { borderColor: theme.colors.accent, backgroundColor: theme.colors.accent },
  secondary: { marginTop: 6, borderColor: theme.colors.line, backgroundColor: theme.colors.surface2 },
  link: { flex: 1, borderWidth: 0 },
  sheetButtonText: { fontFamily: theme.fonts.bodyBold, fontSize: 15, lineHeight: 21, color: theme.colors.ink, textAlign: 'center' },
  onAccent: { color: theme.colors.accentInk },
  underline: { textDecorationLine: 'underline' },
  note: { marginTop: 9, fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 18, color: theme.colors.inkSoft, textAlign: 'center' },
  account: { alignSelf: 'stretch', flexDirection: 'row' },
  pressed: { opacity: 0.85 },
  tour: { ...StyleSheet.absoluteFill, zIndex: 10 },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: '#101b16b8' },
  tip: { position: 'absolute', alignSelf: 'center', paddingTop: 10, paddingHorizontal: 12, paddingBottom: 8, borderRadius: 15, borderWidth: 1,
    borderColor: theme.colors.line, backgroundColor: theme.colors.surface },
  measuring: { opacity: 0 },
  count: { fontFamily: theme.fonts.bodyExtraBold, fontSize: 14, lineHeight: 21, color: theme.colors.inkSoft },
  tipTitle: { marginVertical: 2, fontFamily: theme.fonts.display, fontSize: 20, lineHeight: 26, color: theme.colors.heading },
  tipText: { marginTop: 4, marginBottom: 6, fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.ink },
  controls: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 4 },
  tipButton: { minWidth: 44, minHeight: 44, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 9, borderWidth: 1,
    borderColor: theme.colors.line, backgroundColor: theme.colors.surface2, alignItems: 'center', justifyContent: 'center' },
  tipPrimary: { borderColor: theme.colors.accent, backgroundColor: theme.colors.accent },
  tipLesson: { alignSelf: 'flex-start', marginVertical: 2 },
  tipButtonText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, lineHeight: 20, color: theme.colors.ink },
  book: { alignSelf: 'flex-start', minHeight: 44, marginVertical: 2, paddingHorizontal: 9, justifyContent: 'center' },
});
