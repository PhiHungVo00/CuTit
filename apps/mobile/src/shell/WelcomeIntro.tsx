/** Màn chào và bộ máy hướng dẫn chiếu sáng dùng chung cho mọi màn, khớp `WelcomeSheet.tsx`, `LearnerSpotlight.tsx` và CSS cùng tên của web. */
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  BackHandler,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { spotlightMessages, welcomeSheetMessages } from '../i18n/shell';
import { useReduceMotion } from '../more/deviceSettings';
import { theme } from '../theme';
import type { PageTourId } from './pageTourId';
import { useTour, type Tour } from './tourConfig';
import { markTourSeen, readTourSeen } from './tourFlags';
import {
  measureTourTarget,
  placeTourTip,
  restoreTourScrolls,
  revealTourTarget,
  setActiveTourDismiss,
  spotlightBox,
  type Box,
  type TourTargetId,
} from './tourTargets';

const coach = require('../assets/cutit/cutit-dong-vien.webp');

function SheetButton({ children, label, onPress, variant }: {
  children: ReactNode; label: string; onPress(): void; variant: 'primary' | 'secondary' | 'link';
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.sheetButton, styles[variant], pressed && styles.pressed]}
    >
      <Text style={[styles.sheetButtonText, variant === 'primary' && styles.onAccent, variant === 'link' && styles.underline]}>
        {children}
      </Text>
    </Pressable>
  );
}

export function WelcomeSheet({ bottomInset, start, open }: {
  bottomInset: number; start(): void; open(path: string): void;
}) {
  const t = welcomeSheetMessages.useT();
  return (
    <Modal animationType="none" transparent visible onRequestClose={start} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.scrim, { paddingBottom: 12 + bottomInset }]}>
        <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetContent} bounces={false}>
          <Image source={coach} style={styles.mascot} />
          <Text accessibilityRole="header" style={styles.sheetTitle}>{t('title')}</Text>
          <Text style={styles.sheetText}>{t('body')}</Text>
          <View style={styles.steps}>
            {(['learn', 'practice', 'progress'] as const).map((key, index) => (
              <View key={key} style={styles.stepRow}>
                <View style={styles.stepNumber} accessible={false}>
                  <Text style={styles.stepNumberText}>{index + 1}</Text>
                </View>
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
    </Modal>
  );
}

function TipButton({ label, onPress, primary, testID }: {
  label: string; onPress(): void; primary?: boolean; testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.tipButton, primary && styles.tipPrimary, pressed && styles.pressed]}
    >
      <Text style={[styles.tipButtonText, primary && styles.onAccent]}>{label}</Text>
    </Pressable>
  );
}

/** Phủ tối đen 80%, chừa đúng mục đang nói tới (bo góc 12, viền vàng như `.spotlight-hole` của web). */
function Spotlight({ hole, width, height }: { hole: Box; width: number; height: number }) {
  const { x, y, width: w, height: h } = hole;
  const r = Math.min(12, w / 2, h / 2);
  return (
    <Svg style={StyleSheet.absoluteFill} width={width} height={height} pointerEvents="none">
      <Path
        fill="#000000"
        fillOpacity={0.8}
        fillRule="evenodd"
        d={`M0 0H${width}V${height}H0Z M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`}
      />
      <Rect x={x - 4} y={y - 4} width={w + 8} height={h + 8} rx={r + 4} fill="none" stroke="#352704" strokeWidth={2} />
      <Rect x={x - 1.5} y={y - 1.5} width={w + 3} height={h + 3} rx={r + 1.5} fill="none" stroke="#ffdf86" strokeWidth={3} />
    </Svg>
  );
}

type Layout = {
  index: number;
  order: number[];
  hole: Box;
  tip: Box;
  area: { width: number; height: number };
};

function measureContainer(
  node: ComponentRef<typeof View> | null,
  fallbackW: number,
  fallbackH: number,
): Promise<{ x: number; y: number; width: number; height: number }> {
  if (!node || typeof node.measureInWindow !== 'function') {
    return Promise.resolve({ x: 0, y: 0, width: fallbackW, height: fallbackH });
  }
  return new Promise(resolve => {
    try {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0 && Number.isFinite(x) && Number.isFinite(y)) {
          resolve({ x, y, width, height });
        } else {
          resolve({ x: 0, y: 0, width: fallbackW, height: fallbackH });
        }
      });
    } catch {
      resolve({ x: 0, y: 0, width: fallbackW, height: fallbackH });
    }
  });
}

export interface TourOverlayProps {
  tour: Tour;
  topInset?: number;
  bottomInset?: number;
  paused?: boolean;
  initialStep?: number;
  onStepChange?(step: number): void;
  onClose(): void;
  open(path: string): void;
}

/**
 * Bộ máy chiếu sáng dùng chung (như `LearnerSpotlight.tsx` của web).
 * Chỉ hiện nền tối khi đo được ít nhất một đích thật trên màn — không bao giờ có màn tối trống.
 */
export function TourOverlay({
  tour,
  topInset = 0,
  bottomInset = 0,
  paused = false,
  initialStep = 0,
  onStepChange,
  onClose,
  open,
}: TourOverlayProps) {
  const t = spotlightMessages.useT();
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const [index, setIndex] = useState(initialStep);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [tipHeight, setTipHeight] = useState(180);
  const containerRef = useRef<ComponentRef<typeof View>>(null);
  const tourRef = useRef(tour);
  tourRef.current = tour;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onStepChangeRef = useRef(onStepChange);
  onStepChangeRef.current = onStepChange;
  const openedRef = useRef(false);
  const closingRef = useRef(false);
  const attemptedRef = useRef(new Set<TourTargetId>());
  const skippedRef = useRef(new Set<TourTargetId>());
  const seenStepRef = useRef('');
  const shownRef = useRef<TourTargetId | null>(null);
  const stepsKey = tour.steps.map(s => s.target).join(',');

  useEffect(() => {
    attemptedRef.current.clear();
    skippedRef.current.clear();
    openedRef.current = false;
    closingRef.current = false;
    setIndex(initialStep);
    setLayout(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour.id]);

  const dismiss = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setActiveTourDismiss(null);
    restoreTourScrolls();
    setLayout(null);
    onCloseRef.current();
  }, []);

  const changeStep = useCallback((nextIndex: number) => {
    setIndex(nextIndex);
    onStepChangeRef.current?.(nextIndex);
  }, []);

  useEffect(() => {
    return () => {
      restoreTourScrolls();
      setActiveTourDismiss(null);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    // Đổi bước hoặc xoay máy thì xét lại mọi đích (đích đã cuộn khuất vẫn quay lại được), như bản web.
    const stepKey = `${index}:${winWidth}x${winHeight}`;
    if (seenStepRef.current !== stepKey) {
      seenStepRef.current = stepKey;
      attemptedRef.current.clear();
      skippedRef.current.clear();
      shownRef.current = null;
    }
    // Sau khi tạm ẩn, người dùng có thể đã cuộn đi: lượt hiện lại phải xét lại mọi đích.
    if (paused) seenStepRef.current = '';

    const measure = async () => {
      if (!active || closingRef.current) return;
      if (paused) {
        setLayout(null);
        return;
      }
      const area = await measureContainer(containerRef.current, winWidth, winHeight);
      if (!active || closingRef.current) return;
      const view: Box = {
        x: 0,
        y: topInset,
        width: area.width,
        height: Math.max(0, area.height - topInset - bottomInset),
      };
      if (view.width < 100 || view.height < 160) {
        setLayout(null);
        return;
      }

      const steps = tourRef.current.steps;
      const measured = await Promise.all(
        steps.map(async (step, stepIndex) => {
          const raw = await measureTourTarget(step.target);
          if (!raw) return null;
          const box: Box = { x: raw.x - area.x, y: raw.y - area.y, width: raw.width, height: raw.height };
          return { index: stepIndex, target: step.target, box };
        }),
      );
      if (!active || closingRef.current) return;

      const available = measured.filter(
        (item): item is { index: number; target: TourTargetId; box: Box } =>
          item !== null && !skippedRef.current.has(item.target),
      );
      const candidates = [
        ...available.filter(item => item.index >= index),
        ...available.filter(item => item.index < index).reverse(),
      ];

      for (const item of candidates) {
        // Đích đang xem bị đẩy khỏi màn (nội dung tải muộn) thì cuộn tới lại, không bỏ qua.
        if (item.target === shownRef.current && !spotlightBox(item.box, view, 0)) {
          shownRef.current = null;
          attemptedRef.current.delete(item.target);
        }
        if (!attemptedRef.current.has(item.target)) {
          attemptedRef.current.add(item.target);
          const scrolled = await revealTourTarget(item.target, item.box, view, area);
          if (!active || closingRef.current) return;
          if (scrolled) {
            timers.push(setTimeout(() => { void measure(); }, 180));
            return;
          }
        }
        const hole = spotlightBox(item.box, view, 5);
        if (!hole || hole.width <= 0 || hole.height <= 0) {
          skippedRef.current.add(item.target);
          continue;
        }
        hole.height = Math.min(hole.height, view.height / 2);
        const order = available
          .filter(entry => !skippedRef.current.has(entry.target))
          .map(entry => entry.index);
        const tipWidth = Math.min(336, Math.max(0, view.width - 20));
        const tip = placeTourTip(view, hole, { width: tipWidth, height: tipHeight });
        const found = {
          index: item.index,
          order,
          hole,
          tip,
          area: { width: area.width, height: area.height },
        };
        shownRef.current = item.target;
        // Đo lại định kỳ: chỉ vẽ lại khi bố cục thật sự đổi.
        setLayout(prev => (JSON.stringify(prev) === JSON.stringify(found) ? prev : found));
        return;
      }

      setLayout(null);
    };

    void measure();
    // Chờ đích nạp trễ (dữ liệu màn Bạn bè / layout ScrollView) mà không bật nền tối sớm.
    for (const delay of [120, 350]) {
      timers.push(setTimeout(() => {
        if (!openedRef.current) void measure();
      }, delay));
    }
    // Mạng chậm thì đích lên sau, và bố cục có thể xê dịch khi đang mở: đo lại đều đặn (web dùng MutationObserver).
    // Màn không có đích nào (hướng dẫn chưa mở) thì thôi đo sau khoảng 20 giây.
    let ticks = 0;
    const watch = paused ? undefined : setInterval(() => {
      ticks += 1;
      if (!openedRef.current && ticks > 30) clearInterval(watch);
      else void measure();
    }, 700);

    return () => {
      active = false;
      clearInterval(watch);
      for (const timer of timers) clearTimeout(timer);
    };
  }, [bottomInset, index, paused, stepsKey, tipHeight, topInset, winHeight, winWidth]);

  const ready = layout !== null && !paused;

  useEffect(() => {
    if (!ready) {
      setActiveTourDismiss(null);
      return;
    }
    if (!openedRef.current) {
      openedRef.current = true;
      void markTourSeen(tour.id);
    }
    setActiveTourDismiss(dismiss);
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      dismiss();
      return true;
    });
    return () => {
      backSub.remove();
      setActiveTourDismiss(null);
    };
  }, [dismiss, ready, tour.id]);

  const activeIndex = layout?.index ?? index;
  const step = tour.steps[activeIndex];
  const order = layout?.order ?? [];
  const position = order.indexOf(activeIndex);
  const previous = position > 0 ? order[position - 1] : undefined;
  const next = position >= 0 ? order[position + 1] : undefined;
  const actions = ready && step?.actions
    ? step.actions.flatMap(action => {
        const path = action.getPath();
        return path ? [{ label: action.label, path }] : [];
      })
    : [];

  return (
    <View
      ref={containerRef}
      collapsable={false}
      style={[StyleSheet.absoluteFill, styles.tour]}
      pointerEvents={ready ? 'auto' : 'none'}
      accessibilityViewIsModal={ready}
      testID={ready ? 'learner-tour' : undefined}
      onStartShouldSetResponder={() => ready}
    >
      {ready && layout && step ? (
        <>
          <Spotlight hole={layout.hole} width={layout.area.width} height={layout.area.height} />
          <View
            testID="spotlight-tip"
            style={[
              styles.tip,
              {
                left: layout.tip.x,
                top: layout.tip.y,
                width: layout.tip.width,
                maxHeight: layout.tip.height,
              },
              !reduceMotion && styles.tipReveal,
            ]}
          >
            <ScrollView
              bounces={false}
              showsVerticalScrollIndicator={false}
              onContentSizeChange={(_w, h) => {
                const measured = Math.ceil(h + 26);
                if (measured > 0 && Math.abs(measured - tipHeight) > 2) setTipHeight(measured);
              }}
            >
              <Text style={styles.count}>{t('count', { step: position + 1, total: order.length })}</Text>
              <Text accessibilityRole="header" style={styles.tipTitle}>{step.title}</Text>
              <Text style={styles.tipText}>{step.copy}</Text>
              <View style={styles.controls}>
                <TipButton testID="tour-skip" label={t('skip')} onPress={dismiss} />
                {previous !== undefined && (
                  <TipButton testID="tour-back" label={t('back')} onPress={() => changeStep(previous)} />
                )}
                <TipButton
                  testID={next === undefined ? 'tour-finish' : 'tour-next'}
                  primary
                  label={t(next === undefined ? 'finish' : 'next')}
                  onPress={() => (next === undefined ? dismiss() : changeStep(next))}
                />
              </View>
              {actions.length > 0 && (
                <View style={styles.actions}>
                  {actions.map(action => (
                    <Pressable
                      key={action.path}
                      testID={action.path.startsWith('/bai-hoc/') ? 'tour-open-lesson' : 'tour-open-book'}
                      accessibilityRole="button"
                      accessibilityLabel={action.label}
                      onPress={() => {
                        dismiss();
                        open(action.path);
                      }}
                      style={({ pressed }) => [styles.actionLink, pressed && styles.pressed]}
                    >
                      <Text style={[styles.tipButtonText, styles.underline]}>{action.label}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </ScrollView>
          </View>
        </>
      ) : null}
    </View>
  );
}

/** Tour màn Học (8 bước, đọc chữ từ `page-guide`). */
export function HomeTour({ step, topInset = 0, bottomInset = 0, paused = false, onStepChange, onClose, open }: {
  step?: number;
  topInset?: number;
  bottomInset?: number;
  paused?: boolean;
  onStepChange?(step: number): void;
  onClose(): void;
  open(path: string): void;
}) {
  const tour = useTour('hoc');
  return (
    <TourOverlay
      tour={tour}
      initialStep={step}
      onStepChange={onStepChange}
      topInset={topInset}
      bottomInset={bottomInset}
      paused={paused}
      onClose={onClose}
      open={open}
    />
  );
}

/** Tour tự mở một lần theo từng màn (hoặc mở lại khi `replay > 0`). */
export function PageTour({ id, replay = 0, topInset = 0, bottomInset = 0, paused = false, open, onClose }: {
  id: PageTourId;
  replay?: number;
  topInset?: number;
  bottomInset?: number;
  paused?: boolean;
  open(path: string): void;
  onClose?(): void;
}) {
  const tour = useTour(id);
  const [active, setActive] = useState(false);

  useEffect(() => {
    let alive = true;
    if (replay > 0) {
      setActive(true);
      return;
    }
    void readTourSeen(id).then(seen => {
      if (alive) setActive(!seen);
    });
    return () => { alive = false; };
  }, [id, replay]);

  const close = useCallback(() => {
    setActive(false);
    onClose?.();
  }, [onClose]);

  // Tạm ẩn (cuộc gọi đến, thông báo) thì giữ nguyên bước đang xem: TourOverlay tự ẩn khi `paused`.
  if (!active) return null;
  return (
    <TourOverlay
      key={`${id}:${replay}`}
      tour={tour}
      topInset={topInset}
      bottomInset={bottomInset}
      paused={paused}
      onClose={close}
      open={open}
    />
  );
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
  tour: { zIndex: 20 },
  tip: {
    position: 'absolute',
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 10,
  },
  tipReveal: { opacity: 1 },
  count: { fontFamily: theme.fonts.bodyExtraBold, fontSize: 14, lineHeight: 21, color: theme.colors.inkSoft },
  tipTitle: { marginVertical: 4, fontFamily: theme.fonts.display, fontSize: 22, lineHeight: 26, color: theme.colors.heading },
  tipText: { marginTop: 4, marginBottom: 12, fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 22, color: theme.colors.ink },
  controls: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginTop: 4 },
  tipButton: {
    minWidth: 44,
    minHeight: 44,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tipPrimary: { borderColor: theme.colors.accent, backgroundColor: theme.colors.accent },
  tipButtonText: { fontFamily: theme.fonts.bodyBold, fontSize: 15, lineHeight: 20, color: theme.colors.ink },
  actionLink: { minWidth: 44, minHeight: 44, paddingVertical: 4, paddingHorizontal: 9, justifyContent: 'center' },
});
