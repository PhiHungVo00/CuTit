import { useEffect, useRef, useState } from 'react';
import {
  AppState,
  Image,
  Modal,
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
  requireNativeComponent,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ViewProps,
} from 'react-native';
import { GatewayRequestError, request, send } from '@vietlearning/api-client';
import {
  LiveEndResponseSchema,
  LiveSessionResponseSchema,
  LiveWordsRequestSchema,
  LiveWordsResponseSchema,
} from '@vietlearning/contracts/api';
import { acquireAudio } from '@vietlearning/shared/audio/focus';
import { getSpeechPreferences } from '../audio/playSample';
import { liveCallMessages } from '../i18n/messages';
import { useLearningState } from '../lesson/learningStore';
import { DetailButton, DetailCard, DetailField, DetailText } from '../more/DetailParts';
import {
  getDeviceSettings,
  readDeviceSettings,
  updateDeviceSettings,
  useDeviceSettings,
} from '../more/deviceSettings';
import { flush } from '../sync/syncEngine';
import { theme } from '../theme';
import {
  audioBase64Message,
  audioEndMessage,
  parseLiveMessage,
  setupMessage,
  textMessage,
  videoBase64Message,
  websocketUrl,
} from './liveProtocol';

const mascotListen = require('../assets/cutit/cutit-nghe.webp');
const mascotSpeak = require('../assets/cutit/cutit-noi.webp');
const mascotWave = require('../assets/cutit/cutit-chao.webp');

interface LiveMediaNative {
  startMic(): Promise<boolean>;
  stopMic(): void;
  preparePlayer(): void;
  enqueuePcm(base64Data: string): void;
  stopPlayback(): void;
  disposePlayer(): void;
  startCamera(front: boolean): Promise<boolean>;
  stopCamera(): void;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

const liveMedia = NativeModules.CuTitLiveMedia as LiveMediaNative | undefined;
const NativeCameraPreview = liveMedia
  ? requireNativeComponent<ViewProps>('CuTitLiveCameraView')
  : null;

interface Caption {
  id: number;
  role: 'user' | 'tutor';
  text: string;
}

type Phase = 'consent' | 'connecting' | 'listening' | 'speaking' | 'ended';
type NewWord = { vi: string; en: string };

const VIDEO_BUFFER_LIMIT = 256 * 1024;
const SETUP_TIMEOUT_MS = 4000;

export function LiveTutorCall({
  video: initialVideo,
  onBack,
  onFallback,
}: {
  video: boolean;
  onBack(): void;
  onFallback(reason: string): void;
}) {
  const t = liveCallMessages.useT();
  const device = useDeviceSettings();
  const learning = useLearningState();

  const [cameraOn, setCameraOn] = useState(initialVideo);
  const [muted, setMuted] = useState(false);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [phase, setPhase] = useState<Phase>(() =>
    device.liveConsent && (!initialVideo || device.liveVideoConsent)
      ? 'connecting'
      : 'consent',
  );
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [turns, setTurns] = useState(0);
  const [newWords, setNewWords] = useState<NewWord[] | 'loading' | 'none'>('none');
  const [endedByTime, setEndedByTime] = useState(false);
  const [notice, setNotice] = useState('');
  const [askVideo, setAskVideo] = useState(false);

  const socketRef = useRef<WebSocket | null>(null);
  const sendFrameRef = useRef<((message: string) => boolean) | null>(null);
  const teardownRef = useRef<(() => void) | null>(null);
  const wordsRef = useRef<AbortController | null>(null);
  const sessionIdRef = useRef<string | undefined>(undefined);
  const handleRef = useRef<string | undefined>(undefined);
  const mutedRef = useRef(false);
  const cameraOnRef = useRef(initialVideo);
  const cameraAttempt = useRef(0);
  const cameraPending = useRef(false);
  const frontRef = useRef(true);
  const callActive = phase === 'connecting' || phase === 'listening' || phase === 'speaking';
  const captionsRef = useRef<Caption[]>([]);
  const activeCaptionRef = useRef<Partial<Record<'user' | 'tutor', number>>>({});
  const nextCaptionIdRef = useRef(0);
  const tutorRespondedRef = useRef(false);
  const endingRef = useRef(false);
  const retriedRef = useRef(false);
  const fallbackRef = useRef(onFallback);
  fallbackRef.current = onFallback;

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  function setCamera(enabled: boolean) {
    cameraOnRef.current = enabled;
    setCameraOn(enabled);
  }

  async function startCamera(attempt: number) {
    if (!liveMedia || attempt !== cameraAttempt.current || endingRef.current) return;
    try {
      if (!(await liveMedia.startCamera(frontRef.current))) throw new Error('camera-unavailable');
    } catch {
      if (attempt === cameraAttempt.current && !endingRef.current) {
        setCamera(false);
        setNotice(t('cameraUnavailable'));
      }
    }
  }

  useEffect(() => () => wordsRef.current?.abort(), []);

  const appendCaption = (role: 'user' | 'tutor', chunk: string, spaced = false) => {
    const activeId = activeCaptionRef.current[role];
    let updated: Caption[];
    if (activeId === undefined) {
      const id = ++nextCaptionIdRef.current;
      activeCaptionRef.current[role] = id;
      updated = [...captionsRef.current, { id, role, text: chunk }];
    } else {
      updated = captionsRef.current.map(c =>
        c.id === activeId ? { ...c, text: c.text + (spaced ? ' ' : '') + chunk } : c,
      );
    }
    captionsRef.current = updated;
    setCaptions(updated);
  };

  const finishTurn = (count: boolean) => {
    const { user, tutor } = activeCaptionRef.current;
    if (count && user !== undefined && tutorRespondedRef.current) {
      setTurns(n => n + 1);
    }
    activeCaptionRef.current = {};
    tutorRespondedRef.current = false;
  };

  const cleanupHardware = () => {
    cameraAttempt.current += 1;
    cameraPending.current = false;
    liveMedia?.stopMic();
    liveMedia?.stopCamera();
    liveMedia?.disposePlayer();
    const ws = socketRef.current;
    socketRef.current = null;
    sendFrameRef.current = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
  };

  const endCall = async (byTime = false) => {
    if (endingRef.current) return;
    endingRef.current = true;
    const words = new AbortController();
    wordsRef.current = words;
    const id = sessionIdRef.current;
    sessionIdRef.current = undefined;
    teardownRef.current?.();
    if (byTime) setEndedByTime(true);
    setAskVideo(false);
    setPhase('ended');
    if (id) {
      try {
        await request(`/v1/live/session/${id}/end`, {
          method: 'POST',
          schema: LiveEndResponseSchema,
        });
      } catch {
        // Gateway tự thu hồi phiên nếu đứt mạng
      }
    }
    if (words.signal.aborted) return;
    const turnsPayload = captionsRef.current
      .filter(c => c.text.trim().length > 0)
      .slice(-60)
      .map(c => ({ role: (c.role === 'tutor' ? 'assistant' : 'user') as 'assistant' | 'user', text: c.text.slice(0, 500) }));
    if (turnsPayload.some(item => item.role === 'assistant')) {
      const parsed = LiveWordsRequestSchema.safeParse({ turns: turnsPayload });
      if (parsed.success) {
        setNewWords('loading');
        try {
          const res = await request('/v1/live/words', {
            method: 'POST',
            body: parsed.data,
            schema: LiveWordsResponseSchema,
            signal: words.signal,
          });
          if (!words.signal.aborted) setNewWords(res.newWords.length ? res.newWords : 'none');
        } catch {
          if (!words.signal.aborted) setNewWords('none');
        }
      }
    }
  };

  const requestPermission = async (kind: 'mic' | 'camera') =>
    Platform.OS !== 'android' ||
    (await PermissionsAndroid.request(
      kind === 'mic' ? PermissionsAndroid.PERMISSIONS.RECORD_AUDIO : PermissionsAndroid.PERMISSIONS.CAMERA,
    )) === PermissionsAndroid.RESULTS.GRANTED;

  useEffect(() => {
    if (!callActive) return;
    if (!liveMedia) {
      fallbackRef.current('unavailable');
      return;
    }

    let cancelled = false;
    retriedRef.current = false;
    handleRef.current = undefined;
    const releaseAudio = acquireAudio('call');
    let countdown: ReturnType<typeof setInterval> | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let setupTimer: ReturnType<typeof setTimeout> | undefined;
    const emitter = new NativeEventEmitter(liveMedia);

    const audioSub = emitter.addListener('liveAudioChunk', event => {
      const ev = event as { data: string; rms: number };
      if (cancelled || mutedRef.current) return;
      setMicLevel(Math.min(1, ev.rms * 6));
      sendFrameRef.current?.(audioBase64Message(ev.data));
    });

    const videoSub = emitter.addListener('liveVideoFrame', event => {
      const ev = event as { data: string };
      if (cancelled || !cameraOnRef.current || !getDeviceSettings().liveVideoConsent) return;
      if ((socketRef.current?.bufferedAmount ?? 0) < VIDEO_BUFFER_LIMIT) {
        sendFrameRef.current?.(videoBase64Message(ev.data));
      }
    });

    const cameraSub = emitter.addListener('liveCameraError', () => {
      if (!cancelled && !endingRef.current) {
        setCamera(false);
        setNotice(t('cameraUnavailable'));
      }
    });

    const playSub = emitter.addListener('livePlaybackState', event => {
      const ev = event as { playing: boolean };
      if (cancelled || endingRef.current) return;
      setPhase(prev =>
        prev === 'listening' || prev === 'speaking'
          ? ev.playing
            ? 'speaking'
            : 'listening'
          : prev,
      );
    });

    const appSub = AppState.addEventListener('change', state => {
      if (state === 'background') void endCall(false);
    });

    function closeGatewaySession() {
      const id = sessionIdRef.current;
      sessionIdRef.current = undefined;
      if (id) void request('/v1/live/session/' + id + '/end', {
        method: 'POST',
        schema: LiveEndResponseSchema,
      }).catch(() => undefined);
    }

    function fail(reason: string) {
      if (cancelled || endingRef.current) return;
      teardown();
      fallbackRef.current(reason);
    }

    const connectSocket = (creds: { url: string; token: string; model: string }, handle?: string) => {
      if (cancelled || endingRef.current) return;
      const ws = new WebSocket(websocketUrl(creds.url, creds.token));
      socketRef.current = ws;
      let ready = false;
      const current = () => !cancelled && !endingRef.current && socketRef.current === ws;
      const lost = (reason: string) => {
        if (!current()) return;
        if (!retriedRef.current && handleRef.current) {
          retriedRef.current = true;
          ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
          try {
            ws.close();
            connectSocket(creds, handleRef.current);
          } catch {
            fail(reason);
          }
        } else {
          fail(reason);
        }
      };
      sendFrameRef.current = message => {
        if (!ready || !current() || ws.readyState !== WebSocket.OPEN) return false;
        try {
          ws.send(message);
          return true;
        } catch {
          lost('connection');
          return false;
        }
      };
      clearTimeout(setupTimer);
      setupTimer = setTimeout(() => {
        if (!ready) lost('timeout');
      }, SETUP_TIMEOUT_MS);

      ws.onopen = () => {
        if (!current()) return;
        try {
          ws.send(setupMessage(creds.model, handle));
        } catch {
          lost('connection');
        }
      };

      let queue = Promise.resolve();
      ws.onmessage = event => {
        queue = queue.then(async () => {
          if (!current()) return;
          const msg = await parseLiveMessage(event.data);
          if (!msg || !current()) return;
          if (msg.resumption) handleRef.current = msg.resumption;
          if (msg.setupComplete && !ready) {
            ready = true;
            clearTimeout(setupTimer);
            liveMedia.preparePlayer();
            try {
              if (!(await liveMedia.startMic())) throw new Error('mic-unavailable');
            } catch {
              if (current()) fail('mic');
              return;
            }
            if (!current()) return;
            setPhase('listening');
            if (cameraOnRef.current && getDeviceSettings().liveVideoConsent) {
              await startCamera(cameraAttempt.current);
              if (!current()) return;
            }
          }
          if (!ready) return;
          if (msg.interrupted) {
            liveMedia.stopPlayback();
            if (msg.output) appendCaption('tutor', msg.output);
            finishTurn(false);
          }
          if (msg.input) appendCaption('user', msg.input);
          if (!msg.interrupted) {
            if (msg.output) {
              tutorRespondedRef.current = true;
              appendCaption('tutor', msg.output);
            }
            for (const pcm of msg.audio) {
              tutorRespondedRef.current = true;
              liveMedia.enqueuePcm(pcm);
            }
          }
          if (msg.turnComplete) finishTurn(true);
          if (msg.goAway) lost('connection');
        }).catch(() => {
          if (current()) fail('connection');
        });
      };

      ws.onerror = () => lost('connection');
      ws.onclose = () => lost('connection');
    };

    void (async () => {
      try {
        if (!(await requestPermission('mic'))) {
          if (!cancelled && !endingRef.current) setNotice(t('micPermissionDenied'));
          fail('mic');
          return;
        }
        if (cancelled || endingRef.current) return;
        if (cameraOnRef.current) {
          const granted = getDeviceSettings().liveVideoConsent && await requestPermission('camera');
          if (cancelled || endingRef.current) return;
          if (!granted) {
            setNotice(t('cameraPermissionDenied'));
            setCamera(false);
          }
        }
        await flush();
        if (cancelled || endingRef.current) return;
        const [dev, speech] = await Promise.all([readDeviceSettings(), getSpeechPreferences()]);
        if (cancelled || endingRef.current) return;
        const level = Math.max(1, Math.min(6, learning.onboarding?.level ?? 1));
        const res = await request('/v1/live/session', {
          method: 'POST',
          body: {
            persona: dev.persona,
            dialect: speech.dialect,
            level,
            explanationLanguage: dev.uiLanguage,
            video: cameraOnRef.current,
          },
          schema: LiveSessionResponseSchema,
        });
        if (cancelled || endingRef.current) {
          void request(`/v1/live/session/${res.sessionId}/end`, {
            method: 'POST',
            schema: LiveEndResponseSchema,
          }).catch(() => undefined);
          return;
        }
        sessionIdRef.current = res.sessionId;
        const deadline = Math.min(Date.now() + res.maxSeconds * 1000, Date.parse(res.expiresAt));
        const tick = () => {
          const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
          setRemainingSeconds(left);
          if (left <= 0) void endCall(true);
        };
        tick();
        countdown = setInterval(tick, 1000);
        heartbeat = setInterval(() => {
          if (cancelled || !sessionIdRef.current) return;
          void send(`/v1/live/session/${sessionIdRef.current}/heartbeat`, 'POST', undefined).catch(err => {
            if (err instanceof GatewayRequestError && err.status === 404) {
              fail('expired');
            }
          });
        }, res.heartbeatSeconds * 1000);
        connectSocket({ url: res.url, token: res.token, model: res.model });
      } catch (err) {
        if (cancelled) return;
        const code = err instanceof GatewayRequestError ? err.code : undefined;
        fail(code ?? 'unavailable');
      }
    })();

    function teardown() {
      if (cancelled) return;
      cancelled = true;
      clearInterval(countdown);
      clearInterval(heartbeat);
      clearTimeout(setupTimer);
      audioSub.remove();
      videoSub.remove();
      playSub.remove();
      cameraSub.remove();
      appSub.remove();
      cleanupHardware();
      closeGatewaySession();
      releaseAudio();
    }
    teardownRef.current = teardown;
    return () => {
      teardown();
      teardownRef.current = null;
    };
  }, [callActive]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    if (next) {
      setMicLevel(0);
      sendFrameRef.current?.(audioEndMessage());
    }
  };

  const enableCamera = async (consentGranted = false) => {
    if (!liveMedia || cameraPending.current || endingRef.current || !socketRef.current) return;
    cameraPending.current = true;
    const attempt = ++cameraAttempt.current;
    const current = () => attempt === cameraAttempt.current && !endingRef.current;
    try {
      if (consentGranted) await updateDeviceSettings({ liveVideoConsent: true });
      if (!current() || !getDeviceSettings().liveVideoConsent) return;
      if (!(await requestPermission('camera'))) {
        if (current()) setNotice(t('cameraPermissionDenied'));
        return;
      }
      if (!current() || !getDeviceSettings().liveVideoConsent) return;
      setNotice('');
      setCamera(true);
      await startCamera(attempt);
    } catch {
      if (current()) setNotice(t('cameraPermissionDenied'));
    } finally {
      if (current()) cameraPending.current = false;
    }
  };

  const toggleCamera = () => {
    if (cameraOnRef.current) {
      cameraAttempt.current += 1;
      cameraPending.current = false;
      setCamera(false);
      liveMedia?.stopCamera();
    } else if (phase !== 'connecting') {
      if (getDeviceSettings().liveVideoConsent) void enableCamera();
      else setAskVideo(true);
    }
  };

  const switchFacing = () => {
    frontRef.current = !frontRef.current;
    if (cameraOnRef.current) {
      cameraPending.current = false;
      void startCamera(++cameraAttempt.current);
    }
  };

  useEffect(() => {
    if (callActive && !device.liveVideoConsent && cameraOnRef.current) {
      cameraAttempt.current += 1;
      cameraPending.current = false;
      setCamera(false);
      liveMedia?.stopCamera();
    }
  }, [callActive, device.liveVideoConsent]);

  const sendTyped = () => {
    const clean = text.trim();
    if (!clean || !sendFrameRef.current?.(textMessage(clean))) return;
    appendCaption('user', clean, true);
    setText('');
  };

  if (phase === 'consent') {
    return (
      <View style={styles.screen}>
        <DetailCard>
          <Image source={mascotWave} style={styles.consentMascot} />
          <DetailText title>{t('title')}</DetailText>
          <DetailText>{t(initialVideo ? 'video' : 'voice')}</DetailText>
          <DetailText>{t('details', { camera: initialVideo ? t('camera') : '' })}</DetailText>
          <View style={styles.controls}>
            <DetailButton
              primary
              testID="live-consent-agree"
              label={t('agree')}
              onPress={() => {
                void updateDeviceSettings({
                  liveConsent: true,
                  ...(initialVideo ? { liveVideoConsent: true } : {}),
                }).then(() => setPhase('connecting'));
              }}
            />
            <DetailButton
              testID="live-consent-legacy"
              label={t('legacy')}
              onPress={() => onFallback('declined')}
            />
          </View>
        </DetailCard>
      </View>
    );
  }

  if (phase === 'ended') {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.endedContent}>
        <Image source={mascotWave} style={styles.consentMascot} />
        <Text style={styles.title}>{t('endedTitle')}</Text>
        <Text style={styles.caption}>{t('turnsCount', { n: turns })}</Text>
        {endedByTime && <Text style={styles.caption}>{t('time')}</Text>}
        <DetailCard>
          <DetailText title>{t('newWordsTitle')}</DetailText>
          {newWords === 'loading' && <DetailText>{t('newWordsLoading')}</DetailText>}
          {newWords === 'none' && <DetailText>{t('newWordsNone')}</DetailText>}
          {Array.isArray(newWords) &&
            newWords.map((w, idx) => (
              <View key={`${w.vi}-${idx}`} style={styles.wordRow}>
                <DetailText title>{w.vi}</DetailText>
                <DetailText>{w.en}</DetailText>
              </View>
            ))}
        </DetailCard>
        <View style={styles.controls}>
          <DetailButton
            primary
            label={t('callAgain')}
            onPress={() => {
              wordsRef.current?.abort();
              endingRef.current = false;
              tutorRespondedRef.current = false;
              captionsRef.current = [];
              activeCaptionRef.current = {};
              setCaptions([]);
              setTurns(0);
              setNewWords('none');
              setEndedByTime(false);
              setPhase('connecting');
            }}
          />
          <DetailButton label={t('backToChat')} onPress={onBack} />
        </View>
      </ScrollView>
    );
  }

  const timeStr = `${Math.floor(remainingSeconds / 60)}:${String(remainingSeconds % 60).padStart(2, '0')}`;
  const statusText =
    phase === 'speaking'
      ? t('speaking')
      : phase === 'connecting'
        ? t('connecting')
        : muted
          ? t('micMuted')
          : t('listening');
  const online = phase === 'listening' || phase === 'speaking';

  return (
    <View style={styles.liveScreen}>
      <Modal visible={askVideo} transparent animationType="fade" onRequestClose={() => setAskVideo(false)}>
        <View style={styles.consentBackdrop} accessibilityViewIsModal>
          <DetailCard>
            <Image source={mascotWave} style={styles.consentMascot} />
            <DetailText title>{t('title')}</DetailText>
            <DetailText>{t('video')}</DetailText>
            <DetailText>{t('details', { camera: t('camera') })}</DetailText>
            <View style={styles.controls}>
              <DetailButton primary testID="live-video-consent-agree" label={t('videoConsentAgree')} onPress={() => {
                setAskVideo(false);
                void enableCamera(true);
              }} />
              <DetailButton testID="live-video-consent-cancel" label={t('videoConsentCancel')} onPress={() => setAskVideo(false)} />
            </View>
          </DetailCard>
        </View>
      </Modal>
      {cameraOn && NativeCameraPreview && (
        <NativeCameraPreview style={StyleSheet.absoluteFill} />
      )}
      <View style={styles.topBar}>
        <DetailButton label={t('backToChat')} onPress={() => void endCall(false)} />
        {remainingSeconds > 0 && (
          <Text testID="live-time" style={styles.timer}>
            {t('remaining', { time: timeStr })}
          </Text>
        )}
      </View>

      <View style={styles.stage}>
        <Image
          source={phase === 'speaking' ? mascotSpeak : online ? mascotListen : mascotWave}
          style={[styles.mascot, cameraOn && styles.mascotCompact]}
        />
        <Text style={[styles.title, cameraOn && styles.lightText]}>{t('turnBasedTitle')}</Text>
        <Text accessibilityLiveRegion="polite" style={[styles.caption, cameraOn && styles.lightText]}>
          {statusText}
        </Text>
        <View style={styles.levelTrack}>
          <View style={[styles.levelFill, { width: `${Math.round(micLevel * 100)}%` }]} />
        </View>
        {notice ? <Text testID="live-notice" style={[styles.caption, cameraOn && styles.lightText]}>{notice}</Text> : null}
        {captions.length > 0 && (
          <ScrollView style={styles.captionBox} contentContainerStyle={styles.captionContent}>
            {captions.slice(-4).map(c => (
              <Text key={c.id} style={c.role === 'tutor' ? styles.captionTutor : styles.captionUser}>
                {c.text}
              </Text>
            ))}
          </ScrollView>
        )}
      </View>

      {typing && (
        <View style={styles.inputRow}>
          <DetailField
            accessibilityLabel={t('typeToTutor')}
            placeholder={t('typeToTutor')}
            value={text}
            onChangeText={setText}
            maxLength={500}
            returnKeyType="send"
            onSubmitEditing={sendTyped}
          />
          <DetailButton primary label="➤" onPress={sendTyped} />
        </View>
      )}

      <View style={styles.controlsBar}>
        <DetailButton
          testID="live-mute-btn"
          label={muted ? t('unmuteMic') : t('muteMic')}
          selected={muted}
          onPress={toggleMute}
        />
        <DetailButton
          testID="live-camera-btn"
          label={cameraOn ? t('cameraOff') : t('cameraOn')}
          selected={cameraOn}
          onPress={toggleCamera}
        />
        {cameraOn && (
          <DetailButton testID="live-flip-btn" label="⇄" onPress={switchFacing} />
        )}
        <DetailButton
          label={typing ? t('hideKeyboard') : t('typeToTutor')}
          onPress={() => setTyping(v => !v)}
        />
        <DetailButton
          primary
          testID="live-hangup-btn"
          label={t('hangUp')}
          onPress={() => void endCall(false)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  consentBackdrop: { flex: 1, justifyContent: 'center', padding: 16, backgroundColor: '#24190d80' },
  screen: { flex: 1, backgroundColor: theme.colors.canvas, padding: 16 },
  endedContent: { alignItems: 'center', gap: 12, paddingVertical: 20 },
  liveScreen: { flex: 1, backgroundColor: theme.colors.canvas, justifyContent: 'space-between', padding: 12 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  timer: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    color: theme.colors.ink,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
  },
  stage: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  mascot: { width: 148, height: 148, resizeMode: 'contain' },
  mascotCompact: { width: 92, height: 92 },
  consentMascot: { width: 112, height: 112, resizeMode: 'contain', alignSelf: 'center' },
  title: { fontFamily: theme.fonts.display, fontSize: 30, color: theme.colors.heading, textAlign: 'center' },
  caption: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.inkMuted, textAlign: 'center' },
  lightText: {
    color: theme.colors.surface,
    textShadowColor: 'rgba(0,0,0,0.65)',
    textShadowRadius: 4,
    textShadowOffset: { width: 0, height: 1 },
  },
  levelTrack: { width: 140, height: 6, borderRadius: 3, backgroundColor: theme.colors.line, overflow: 'hidden' },
  levelFill: { height: '100%', backgroundColor: theme.colors.accent },
  captionBox: {
    maxHeight: 140,
    width: '100%',
    backgroundColor: 'rgba(255,253,248,0.88)',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
  },
  captionContent: { padding: 10, gap: 4 },
  captionTutor: { fontFamily: theme.fonts.display, fontSize: 16, color: theme.colors.ink },
  captionUser: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.inkMuted, textAlign: 'right' },
  wordRow: { borderBottomWidth: 1, borderBottomColor: theme.colors.line, paddingVertical: 6 },
  inputRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 8 },
  controlsBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    padding: 10,
    backgroundColor: 'rgba(255,253,248,0.92)',
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.line,
  },
  controls: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
});
