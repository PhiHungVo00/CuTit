/**
 * Màn Camera từ vựng — dựng theo web `apps/mfe-vision/src/camera/CameraScreen.tsx`
 * và `packages/ui/src/cu/cu-lookup.css` + `MediaConsent.tsx`.
 */
import { describeGatewayError, GatewayRequestError, request } from '@vietlearning/api-client';
import { VisionLabelRequestSchema, VisionLabelResponseSchema } from '@vietlearning/contracts/api/endpoints';
import { useEffect, useRef, useState } from 'react';
import { Image, Linking, NativeEventEmitter, Pressable, StyleSheet, Text, View } from 'react-native';
import { playSample } from '../audio/playSample';
import { liveMedia, NativeCameraPreview, requestCallPermission } from '../call/liveMedia';
import { pickStudyPhoto, studyPhotoMessages } from '../chat/studyPhoto';
import { getUiLanguage } from '../i18n';
import { SpeakerIcon } from '../lesson/LessonIcons';
import { serviceMessages } from '../shell/serviceStatus';
import { addCard, useLearningState } from '../lesson/learningStore';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';
import { DetailPage } from './DetailParts';
import { updateDeviceSettings, useDeviceSettings } from './deviceSettings';
import { PrimaryButton, QuietButton } from './WebControls';

const cutitWave = require('../assets/cutit/cutit-chao.webp');
const cutitThink = require('../assets/cutit/cutit-suy-nghi.webp');

type Label = { vi: string; en: string };
type ConsentTarget = null | 'camera' | 'pick';
type CameraError = { message: string; settings?: boolean };

const BASE_RATE = 0.85;

export function CameraStudyPage({
  onBack,
  open,
}: {
  onBack(): void;
  open?(route: string): void;
}) {
  const t = studyPhotoMessages.useT();
  const learning = useLearningState();
  const { cameraConsent } = useDeviceSettings();
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(false);
  const [cameraError, setCameraError] = useState<CameraError | null>(null);
  const [preview, setPreview] = useState<string>();
  const [result, setResult] = useState<{ items: Label[]; mock: boolean }>();
  const [ask, setAsk] = useState<ConsentTarget>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const latestFrame = useRef<string | undefined>(undefined);
  const liveSub = useRef<{ remove(): void }[]>([]);

  const stopLiveCamera = () => {
    liveSub.current.forEach(s => s.remove());
    liveSub.current = [];
    latestFrame.current = undefined;
    liveMedia?.stopCamera();
    setLive(false);
  };

  useEffect(() => () => {
    active.current?.abort();
    stopLiveCamera();
  }, []);

  async function classifyImage(base64: string, uri: string, signal: AbortSignal) {
    setPreview(uri);
    setResult(undefined);
    const body = VisionLabelRequestSchema.parse({ imageBase64: base64 });
    const response = await request('/v1/vision/label', {
      method: 'POST',
      body,
      schema: VisionLabelResponseSchema,
      signal,
    });
    if (!signal.aborted) {
      if (response.mock !== false) setCameraError({ message: t('error') });
      else setResult(response);
    }
  }

  function formatError(err: unknown): CameraError {
    if (err instanceof GatewayRequestError) {
      if (err.code === 'vision_disabled') return { message: serviceMessages.t('aiPaused') };
      return { message: describeGatewayError(err, getUiLanguage()) };
    }
    const msg = err instanceof Error ? err.message : '';
    const name = err instanceof Error ? err.name : '';
    if (msg === 'camera-permission' || name === 'NotAllowedError') return { message: t('denied'), settings: true };
    if (msg === 'no-camera' || name === 'NotFoundError' || name === 'OverconstrainedError') return { message: t('notFound') };
    if (msg === 'busy') return { message: t('busy') };
    if (msg === 'bad-file') return { message: t('badFile') };
    return { message: t('error') };
  }

  async function startLivePreview() {
    if (!liveMedia || !NativeCameraPreview) {
      void analyze(true);
      return;
    }
    setCameraError(null);
    setResult(undefined);
    setPreview(undefined);
    try {
      const granted = await requestCallPermission('camera');
      if (!granted) {
        setCameraError({ message: t('denied'), settings: true });
        return;
      }
      const emitter = new NativeEventEmitter(liveMedia);
      liveSub.current = [
        emitter.addListener('liveVideoFrame', (ev: { data?: string }) => {
          if (ev?.data) latestFrame.current = ev.data;
        }),
        emitter.addListener('liveCameraError', () => {
          stopLiveCamera();
          setCameraError({ message: t('busy') });
        }),
      ];
      setLive(true);
      const ok = await liveMedia.startCamera(false);
      if (!ok) {
        stopLiveCamera();
        setCameraError({ message: t('noCamera') });
      }
    } catch (err) {
      stopLiveCamera();
      setCameraError(formatError(err));
    }
  }

  async function captureLiveFrame() {
    if (active.current || !latestFrame.current) return;
    const base64 = latestFrame.current;
    stopLiveCamera();
    const task = new AbortController();
    active.current = task;
    setBusy(true);
    setCameraError(null);
    try {
      await classifyImage(base64, `data:image/jpeg;base64,${base64}`, task.signal);
    } catch (err) {
      if (!task.signal.aborted) setCameraError(formatError(err));
    } finally {
      active.current = null;
      if (!task.signal.aborted) setBusy(false);
    }
  }

  async function analyze(camera: boolean) {
    if (active.current) return;
    stopLiveCamera();
    const task = new AbortController();
    active.current = task;
    setBusy(true);
    setCameraError(null);
    try {
      const image = await pickStudyPhoto(camera, task.signal);
      if (!image) return;
      await classifyImage(image.base64, image.uri, task.signal);
    } catch (err) {
      if (!task.signal.aborted) setCameraError(formatError(err));
    } finally {
      active.current = null;
      if (!task.signal.aborted) setBusy(false);
    }
  }

  function requestAnalyze(camera: boolean) {
    if (busy) return;
    if (!cameraConsent) {
      setDetailsOpen(false);
      setAsk(camera ? 'camera' : 'pick');
      return;
    }
    if (camera) void startLivePreview();
    else void analyze(false);
  }

  function agreeAndContinue() {
    const target = ask;
    setAsk(null);
    if (!target) return;
    void updateDeviceSettings({ cameraConsent: true })
      .then(() => {
        if (target === 'camera') void startLivePreview();
        else void analyze(false);
      })
      .catch(() => {
        setCameraError({
          message: getUiLanguage() === 'en'
            ? 'Could not save settings. Please try again.'
            : 'Chưa lưu được cài đặt. Hãy thử lại.',
        });
      });
  }

  return (
    <DetailPage zone="practice" eyebrow={t('eyebrow')} title={t('title')} onBack={onBack}>
      <View style={styles.cardEdge}>
        <View style={styles.card}>
          {/* Header phụ (.mock-hero) giống CameraScreen.tsx */}
          <View style={styles.hero}>
            <View style={styles.heroCopy}>
              <Text style={styles.heroEyebrow}>{t('eyebrow')}</Text>
              <Text style={styles.heroTitle}>{t('heroTitle')}</Text>
              <Text style={styles.heroIntro}>{t('intro')}</Text>
            </View>
            <View style={styles.heroMascot} pointerEvents="none">
              <Image
                source={busy ? cutitThink : cutitWave}
                style={styles.mascotImage}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
              />
            </View>
          </View>

          <View style={styles.body}>
            {/* Khung nhận diện (.viewfinder) */}
            <View style={[styles.viewfinder, preview || live ? styles.viewfinderLive : styles.viewfinderIdle]}>
              {live && NativeCameraPreview ? (
                <NativeCameraPreview
                  accessibilityLabel={t('videoLabel')}
                  style={StyleSheet.absoluteFill}
                />
              ) : preview ? (
                <Image
                  source={{ uri: preview }}
                  accessibilityLabel={t('photoAlt')}
                  style={StyleSheet.absoluteFill}
                  resizeMode="cover"
                />
              ) : (
                <>
                  <CuIcon id="village-prop" width={73} height={56} />
                  <Text style={styles.viewfinderCaption}>{t('frameHint')}</Text>
                </>
              )}
            </View>

            {/* Hành động (.mock-actions) */}
            {live ? (
              <View style={styles.actions}>
                <PrimaryButton
                  fullWidth
                  icon={<CuIcon id="camera" size={20} />}
                  label={t('capture')}
                  onPress={() => void captureLiveFrame()}
                />
                <QuietButton
                  fullWidth
                  label={t('cameraOff')}
                  onPress={stopLiveCamera}
                />
              </View>
            ) : (
              <View style={styles.actions}>
                <PrimaryButton
                  fullWidth
                  icon={<CuIcon id="camera" size={20} />}
                  label={result || cameraError ? t('another') : t('openCamera')}
                  disabled={busy}
                  onPress={() => requestAnalyze(true)}
                />
                <QuietButton
                  fullWidth
                  label={t('pick')}
                  disabled={busy}
                  onPress={() => requestAnalyze(false)}
                />
                <QuietButton
                  fullWidth
                  label={t('cardsLink')}
                  onPress={() => {
                    if (open) open('/ho-so');
                    else onBack();
                  }}
                />
              </View>
            )}

            {/* Hộp xin đồng ý nội tuyến giống MediaConsent */}
            {ask ? (
              <View accessibilityRole="alert" style={styles.consentBox}>
                <Text style={styles.consentTitle}>{t('consentTitle')}</Text>
                <Text style={styles.consentText}>{t('consentShort')}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: detailsOpen }}
                  onPress={() => setDetailsOpen(value => !value)}
                  style={styles.consentDetailsToggle}
                >
                  <Text style={styles.consentDetailsLabel}>{t('consentDetails')} ▾</Text>
                </Pressable>
                {detailsOpen ? <Text style={styles.consentText}>{t('consentBody')}</Text> : null}
                {open ? (
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => open('/quyen-rieng-tu')}
                    style={styles.privacyLinkBtn}
                  >
                    <Text style={styles.privacyLinkText}>{t('privacyPolicy')}</Text>
                  </Pressable>
                ) : null}
                <View style={styles.consentActions}>
                  <View style={styles.consentBtnCell}>
                    <QuietButton fullWidth label={t('consentNo')} onPress={() => setAsk(null)} />
                  </View>
                  <View style={styles.consentBtnCell}>
                    <PrimaryButton fullWidth label={t('consentAgree')} onPress={agreeAndContinue} />
                  </View>
                </View>
              </View>
            ) : (
              <Text style={styles.caption}>{t('privacy')}</Text>
            )}

            {busy ? (
              <View accessibilityLiveRegion="polite" style={styles.lookupNote}>
                <Text style={styles.lookupNoteText}>{t('analyzing')}</Text>
              </View>
            ) : null}

            {cameraError ? (
              <View accessibilityRole="alert" style={styles.errorBox}>
                <Text style={styles.errorText}>{cameraError.message}</Text>
                {cameraError.settings ? (
                  <QuietButton
                    fullWidth
                    icon={<CuIcon id="gear" size={18} color={theme.colors.ink} />}
                    label={t('openSettings')}
                    onPress={() => {
                      void Linking.openSettings().catch(() => undefined);
                    }}
                  />
                ) : null}
              </View>
            ) : null}

            {result ? (
              <View style={styles.resultSection}>
                <Text accessibilityLiveRegion="polite" style={styles.resultTitle}>
                  {t(result.items.length ? 'found' : 'none')}
                </Text>
                {result.mock ? (
                  <View style={styles.lookupNote}>
                    <Text style={styles.lookupNoteText}>{t('mock')}</Text>
                  </View>
                ) : null}
                {!result.items.length ? (
                  <View style={styles.lookupNote}>
                    <Text style={styles.lookupNoteText}>{t('emptyHint')}</Text>
                  </View>
                ) : null}
                {result.items.length > 0 ? (
                  <View style={styles.lookupList}>
                    {result.items.map(({ vi, en }, index) => {
                      const itemRef = `vision:${vi.toLowerCase()}`;
                      const saved = Boolean(learning.srs[itemRef]);
                      return (
                        <View key={`${itemRef}:${index}`} style={styles.lookupTile}>
                          <View style={styles.tileCopy}>
                            <Text style={styles.tileVi}>{vi}</Text>
                            <Text style={styles.tileEn}>{en}</Text>
                          </View>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={t('listenTo', { word: vi })}
                            onPress={() => void playSample(vi, { baseRate: BASE_RATE }).catch(() => undefined)}
                            style={({ pressed }) => [styles.tileQuietBtn, styles.tileIconBtn, pressed && styles.pressedSoft]}
                          >
                            <SpeakerIcon size={18} color={theme.colors.ink} />
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={t('listenSlowTo', { word: vi })}
                            onPress={() => void playSample(vi, { baseRate: BASE_RATE, slow: true }).catch(() => undefined)}
                            style={({ pressed }) => [styles.tileQuietBtn, styles.tileIconBtn, pressed && styles.pressedSoft]}
                          >
                            <Text style={styles.tileQuietText}>0.75×</Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityState={{ disabled: saved }}
                            disabled={saved}
                            onPress={() => addCard({ itemRef, front: vi, back: en, source: 'vision' })}
                            style={({ pressed }) => [
                              styles.tileQuietBtn,
                              saved && styles.dimmed,
                              pressed && !saved && styles.pressedSoft,
                            ]}
                          >
                            <Text style={styles.tileQuietText}>{t(saved ? 'saved' : 'save')}</Text>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>
      </View>
    </DetailPage>
  );
}

const styles = StyleSheet.create({
  cardEdge: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 3,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: theme.colors.zonePractice,
    borderBottomWidth: 1,
    borderStyle: 'dashed',
    borderBottomColor: theme.colors.bookRim,
    padding: 14,
    minHeight: 120,
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
  },
  heroEyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.9,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  heroTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 29.4,
    letterSpacing: -0.5,
    color: theme.colors.ink,
    marginTop: 4,
    marginBottom: 4,
    includeFontPadding: false,
  },
  heroIntro: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  heroMascot: {
    width: 78,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  mascotImage: {
    width: 72,
    height: 72,
  },
  body: {
    paddingHorizontal: 14,
    paddingTop: 13,
    paddingBottom: 16,
    gap: 12,
  },
  viewfinder: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: theme.colors.line,
    borderRadius: 12,
    backgroundColor: theme.colors.canvas,
    overflow: 'hidden',
  },
  viewfinderLive: {
    width: '100%',
    aspectRatio: 4 / 3,
  },
  viewfinderIdle: {
    minHeight: 136,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 10,
  },
  viewfinderCaption: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    includeFontPadding: false,
  },
  actions: {
    gap: 8,
  },
  consentBox: {
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface2,
    padding: 12,
  },
  consentTitle: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  consentText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkSoft,
  },
  consentDetailsToggle: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  consentDetailsLabel: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.ink,
  },
  privacyLinkBtn: {
    alignSelf: 'flex-start',
    minHeight: 36,
    justifyContent: 'center',
  },
  privacyLinkText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.ink,
    textDecorationLine: 'underline',
  },
  consentActions: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 4,
  },
  consentBtnCell: {
    flex: 1,
  },
  caption: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17.5,
    color: theme.colors.inkMuted,
  },
  lookupNote: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  lookupNoteText: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18.5,
    color: theme.colors.ink,
  },
  errorBox: {
    gap: 8,
    borderRadius: 12,
    backgroundColor: theme.colors.dangerSoft,
    padding: 12,
  },
  errorText: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.dangerInk,
  },
  resultSection: {
    gap: 8,
  },
  resultTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  lookupList: {
    gap: 10,
  },
  lookupTile: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.surface2,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  tileCopy: {
    flex: 1,
    minWidth: 110,
  },
  tileVi: {
    fontFamily: theme.fonts.display,
    fontSize: 24,
    lineHeight: 27.6,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  tileEn: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  tileQuietBtn: {
    minHeight: 48,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileIconBtn: {
    minWidth: 44,
    paddingHorizontal: 10,
  },
  tileQuietText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 17,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  pressedSoft: {
    backgroundColor: theme.colors.canvas,
  },
  dimmed: {
    opacity: 0.5,
  },
});
