/**
 * Màn Camera từ vựng — dựng theo web `apps/mfe-vision/src/camera/CameraScreen.tsx`
 * và `packages/ui/src/cu/cu-lookup.css` + `MediaConsent.tsx`.
 */
import { GatewayRequestError, request } from '@vietlearning/api-client';
import { VisionLabelRequestSchema, VisionLabelResponseSchema } from '@vietlearning/contracts/api/endpoints';
import { useEffect, useRef, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { playSample } from '../audio/playSample';
import { pickStudyPhoto, studyPhotoMessages } from '../chat/studyPhoto';
import { beginCameraAccess, cameraCurrent, cameraIdentityCurrent, cameraToken, confirmCamera, flushCameraGrant, onCameraInvalidated, rejectCamera, type CameraAccess } from '../chat/cameraConsent';
import { SpeakerIcon } from '../lesson/LessonIcons';
import { serviceMessages } from '../shell/serviceStatus';
import { addCard, useLearningState } from '../lesson/learningStore';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';
import { DetailPage } from './DetailParts';
import { getDeviceSettings, updateDeviceSettings } from './deviceSettings';
import { PrimaryButton, QuietButton } from './WebControls';

const cutitWave = require('../assets/cutit/cutit-chao.webp');
const cutitThink = require('../assets/cutit/cutit-suy-nghi.webp');

type Label = { vi: string; en: string };
type ConsentTarget = { camera: boolean; access: CameraAccess } | null;
type ErrorKind = null | 'denied' | 'paused' | 'generic';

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
  const active = useRef<AbortController | null>(null);
  const bound = useRef<CameraAccess | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [errorKind, setErrorKind] = useState<ErrorKind>(null);
  const [preview, setPreview] = useState<string>();
  const [result, setResult] = useState<{ items: Label[]; mock: boolean }>();
  const [ask, setAsk] = useState<ConsentTarget>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);

  useEffect(() => {
    const off = onCameraInvalidated(() => {
      // A new, unbound flow may be explicitly creating its first guest.
      // beginCameraAccess verifies that transition before returning a proof.
      if (bound.current) {
        active.current?.abort();
        active.current = null;
        setBusy(false);
        setErrorKind('generic');
      }
      bound.current = undefined;
      setAsk(null);
      setPreview(undefined);
      setResult(undefined);
    });
    return () => { active.current?.abort(); off(); };
  }, []);

  async function analyze(camera: boolean, access: CameraAccess, task: AbortController) {
    try {
      if (!(await confirmCamera(access, task.signal))) return;
      const image = await pickStudyPhoto(camera, task.signal, access);
      if (!image || !cameraCurrent(access, task.signal)) return;
      if (!(await confirmCamera(access, task.signal))) return;
      if (!cameraCurrent(access, task.signal)) return;
      setPreview(undefined);
      setResult(undefined);
      const body = VisionLabelRequestSchema.parse({ imageBase64: image.base64 });
      const response = await request('/v1/vision/label', {
        method: 'POST', body, schema: VisionLabelResponseSchema, signal: task.signal,
        getToken: rejected => cameraToken(access, task.signal, rejected),
      });
      if (cameraCurrent(access, task.signal) && await confirmCamera(access, task.signal) && cameraCurrent(access, task.signal)) {
        setPreview(image.uri);
        if (response.mock !== false) setErrorKind('generic');
        else setResult(response);
      }
    } catch (err) {
      if (err instanceof GatewayRequestError && err.code === 'camera_consent_required') rejectCamera(access);
      if (cameraCurrent(access, task.signal)) {
        if (err instanceof GatewayRequestError && err.code === 'vision_disabled') setErrorKind('paused');
        else setErrorKind(err instanceof Error && err.message === 'camera-permission' ? 'denied' : 'generic');
      }
    }
  }

  function run(work: (task: AbortController) => Promise<void>) {
    if (active.current) return;
    const task = new AbortController();
    active.current = task;
    setBusy(true);
    setErrorKind(null);
    void work(task).catch(() => { if (!task.signal.aborted) setErrorKind('generic'); }).finally(() => {
      if (active.current === task) {
        active.current = null;
        if (!task.signal.aborted) setBusy(false);
      }
    });
  }

  function requestAnalyze(camera: boolean) {
    if (busy) return;
    run(async task => {
      const access = await beginCameraAccess(task.signal);
      if (!access) { if (!task.signal.aborted) setErrorKind('generic'); return; }
      bound.current = access;
      if (!getDeviceSettings().cameraConsent) {
        setDetailsOpen(false);
        setAsk({ camera, access });
        return;
      }
      await analyze(camera, access, task);
    });
  }

  function agreeAndContinue() {
    const target = ask;
    setAsk(null);
    if (!target) return;
    run(async task => {
      const current = () => cameraIdentityCurrent(target.access, task.signal);
      if (!current()) return;
      await updateDeviceSettings({ cameraConsent: true }, current);
      if (!(await flushCameraGrant(target.access, task.signal))) {
        if (!task.signal.aborted) setErrorKind('generic');
        return;
      }
      await analyze(target.camera, target.access, task);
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
            <View style={[styles.viewfinder, preview ? styles.viewfinderLive : styles.viewfinderIdle]}>
              {preview ? (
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
            <View style={styles.actions}>
              <PrimaryButton
                fullWidth
                icon={<CuIcon id="camera" size={20} />}
                label={result || errorKind ? t('another') : t('openCamera')}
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

            {errorKind ? (
              <View accessibilityRole="alert" style={styles.errorBox}>
                <Text style={styles.errorText}>{errorKind === 'denied' ? t('denied')
                  : errorKind === 'paused' ? serviceMessages.t('aiPaused') : t('error')}</Text>
                {errorKind === 'denied' ? (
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
                            onPress={() => cameraCurrent(bound.current) && addCard({ itemRef, front: vi, back: en, source: 'vision' })}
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
