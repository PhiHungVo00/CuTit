import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  LiveStatusResponseSchema,
  LiveWordsRequestSchema,
  LiveWordsResponseSchema,
} from '@vietlearning/contracts/api';
import { acquireAudio } from '@vietlearning/shared/audio/focus';
import { onAccountLocked, session } from '../auth/session';
import { getSpeechPreferences } from '../audio/playSample';
import { liveCallMessages } from '../i18n/messages';
import { useLearningState } from '../lesson/learningStore';
import { DetailButton, DetailCard, DetailField, DetailText } from '../more/DetailParts';
import {
  getDeviceSettings,
  readDeviceSettings,
  subscribeDeviceSettingsChanges,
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
type LiveOwner = { userId: string; kind: 'guest' | 'account' };
type LiveScope = {
  controller: AbortController;
  connection: AbortController;
  owner?: LiveOwner;
  creatingGuest: boolean;
  guestId?: string;
  sessionId?: string;
  requiresConsent: boolean;
  videoAuthorized: boolean;
  upgradingVideo: boolean;
};

async function confirmOwner(owner: LiveOwner): Promise<boolean> {
  try {
    if (session.blockedReason()) return false;
    const current = await session.info();
    return !session.blockedReason() && current?.userId === owner.userId && current.kind === owner.kind;
  } catch {
    return false;
  }
}

// The end request contains no transcript. Even after cancellation it may only
// use the exact original owner; an ended/changed session is left to server expiry.
async function closeExact(owner: LiveOwner, id: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    if (!await confirmOwner(owner)) return false;
    await request(`/v1/live/session/${id}/end`, {
      method: 'POST',
      schema: LiveEndResponseSchema,
      signal: controller.signal,
      getToken: async rejected => {
        controller.signal.throwIfAborted();
        const token = await session.getUserToken(owner, rejected);
        if (!token || !await confirmOwner(owner)) throw new Error('live-owner-changed');
        controller.signal.throwIfAborted();
        return token;
      },
    });
    return true;
  } catch {
    // Gateway tự thu hồi phiên nếu đứt mạng hoặc phiên xác thực không còn.
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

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
  const [connectionRevision, setConnectionRevision] = useState(0);

  const socketRef = useRef<WebSocket | null>(null);
  const sendFrameRef = useRef<((message: string) => boolean) | null>(null);
  const teardownRef = useRef<(() => void) | null>(null);
  const scopeRef = useRef<LiveScope | null>(null);
  const mountedRef = useRef(false);
  const consentPending = useRef(false);
  const uiEpoch = useRef(0);
  const hardwareRef = useRef<LiveScope | null>(null);
  const micStartRef = useRef<Promise<boolean> | null>(null);
  const handleRef = useRef<string | undefined>(undefined);
  const mutedRef = useRef(false);
  const cameraOnRef = useRef(initialVideo);
  const cameraAttempt = useRef(0);
  const cameraPending = useRef(false);
  const cameraReady = useRef(false);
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
  const renderedScope = scopeRef.current;
  const renderedEpoch = uiEpoch.current;

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  function setCamera(enabled: boolean) {
    cameraOnRef.current = enabled;
    setCameraOn(enabled);
  }

  function newScope(requiresConsent: boolean, advanceEpoch = true): LiveScope {
    scopeRef.current?.controller.abort();
    scopeRef.current?.connection.abort();
    const scope = {
      controller: new AbortController(),
      connection: new AbortController(),
      creatingGuest: false,
      requiresConsent,
      videoAuthorized: false,
      upgradingVideo: false,
    };
    scopeRef.current = scope;
    if (advanceEpoch) uiEpoch.current += 1;
    return scope;
  }

  function valid(scope: LiveScope, requireConsent = true) {
    return mountedRef.current && scopeRef.current === scope &&
      !scope.controller.signal.aborted && !session.blockedReason() &&
      (!requireConsent || getDeviceSettings().liveConsent === true);
  }

  function activeScope(scope: LiveScope) {
    return valid(scope) && !scope.connection.signal.aborted && !endingRef.current;
  }

  async function owns(scope: LiveScope, requireConsent = true) {
    if (!valid(scope, requireConsent) || !scope.owner) return false;
    const matches = await confirmOwner(scope.owner);
    if (!matches && valid(scope, false)) invalidate();
    return matches && valid(scope, requireConsent);
  }

  async function resolveOwner(scope: LiveScope) {
    if (!valid(scope, false)) return false;
    if (scope.owner) return owns(scope, false);
    let current = await session.info();
    if (!valid(scope, false)) return false;
    if (!current) {
      // Only a fresh explicit call may establish a new guest before any capture.
      // Any other session transition invalidates the operation synchronously.
      scope.creatingGuest = true;
      try {
        if (!await session.getToken()) return false;
        current = await session.info();
      } finally {
        scope.creatingGuest = false;
      }
      if (!current || current.kind !== 'guest' || current.userId !== scope.guestId) return false;
    }
    if (!valid(scope, false)) return false;
    scope.owner = { userId: current.userId, kind: current.kind };
    return owns(scope, false);
  }

  function tokenFor(scope: LiveScope, signal: AbortSignal) {
    return async (rejected?: string) => {
      signal.throwIfAborted();
      if (!await owns(scope) || !scope.owner) throw new Error('live-owner-changed');
      const token = await session.getUserToken(scope.owner, rejected);
      if (!token || !await owns(scope)) throw new Error('live-owner-changed');
      signal.throwIfAborted();
      return token;
    };
  }

  function takeSession(scope: LiveScope) {
    const id = scope.sessionId;
    scope.sessionId = undefined;
    return id && scope.owner ? closeExact(scope.owner, id) : Promise.resolve(false);
  }

  async function startCamera(attempt: number, scope: LiveScope) {
    const current = () => activeScope(scope) && attempt === cameraAttempt.current &&
      hardwareRef.current === scope && scope.videoAuthorized && getDeviceSettings().liveVideoConsent;
    if (!liveMedia || !current()) return;
    cameraReady.current = false;
    try {
      if (!(await liveMedia.startCamera(frontRef.current))) throw new Error('camera-unavailable');
      if (current()) cameraReady.current = true;
    } catch {
      if (current()) {
        setCamera(false);
        setNotice(t('cameraUnavailable'));
      }
    }
  }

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
    cameraReady.current = false;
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

  function resetDisplay() {
    captionsRef.current = [];
    activeCaptionRef.current = {};
    tutorRespondedRef.current = false;
    setCaptions([]);
    setTurns(0);
    setNewWords('none');
    setEndedByTime(false);
    setRemainingSeconds(0);
    setMicLevel(0);
    setText('');
    setTyping(false);
    setAskVideo(false);
    setMuted(false);
    mutedRef.current = false;
    setNotice('');
  }

  function invalidate() {
    const scope = scopeRef.current;
    scopeRef.current = null;
    uiEpoch.current += 1;
    consentPending.current = false;
    endingRef.current = true;
    scope?.controller.abort();
    scope?.connection.abort();
    teardownRef.current?.();
    if (scope) void takeSession(scope);
    if (mountedRef.current) {
      setCamera(false);
      resetDisplay();
      // Require a new explicit call; never fallback or resume on a new owner.
      setPhase('consent');
    }
  }

  useLayoutEffect(() => {
    mountedRef.current = true;
    const offUser = session.onUserChange(event => {
      const scope = scopeRef.current;
      if (scope && valid(scope, false) && scope.creatingGuest && !scope.owner &&
        !scope.guestId && event.reason === 'guest' && event.userId) {
        scope.guestId = event.userId;
      } else {
        invalidate();
      }
    });
    const offBefore = session.onBeforeEnd(async () => { invalidate(); });
    const offLocked = onAccountLocked(invalidate);
    const offSettings = subscribeDeviceSettingsChanges(() => {
      const scope = scopeRef.current;
      if (scope?.requiresConsent && !getDeviceSettings().liveConsent) {
        invalidate();
      } else if (!getDeviceSettings().liveVideoConsent &&
        (cameraOnRef.current || cameraPending.current)) {
        cameraAttempt.current += 1;
        cameraPending.current = false;
        cameraReady.current = false;
        setCamera(false);
        liveMedia?.stopCamera();
        setAskVideo(false);
      }
    });
    return () => {
      mountedRef.current = false;
      offUser();
      offBefore();
      offLocked();
      offSettings();
      invalidate();
    };
  }, []);

  const endCall = async (byTime = false) => {
    const scope = scopeRef.current;
    if (!scope || !valid(scope, false) || endingRef.current) return;
    if (scope.upgradingVideo && scope.connection.signal.aborted) {
      invalidate();
      return;
    }
    if (!activeScope(scope)) return;
    endingRef.current = true;
    const close = takeSession(scope);
    teardownRef.current?.();
    if (byTime) setEndedByTime(true);
    setAskVideo(false);
    setPhase('ended');
    await close;
    if (!await owns(scope) || !valid(scope)) return;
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
            signal: scope.controller.signal,
            getToken: tokenFor(scope, scope.controller.signal),
          });
          if (await owns(scope) && valid(scope)) setNewWords(res.newWords.length ? res.newWords : 'none');
        } catch {
          if (valid(scope)) setNewWords('none');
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

    const scope = scopeRef.current ?? newScope(true, false);
    scope.requiresConsent = true;
    const signal = scope.connection.signal;
    const getToken = tokenFor(scope, signal);
    let cancelled = false;
    const active = () => !cancelled && !signal.aborted && activeScope(scope);
    hardwareRef.current = scope;
    retriedRef.current = false;
    handleRef.current = undefined;
    const releaseAudio = acquireAudio('call');
    let countdown: ReturnType<typeof setInterval> | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let setupTimer: ReturnType<typeof setTimeout> | undefined;
    const emitter = new NativeEventEmitter(liveMedia);

    const audioSub = emitter.addListener('liveAudioChunk', event => {
      const ev = event as { data: string; rms: number };
      if (!active() || mutedRef.current) return;
      setMicLevel(Math.min(1, ev.rms * 6));
      sendFrameRef.current?.(audioBase64Message(ev.data));
    });

    const videoSub = emitter.addListener('liveVideoFrame', event => {
      const ev = event as { data: string };
      if (!active() || !scope.videoAuthorized || !cameraReady.current || !cameraOnRef.current || !getDeviceSettings().liveVideoConsent) return;
      if ((socketRef.current?.bufferedAmount ?? 0) < VIDEO_BUFFER_LIMIT) {
        sendFrameRef.current?.(videoBase64Message(ev.data));
      }
    });

    const cameraSub = emitter.addListener('liveCameraError', () => {
      if (active()) {
        cameraReady.current = false;
        setCamera(false);
        setNotice(t('cameraUnavailable'));
      }
    });

    const playSub = emitter.addListener('livePlaybackState', event => {
      const ev = event as { playing: boolean };
      if (!active()) return;
      setPhase(prev =>
        prev === 'listening' || prev === 'speaking'
          ? ev.playing
            ? 'speaking'
            : 'listening'
          : prev,
      );
    });

    const appSub = AppState.addEventListener('change', state => {
      if (state === 'background' && active()) invalidate();
    });

    function fail(reason: string) {
      if (!active()) return;
      const upgrading = scope.upgradingVideo;
      invalidate();
      if (upgrading) setNotice(t('cameraUnavailable'));
      else fallbackRef.current(reason);
    }

    const connectSocket = (creds: { url: string; token: string; model: string }, handle?: string) => {
      if (!active()) return;
      const ws = new WebSocket(websocketUrl(creds.url, creds.token));
      socketRef.current = ws;
      let ready = false;
      const current = () => active() && socketRef.current === ws;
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
            clearTimeout(setupTimer);
            // Do not let a late native start from a cancelled call overlap a
            // replacement. Stop the old mic before starting the new one.
            try {
              if (micStartRef.current) await micStartRef.current.catch(() => false);
              if (!current() || !await owns(scope) || !current()) return;
              liveMedia.preparePlayer();
              const pending = liveMedia.startMic();
              micStartRef.current = pending;
              try {
                if (!await pending) throw new Error('mic-unavailable');
              } finally {
                if (micStartRef.current === pending) {
                  micStartRef.current = null;
                  if (!active()) liveMedia.stopMic();
                }
              }
            } catch {
              if (current()) fail('mic');
              return;
            }
            if (!current()) return;
            ready = true;
            scope.upgradingVideo = false;
            setPhase('listening');
            if (cameraOnRef.current && getDeviceSettings().liveVideoConsent) {
              await startCamera(cameraAttempt.current, scope);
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
        if (!await resolveOwner(scope) || !active()) {
          if (valid(scope, false)) invalidate();
          return;
        }
        const status = await request('/v1/live/status', {
          schema: LiveStatusResponseSchema, signal, getToken,
        });
        if (!active() || !await owns(scope) || !active()) return;
        if (!status.enabled || status.remainingSeconds <= 0 || status.maxCallSeconds <= 0) {
          fail(status.enabled ? 'quota_exceeded' : 'unavailable');
          return;
        }
        if (!(await requestPermission('mic'))) {
          if (active()) setNotice(t('micPermissionDenied'));
          fail('mic');
          return;
        }
        if (!active() || !await owns(scope) || !active()) return;
        if (cameraOnRef.current) {
          const granted = getDeviceSettings().liveVideoConsent && await requestPermission('camera');
          if (!active() || !await owns(scope) || !active()) return;
          if (!granted) {
            setNotice(t('cameraPermissionDenied'));
            setCamera(false);
          }
        }
        const synchronized = await flush();
        if (!active() || !await owns(scope) || !active()) return;
        if (!synchronized) {
          fail('unavailable');
          return;
        }
        const [dev, speech] = await Promise.all([readDeviceSettings(), getSpeechPreferences()]);
        if (!active() || !await owns(scope) || !active()) return;
        const level = Math.max(1, Math.min(6, learning.onboarding?.level ?? 1));
        const requestedVideo = cameraOnRef.current && getDeviceSettings().liveVideoConsent;
        if (scope.upgradingVideo && !requestedVideo) {
          fail('camera');
          return;
        }
        const res = await request('/v1/live/session', {
          method: 'POST',
          body: {
            persona: dev.persona,
            dialect: speech.dialect,
            level,
            explanationLanguage: dev.uiLanguage,
            video: requestedVideo,
          },
          schema: LiveSessionResponseSchema,
          signal,
          getToken,
        });
        if (!active() || !await owns(scope) || !active()) {
          if (scope.owner) void closeExact(scope.owner, res.sessionId);
          return;
        }
        scope.sessionId = res.sessionId;
        scope.videoAuthorized = requestedVideo;
        const deadline = Math.min(Date.now() + res.maxSeconds * 1000, Date.parse(res.expiresAt));
        const tick = () => {
          if (!active()) return;
          const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
          setRemainingSeconds(left);
          if (left <= 0) void endCall(true);
        };
        tick();
        countdown = setInterval(tick, 1000);
        heartbeat = setInterval(() => {
          if (!active() || !scope.sessionId) return;
          void send(`/v1/live/session/${scope.sessionId}/heartbeat`, 'POST', undefined,
            signal, undefined, false, { getToken }).catch(() => {
            // Without a confirmed heartbeat, do not continue sending direct
            // media under a possibly revoked server authorization.
            if (active()) invalidate();
          });
        }, res.heartbeatSeconds * 1000);
        connectSocket({ url: res.url, token: res.token, model: res.model });
      } catch (err) {
        if (!active()) return;
        const code = err instanceof GatewayRequestError ? err.code : undefined;
        fail(code ?? 'unavailable');
      }
    })();

    function teardown() {
      if (cancelled) return;
      cancelled = true;
      scope.connection.abort();
      clearInterval(countdown);
      clearInterval(heartbeat);
      clearTimeout(setupTimer);
      audioSub.remove();
      videoSub.remove();
      playSub.remove();
      cameraSub.remove();
      appSub.remove();
      if (hardwareRef.current === scope) {
        hardwareRef.current = null;
        cleanupHardware();
      }
      void takeSession(scope);
      releaseAudio();
    }
    teardownRef.current = teardown;
    return () => {
      teardown();
      if (teardownRef.current === teardown) teardownRef.current = null;
    };
  }, [callActive, connectionRevision]);

  const toggleMute = () => {
    if (!renderedScope || !activeScope(renderedScope)) return;
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    if (next) {
      setMicLevel(0);
      sendFrameRef.current?.(audioEndMessage());
    }
  };

  const enableCamera = async (consentGranted = false) => {
    const scope = renderedScope;
    if (!scope || !activeScope(scope) || !liveMedia || cameraPending.current || !socketRef.current) return;
    cameraPending.current = true;
    const attempt = ++cameraAttempt.current;
    const current = () => attempt === cameraAttempt.current && activeScope(scope);
    try {
      if (!await owns(scope) || !current()) return;
      if (consentGranted) await updateDeviceSettings({ liveVideoConsent: true }, current);
      if (!current() || !getDeviceSettings().liveVideoConsent) return;
      if (!(await requestPermission('camera'))) {
        if (current()) setNotice(t('cameraPermissionDenied'));
        return;
      }
      if (!current() || !await owns(scope) || !current() || !getDeviceSettings().liveVideoConsent) return;
      if (!await flush() || !await owns(scope) || !current() || !getDeviceSettings().liveVideoConsent) return;
      setNotice('');
      if (!scope.videoAuthorized) {
        // A voice ticket never authorizes image frames. Close it before
        // requesting a new video ticket on the user's explicit camera action.
        const close = takeSession(scope);
        scope.upgradingVideo = true;
        teardownRef.current?.();
        const closed = await close;
        if (!valid(scope) || !await owns(scope) || !valid(scope)) return;
        if (!closed || !getDeviceSettings().liveVideoConsent) {
          invalidate();
          setNotice(t('cameraUnavailable'));
          return;
        }
        activeCaptionRef.current = {};
        tutorRespondedRef.current = false;
        scope.connection = new AbortController();
        setCamera(true);
        setRemainingSeconds(0);
        setMicLevel(0);
        setPhase('connecting');
        setConnectionRevision(n => n + 1);
        return;
      }
      setCamera(true);
      await startCamera(attempt, scope);
    } catch {
      if (current()) setNotice(t('cameraPermissionDenied'));
    } finally {
      if (current()) cameraPending.current = false;
    }
  };

  const toggleCamera = () => {
    if (!renderedScope || !activeScope(renderedScope)) return;
    if (cameraOnRef.current) {
      cameraAttempt.current += 1;
      cameraPending.current = false;
      cameraReady.current = false;
      setCamera(false);
      liveMedia?.stopCamera();
    } else if (phase !== 'connecting') {
      if (getDeviceSettings().liveVideoConsent) void enableCamera();
      else setAskVideo(true);
    }
  };

  const switchFacing = () => {
    const scope = renderedScope;
    if (!scope || !activeScope(scope)) return;
    frontRef.current = !frontRef.current;
    if (cameraOnRef.current) {
      cameraPending.current = false;
      void startCamera(++cameraAttempt.current, scope);
    }
  };

  const sendTyped = () => {
    if (!renderedScope || !activeScope(renderedScope)) return;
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
          {notice ? <DetailText>{notice}</DetailText> : null}
          <View style={styles.controls}>
            <DetailButton
              primary
              testID="live-consent-agree"
              label={t('agree')}
              onPress={() => {
                if (renderedEpoch !== uiEpoch.current || consentPending.current) return;
                consentPending.current = true;
                const scope = newScope(false);
                const refuse = () => {
                  if (scopeRef.current !== scope || !mountedRef.current) return;
                  invalidate();
                  setNotice(device.uiLanguage === 'en'
                    ? 'Could not confirm your session or call permission. Please try again.'
                    : 'Chưa xác nhận được phiên hoặc quyền gọi. Vui lòng thử lại.');
                };
                void (async () => {
                  try {
                    if (!await resolveOwner(scope) || !valid(scope, false)) {
                      refuse();
                      return;
                    }
                    await updateDeviceSettings({
                      liveConsent: true,
                      ...(initialVideo ? { liveVideoConsent: true } : {}),
                    }, () => valid(scope, false));
                    if (!await owns(scope) || !valid(scope)) {
                      refuse();
                      return;
                    }
                    scope.requiresConsent = true;
                    setCamera(initialVideo && getDeviceSettings().liveVideoConsent);
                    endingRef.current = false;
                    setPhase('connecting');
                  } catch {
                    refuse();
                  } finally {
                    if (scopeRef.current === scope) consentPending.current = false;
                  }
                })();
              }}
            />
            <DetailButton
              testID="live-consent-legacy"
              label={t('legacy')}
              onPress={() => { if (renderedEpoch === uiEpoch.current) onFallback('declined'); }}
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
              const previous = scopeRef.current;
              if (!previous || previous !== renderedScope || !valid(previous)) return;
              // Retry belongs to the same authenticated owner until the user
              // explicitly enters a new consent screen.
              const scope = newScope(true);
              scope.owner = previous.owner;
              endingRef.current = false;
              resetDisplay();
              setCamera(initialVideo && getDeviceSettings().liveVideoConsent);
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
        <DetailButton label={t('backToChat')} onPress={() => { if (renderedEpoch === uiEpoch.current) void endCall(false); }} />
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
            onChangeText={value => { if (renderedEpoch === uiEpoch.current && renderedScope && activeScope(renderedScope)) setText(value); }}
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
          onPress={() => { if (renderedEpoch === uiEpoch.current && renderedScope && activeScope(renderedScope)) setTyping(v => !v); }}
        />
        <DetailButton
          primary
          testID="live-hangup-btn"
          label={t('hangUp')}
          onPress={() => { if (renderedEpoch === uiEpoch.current) void endCall(false); }}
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
