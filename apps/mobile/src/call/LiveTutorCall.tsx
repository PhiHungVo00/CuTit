import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AppState,
  Image,
  Modal,
  NativeEventEmitter,
  Pressable,
  StyleSheet,
  Text,
  View,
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
import { convCallMessages, conversationMessages, liveSummaryMessages } from '../i18n/tools';
import { useLearningState } from '../lesson/learningStore';
import { DetailButton, DetailCard, DetailText } from '../more/DetailParts';
import {
  getDeviceSettings,
  readDeviceSettings,
  subscribeDeviceSettingsChanges,
  updateDeviceSettings,
  useDeviceSettings,
} from '../more/deviceSettings';
import { flush } from '../sync/syncEngine';
import { SessionSummary } from '../chat/SessionSummary';
import { buildSummary } from '../chat/summaryItems';
import { theme } from '../theme';
import { CallPage } from './CallPage';
import { CallView, callViewStyles } from './CallView';
import { liveMedia as callMedia, requestCallPermission as requestPermission } from './liveMedia';
import {
  audioBase64Message,
  audioEndMessage,
  parseLiveMessage,
  setupMessage,
  textMessage,
  videoBase64Message,
  websocketUrl,
} from './liveProtocol';

// Biến cục bộ để TypeScript giữ kết quả kiểm tra máy có hỗ trợ trong các hàm lồng nhau.
const liveMedia = callMedia;
const mascotWave = require('../assets/cutit/cutit-chao.webp');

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

export type LiveWordsResult = NewWord[] | 'error' | 'quota';
export type LoadLiveWords = (signal: AbortSignal) => Promise<LiveWordsResult>;
export type LiveFallbackData = {
  messages?: Caption[];
  turns?: number;
  loadWords?: LoadLiveWords;
};

export function LiveTutorCall({
  video: initialVideo,
  onBack,
  onHome,
  onOpenRoute,
  onFallback,
}: {
  video: boolean;
  onBack(): void;
  onHome(): void;
  onOpenRoute?(route: string): void;
  onFallback(reason: string, data?: LiveFallbackData): void;
}) {
  const t = liveCallMessages.useT();
  const chat = conversationMessages.useT();
  const tc = convCallMessages.useT();
  const ts = liveSummaryMessages.useT();
  const device = useDeviceSettings();
  const learning = useLearningState();

  const [cameraOn, setCameraOn] = useState(initialVideo);
  const [muted, setMuted] = useState(false);
  const [typing, setTyping] = useState(false);
  const [subtitles, setSubtitles] = useState(true);
  const [phase, setPhase] = useState<Phase>(() =>
    device.liveConsent && (!initialVideo || device.liveVideoConsent)
      ? 'connecting'
      : 'consent',
  );
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [turns, setTurns] = useState(0);
  const [newWords, setNewWords] = useState<NewWord[] | 'loading' | 'none' | 'error' | 'quota'>('none');
  const [endedByTime, setEndedByTime] = useState(false);
  const [notice, setNotice] = useState('');
  const [askVideo, setAskVideo] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [videoDetailsOpen, setVideoDetailsOpen] = useState(false);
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
  const turnsRef = useRef(0);
  const endingRef = useRef(false);
  const retriedRef = useRef(false);
  const fallbackRef = useRef(onFallback);
  fallbackRef.current = onFallback;
  const renderedScope = scopeRef.current;
  const renderedEpoch = uiEpoch.current;

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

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

  const fetchWordsWithRetry = async (
    payload: { turns: { role: 'assistant' | 'user'; text: string }[] },
    signal: AbortSignal,
    getToken: (rejected?: string) => Promise<string>,
  ): Promise<LiveWordsResult> => {
    const load = async () =>
      (await request('/v1/live/words', {
        method: 'POST',
        body: payload,
        schema: LiveWordsResponseSchema,
        signal,
        getToken,
      })).newWords;
    if (signal.aborted) return 'error';
    try {
      return await load();
    } catch (err) {
      if (!(err instanceof GatewayRequestError)) return 'error';
      if (err.kind === 'quota') return 'quota';
      if (
        signal.aborted ||
        (err.status !== undefined && err.status < 500) ||
        !['unavailable', 'server', 'timeout', 'offline'].includes(err.kind)
      ) {
        return 'error';
      }
    }
    await new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, 2000);
      signal.addEventListener('abort', done, { once: true });
    });
    if (signal.aborted) return 'error';
    try {
      return await load();
    } catch (err) {
      return err instanceof GatewayRequestError && err.kind === 'quota' ? 'quota' : 'error';
    }
  };

  const loadSummaryWords = async (scope: LiveScope) => {
    const turnsPayload = captionsRef.current
      .filter(c => c.text.trim().length > 0)
      .slice(-60)
      .map(c => ({ role: (c.role === 'tutor' ? 'assistant' : 'user') as 'assistant' | 'user', text: c.text.slice(0, 500) }));
    if (!turnsPayload.some(item => item.role === 'assistant')) return;
    const parsed = LiveWordsRequestSchema.safeParse({ turns: turnsPayload });
    if (!parsed.success) {
      setNewWords('error');
      return;
    }
    setNewWords('loading');
    const result = await fetchWordsWithRetry(parsed.data, scope.controller.signal, tokenFor(scope, scope.controller.signal));
    if (await owns(scope) && valid(scope)) {
      if (Array.isArray(result)) setNewWords(result.length ? result : 'none');
      else setNewWords(result);
    }
  };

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
    await loadSummaryWords(scope);
  };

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
      if (state !== 'background' || !active()) return;
      // Xuống nền: đóng kết nối/micro và chuyển sang màn kết thúc, không gửi phụ đề.
      endingRef.current = true;
      void takeSession(scope);
      teardownRef.current?.();
      setCamera(false);
      setAskVideo(false);
      setMicLevel(0);
      setPhase('ended');
    });

    function fail(reason: string) {
      if (!active()) return;
      const upgrading = scope.upgradingVideo;
      const savedCaptions = captionsRef.current;
      const savedTurns = turnsRef.current;
      const savedOwner = scope.owner;
      const hasTutor = savedCaptions.some(c => c.role === 'tutor' && c.text.trim().length > 0);
      const loadWords: LoadLiveWords | undefined = savedOwner && hasTutor
        ? async (wordSignal: AbortSignal) => {
            const payload = savedCaptions
              .filter(c => c.text.trim().length > 0)
              .slice(-60)
              .map(c => ({ role: (c.role === 'tutor' ? 'assistant' : 'user') as 'assistant' | 'user', text: c.text.slice(0, 500) }));
            const parsed = LiveWordsRequestSchema.safeParse({ turns: payload });
            if (!parsed.success) return 'error';
            const getWordToken = async (rejected?: string) => {
              wordSignal.throwIfAborted();
              if (!(await confirmOwner(savedOwner))) throw new Error('live-owner-changed');
              const tok = await session.getUserToken(savedOwner, rejected);
              if (!tok || !(await confirmOwner(savedOwner))) throw new Error('live-owner-changed');
              wordSignal.throwIfAborted();
              return tok;
            };
            return fetchWordsWithRetry(parsed.data, wordSignal, getWordToken);
          }
        : undefined;
      invalidate();
      if (upgrading) setNotice(t('cameraUnavailable'));
      else if (savedCaptions.length || savedTurns || loadWords) {
        fallbackRef.current(reason, { messages: savedCaptions, turns: savedTurns, loadWords });
      } else {
        fallbackRef.current(reason);
      }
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
          fail(status.enabled ? 'quota_exceeded' : 'live_disabled');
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
        const mintSession = () => request('/v1/live/session', {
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
        let res;
        try {
          res = await mintSession();
        } catch (err) {
          if (
            active() &&
            err instanceof GatewayRequestError &&
            err.code === 'live_consent_required'
          ) {
            const resynced = await flush();
            if (!active() || !await owns(scope) || !active()) return;
            if (!resynced) throw err;
            res = await mintSession();
          } else {
            throw err;
          }
        }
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

  const sendTyped = (text: string) => {
    if (renderedEpoch !== uiEpoch.current || !renderedScope || !activeScope(renderedScope)) return false;
    if (!sendFrameRef.current?.(textMessage(text))) return false;
    appendCaption('user', text, true);
    return true;
  };

  if (phase === 'consent') {
    return (
      <CallPage onBack={onBack}>
        <DetailCard>
          <Image source={mascotWave} style={styles.consentMascot} />
          <DetailText title>{t('title')}</DetailText>
          <DetailText>{t(initialVideo ? 'video' : 'voice')}</DetailText>
          <Pressable
            testID="live-consent-details-toggle"
            accessibilityRole="button"
            accessibilityState={{ expanded: detailsOpen }}
            onPress={() => setDetailsOpen(open => !open)}
            style={styles.detailsToggle}
          >
            <Text style={styles.detailsToggleText}>{chat('consentDetails')} ▾</Text>
          </Pressable>
          {detailsOpen ? <DetailText>{t('details', { camera: initialVideo ? t('camera') : '' })}</DetailText> : null}
          {onOpenRoute ? (
            <Pressable
              testID="live-consent-privacy-link"
              accessibilityRole="link"
              onPress={() => onOpenRoute('/quyen-rieng-tu')}
              style={styles.privacyLink}
            >
              <Text style={styles.privacyLinkText}>{chat('privacyPolicy')}</Text>
            </Pressable>
          ) : null}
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
      </CallPage>
    );
  }

  if (phase === 'ended') {
    return (
      <CallPage onBack={onBack}>
        <Text accessibilityRole="header" style={styles.title}>{chat('callSummary', { n: turns })}</Text>
        {endedByTime && <Text style={styles.caption}>{t('time')}</Text>}
        <DetailCard>
          {newWords === 'loading' && <DetailText>{ts('looking')}</DetailText>}
          {newWords === 'none' && <DetailText>{ts('empty')}</DetailText>}
          {newWords === 'error' && (
            <View style={styles.controls}>
              <DetailText>{ts('error')}</DetailText>
              <DetailButton
                testID="live-words-retry"
                label={ts('retry')}
                onPress={() => {
                  const scope = scopeRef.current;
                  if (scope && valid(scope)) void loadSummaryWords(scope);
                }}
              />
            </View>
          )}
          {newWords === 'quota' && <DetailText>{ts('error')}</DetailText>}
          {Array.isArray(newWords) && <SessionSummary items={buildSummary([], newWords, text => text)} />}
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
          <DetailButton label={chat('backHome')} onPress={onHome} />
        </View>
      </CallPage>
    );
  }

  const timeStr = `${Math.floor(remainingSeconds / 60)}:${String(remainingSeconds % 60).padStart(2, '0')}`;
  const statusText =
    phase === 'speaking'
      ? t('speaking')
      : phase === 'connecting'
        ? t('connecting')
        : muted
          ? tc('micMuted')
          : tc('statusListening');
  const online = phase === 'listening' || phase === 'speaking';

  return (
    <View style={styles.liveScreen}>
      <Modal visible={askVideo} transparent animationType="fade" onRequestClose={() => setAskVideo(false)}>
        <View style={styles.consentBackdrop} accessibilityViewIsModal>
          <DetailCard>
            <Image source={mascotWave} style={styles.consentMascot} />
            <DetailText title>{t('title')}</DetailText>
            <DetailText>{t('video')}</DetailText>
            <Pressable
              testID="live-video-consent-details-toggle"
              accessibilityRole="button"
              accessibilityState={{ expanded: videoDetailsOpen }}
              onPress={() => setVideoDetailsOpen(open => !open)}
              style={styles.detailsToggle}
            >
              <Text style={styles.detailsToggleText}>{chat('consentDetails')} ▾</Text>
            </Pressable>
            {videoDetailsOpen ? <DetailText>{t('details', { camera: t('camera') })}</DetailText> : null}
            {onOpenRoute ? (
              <Pressable
                accessibilityRole="link"
                onPress={() => {
                  setAskVideo(false);
                  onOpenRoute('/quyen-rieng-tu');
                }}
                style={styles.privacyLink}
              >
                <Text style={styles.privacyLinkText}>{chat('privacyPolicy')}</Text>
              </Pressable>
            ) : null}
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
      <CallView
        testPrefix="live"
        mood={phase === 'speaking' ? 'noi' : online ? 'nghe' : 'chao'}
        status={statusText}
        time={remainingSeconds > 0 ? { text: timeStr, label: t('remaining', { time: timeStr }), testID: 'live-time' } : null}
        level={online ? micLevel : 0}
        messages={captions}
        subtitles={subtitles}
        onSubtitles={() => setSubtitles(on => !on)}
        camera={{ on: cameraOn, onToggle: toggleCamera, onFlip: switchFacing, disabled: !online }}
        mic={{ on: !muted, onToggle: toggleMute }}
        typing={typing}
        onTyping={setTyping}
        onSend={sendTyped}
        sendDisabled={!online}
        onHangup={() => { if (renderedEpoch === uiEpoch.current) void endCall(false); }}
        onBack={() => {
          if (renderedEpoch !== uiEpoch.current) return;
          invalidate();
          onBack();
        }}
      >
        {notice ? <Text testID="live-notice" accessibilityLiveRegion="polite" style={callViewStyles.note}>{notice}</Text> : null}
      </CallView>
    </View>
  );
}

const styles = StyleSheet.create({
  consentBackdrop: { flex: 1, justifyContent: 'center', padding: 16, backgroundColor: '#24190d80' },
  liveScreen: { flex: 1, backgroundColor: theme.colors.canvas },
  consentMascot: { width: 112, height: 112, resizeMode: 'contain', alignSelf: 'center' },
  title: { fontFamily: theme.fonts.display, fontSize: 22, color: theme.colors.heading },
  caption: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.inkMuted },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  detailsToggle: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  detailsToggleText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: theme.colors.ink },
  privacyLink: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' },
  privacyLinkText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: theme.colors.ink, textDecorationLine: 'underline' },
});
