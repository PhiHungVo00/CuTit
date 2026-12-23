import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { acquireAudio } from '@vietlearning/shared/audio/focus';
import { learnerStore } from '@vietlearning/state';
import { CuTit } from '@vietlearning/ui';
import { CallMediaConsent } from '../../chat/VoiceConsent';
import type { ChatMessage } from '../../chat/useChatSession';
import { CallCaptions, CallComposer, CallControls, CallStage } from '../CallParts';
import type { CameraOffReason } from '../callMachine';
import { onCallBackground, type SubscribeBackground } from '../background';
import { useT as useCallT } from '../i18n';
import { useT } from './i18n';
import LiveCallSummary from './LiveCallSummary';
import type { LiveSession, LiveCaption, LiveState, LoadLiveWords } from './liveSession';
import { PcmPlayer } from './player';

export type LiveFallback = {
  reason: 'declined' | 'failed' | 'quota' | 'mic';
  video: boolean;
  messages?: ChatMessage[];
  turns?: number;
  getWords?: LoadLiveWords | null;
};

export interface LiveCallProps {
  video: boolean;
  subtitles: boolean;
  onSubtitles: () => void;
  onFallback: (fallback: LiveFallback) => void;
  onAgain: () => void;
  subscribeBackground?: SubscribeBackground;
}

const connecting: LiveState = { phase: 'connecting', captions: [], remainingSeconds: 0, micLevel: 0, turns: 0 };
const messagesFrom = (captions: readonly LiveCaption[]): ChatMessage[] =>
  captions.map(({ id, text, role }) => ({ id: `live-${id}`, text, role }));
const hasTutorCaption = (captions: readonly LiveCaption[]) =>
  captions.some(({ role, text }) => role === 'tutor' && text.trim());
const wordsFor = (session: LiveSession, captions: readonly LiveCaption[]): LoadLiveWords | null =>
  hasTutorCaption(captions) ? (signal) => session.fetchWords(captions, signal) : null;

function isConsented(video: boolean) {
  const { consents } = learnerStore.getState();
  return consents.live === true && (!video || consents.liveVideo === true);
}

async function syncConsent(video: boolean, retry: boolean, signal: AbortSignal) {
  await new Promise<void>((done) => {
    let waiting = true;
    const finish = () => {
      waiting = false;
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      done();
    };
    const timer = setTimeout(finish, 4000);
    signal.addEventListener('abort', finish, { once: true });
    void (async () => {
      const sync = await import('@vietlearning/state/sync');
      if (!waiting || signal.aborted || !isConsented(video)) return;
      if (retry) {
        const keys = video ? ['live', 'liveVideo'] : ['live'];
        for (const key of keys) sync.enqueueSyncEvent({ type: 'consent.grant', key, version: sync.CONSENT_VERSIONS[key] });
      }
      await sync.getSyncEngine()?.flush();
    })().then(finish, finish);
  });
}

export function LiveCall({ video, subtitles, onSubtitles, onFallback, onAgain, subscribeBackground }: LiveCallProps) {
  const t = useT();
  const tc = useCallT();
  const [agreed, setAgreed] = useState(() => isConsented(video));
  const [state, setState] = useState(connecting);
  const [getWords, setGetWords] = useState<LoadLiveWords | null>(null);
  const [cameraNote, setCameraNote] = useState<CameraOffReason | null>(null);
  const [cameraOn, setCameraOn] = useState(video);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const camera = useRef(video);
  const current = useRef<LiveSession>();
  const prepared = useRef<PcmPlayer>();
  const hangUp = useRef<() => void>();
  const fallback = useRef(onFallback);
  fallback.current = onFallback;

  const setVideo = useCallback((element: HTMLVideoElement | null) => {
    current.current?.setVideo(element && camera.current && isConsented(true) ? element : null);
  }, []);
  const cameraOff = useCallback((reason: CameraOffReason) => {
    camera.current = false;
    setVideo(null);
    setCameraOn(false);
    setCameraNote(reason);
  }, [setVideo]);

  useLayoutEffect(() => {
    if (!agreed) return;
    const lifetime = new AbortController();
    const { signal } = lifetime;
    const release = acquireAudio('call');
    let finished = false;

    function finish(reason: 'stop' | 'background') {
      if (finished) return;
      if (current.current) {
        void current.current.stop(reason);
      } else {
        finished = true;
        prepared.current?.dispose();
        prepared.current = undefined;
        release();
        setState({ ...connecting, phase: 'ended', reason });
      }
    }

    function fail(reason: LiveFallback['reason'], next: LiveState = connecting, session?: LiveSession) {
      if (finished || signal.aborted) return;
      finished = true;
      prepared.current?.dispose();
      prepared.current = undefined;
      release();
      fallback.current({
        reason,
        video: camera.current,
        turns: next.turns,
        messages: messagesFrom(next.captions),
        getWords: session && next.captions.length ? wordsFor(session, next.captions) : undefined,
      });
    }

    async function connect(retry: boolean) {
      try {
        const [{ LiveSession }] = await Promise.all([import('./liveSession'), syncConsent(camera.current, retry, signal)]);
        if (signal.aborted || finished) return;
        if (document.hidden) return finish('background');
        if (!isConsented(camera.current)) return fail('failed');
        const { preferences, profile } = learnerStore.getState();
        const live = new LiveSession({
          player: prepared.current,
          onState(next) {
            if (signal.aborted || finished) return;
            if (next.phase === 'failed') {
              current.current = undefined;
              const error = next.error;
              if (error?.code === 'consent_required' && !retry) {
                void connect(true);
              } else {
                fail(error?.code === 'quota' ? 'quota' :
                  error?.code === 'mic' && error.captureCode === 'permission-denied' ? 'mic' : 'failed', next, live);
              }
              return;
            }
            if (next.reason === 'expired') return fail('failed', next, live);
            if (next.phase === 'ended') {
              finished = true;
              release();
              if (next.reason !== 'background') {
                setGetWords(() => wordsFor(live, next.captions));
              }
            }
            setState(next);
          }
        });
        prepared.current = undefined;
        current.current = live;
        void live.start({
          video: camera.current,
          prefs: { persona: preferences.persona, dialect: preferences.dialect, level: profile.level, explanationLanguage: preferences.uiLanguage },
        });
      } catch {
        fail('failed');
      }
    }

    const background = () => finish('background');
    hangUp.current = () => finish('stop');
    const removeBackground = onCallBackground(background, subscribeBackground);
    const unsubscribe = learnerStore.subscribe(({ consents }) => {
      if (!consents.live) background();
      if (camera.current && !consents.liveVideo) cameraOff('user');
    });
    void connect(false);

    return () => {
      lifetime.abort();
      unsubscribe();
      removeBackground();
      hangUp.current = undefined;
      void current.current?.stop('background');
      current.current = undefined;
      prepared.current?.dispose();
      prepared.current = undefined;
      release();
    };
  }, [agreed, cameraOff, subscribeBackground]);

  if (!agreed) {
    return (
      <section className="flex flex-col items-center gap-3 rounded-2xl border border-line-strong bg-surface p-5 text-center shadow-card">
        <CuTit mood="chao" size={112} />
        <CallMediaConsent
          text={t('details', { camera: video ? t('camera') : '' })}
          copy={{ title: t('title'), summary: t(video ? 'video' : 'voice'), agree: t('agree'), cancel: t('legacy') }}
          onCancel={() => fallback.current({ reason: 'declined', video })}
          onAgree={() => {
            // Một số trình duyệt chỉ cho mở AudioContext trong thao tác bấm trực tiếp.
            const player = new PcmPlayer();
            try {
              player.prepare();
              prepared.current = player;
            } catch {
              player.dispose();
            }
            learnerStore.setState(({ consents }) => ({
              consents: { ...consents, live: true, ...(video ? { liveVideo: true } : {}) },
            }));
            setAgreed(true);
          }}
        />
      </section>
    );
  }
  if (state.phase === 'ended') {
    return <LiveCallSummary turns={state.turns} loadWords={getWords} onAgain={onAgain} note={state.reason === 'time' ? t('time') : undefined} />;
  }

  const online = state.phase === 'listening' || state.phase === 'speaking';
  const time = `${Math.floor(state.remainingSeconds / 60)}:${String(state.remainingSeconds % 60).padStart(2, '0')}`;
  return (
    <>
      <CallStage
        mood={state.phase === 'speaking' ? 'noi' : online ? 'nghe' : 'chao'}
        status={state.phase === 'speaking' ? t('speaking') : online ? tc('statusListening') : t('connecting')}
        camera={{ onVideo: online && cameraOn ? setVideo : undefined, onOff: cameraOff, note: cameraNote }}
        level={online ? state.micLevel : undefined}
      >
        {state.remainingSeconds > 0 && <p className="m-0 text-sm font-bold text-ink-muted" data-testid="live-time">{t('remaining', { time })}</p>}
      </CallStage>
      {typing && <CallComposer draft={draft} onDraft={setDraft} disabled={!online} onSend={(text) => {
        if (current.current?.sendText(text)) setDraft('');
      }} />}
      <CallControls
        subtitles={subtitles}
        onSubtitles={onSubtitles}
        typing={typing}
        onInput={() => setTyping((value) => !value)}
        onHangup={() => hangUp.current?.()}
      />
      <CallCaptions messages={messagesFrom(state.captions)} visible={subtitles} />
    </>
  );
}
