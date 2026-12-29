import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import { useSearchParams } from 'react-router-dom';
import { canOpenAppSettings, openAppSettings } from '@vietlearning/native';
import { learnerStore, useLearner } from '@vietlearning/state';
import { Button, CuTit, Icon } from '@vietlearning/ui';
import { VoiceConsent } from '../chat/VoiceConsent';
import { useT } from '../i18n';
import { CallCaptions, CallPage, CallSummary, CallView } from './CallParts';
import { onCallBackground, type SubscribeBackground } from './background';
import { useCall } from './useCall';
import { useT as useCallT } from './i18n';
import type { LiveCallProps, LiveFallback } from './live/LiveCall';
import type { getLiveStatus } from './live/status';

const full = { width: '100%' } as const;
const LiveCallSummary = lazy(() => import('./live/LiveCallSummary'));
let useRegularCallThisSession = false;

/** Màn gọi thoại với Bé Cu Tít (GĐ3): nói → STT → LLM → đọc trả lời, phụ đề, nói chậm, gõ thay nói. */
export function CallScreen({ subscribeBackground }: { subscribeBackground?: SubscribeBackground } = {}) {
  const [params, setParams] = useSearchParams();
  const wantVideo = params.get('video') === '1';
  const [callKey, setCallKey] = useState(0);
  return (
    <div className="relative min-h-dvh bg-canvas px-4 pb-8 pt-[calc(16px+env(safe-area-inset-top))] font-sans text-ink">
      <Call
        key={`${callKey}:${wantVideo}`}
        wantVideo={wantVideo}
        onAgain={() => setCallKey((k) => k + 1)}
        onSwitchToVideo={() => setParams({ video: '1' }, { replace: true })}
        subscribeBackground={subscribeBackground}
      />
    </div>
  );
}

function Call({ wantVideo, onAgain, onSwitchToVideo, subscribeBackground }: {
  wantVideo: boolean; onAgain: () => void; onSwitchToVideo: () => void; subscribeBackground?: SubscribeBackground;
}) {
  const t = useT();
  const tc = useCallT();
  const { state, dispatch, setVideoElement, onCameraOff, session, voice, words, turnsLeft, slow, setSlow, replaySlow } = useCall();
  const consent = useLearner((s) => s.consents.voice === true);
  const [askConsent, setAskConsent] = useState(false);
  const [subtitles, setSubtitles] = useState(true);
  const [Live, setLive] = useState<ComponentType<LiveCallProps>>();
  const [fallback, setFallback] = useState<LiveFallback>();
  const liveStatus = useRef<Awaited<ReturnType<typeof getLiveStatus>>>();
  const pending = useRef<AbortController>();
  const attempt = useRef<AbortController>();
  const { phase } = state;
  const regularVideo = fallback?.video ?? wantVideo;

  useEffect(() => {
    const controller = new AbortController();
    attempt.current = controller;
    void import('./live/status').then(({ getLiveStatus }) => {
      if (!controller.signal.aborted) return getLiveStatus(controller.signal);
    }).then((status) => {
      if (controller.signal.aborted) return;
      liveStatus.current = status;
      controller.abort(); // Đánh thức lần bấm đang đợi kết quả.
    }, () => controller.abort());
    const cancelPending = () => {
      pending.current?.abort();
      pending.current = undefined;
    };
    const removeBackground = onCallBackground(cancelPending, subscribeBackground);
    return () => {
      cancelPending();
      controller.abort();
      removeBackground();
    };
  }, [subscribeBackground]);

  const startRegular = (input: 'voice' | 'text', video: boolean) => {
    if (input === 'voice' && !learnerStore.getState().consents.voice) return setAskConsent(true);
    dispatch({ type: 'START', video: input === 'voice' && video });
    if (input === 'text') dispatch({ type: 'USE_TEXT' });
  };
  const startVoice = async () => {
    if (pending.current) return;
    if (fallback) return startRegular('voice', fallback.video);
    if (useRegularCallThisSession || liveStatus.current?.enabled === false) return startRegular('voice', wantVideo);
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const probe = attempt.current?.signal;
    if (!liveStatus.current && probe && !probe.aborted) {
      await new Promise<void>((resolve) => {
        const wake = () => {
          clearTimeout(timer);
          probe.removeEventListener('abort', wake);
          signal.removeEventListener('abort', wake);
          resolve();
        };
        const timer = setTimeout(wake, 1000);
        probe.addEventListener('abort', wake);
        signal.addEventListener('abort', wake);
      });
    }
    if (signal.aborted) return;
    try {
      const status = liveStatus.current;
      if (status?.enabled && status.remainingSeconds >= 60) {
        const { LiveCall } = await import('./live/LiveCall');
        if (!signal.aborted) setLive(() => LiveCall);
        return;
      }
      if (status?.enabled) setFallback({ reason: 'quota', video: wantVideo });
    } catch {
      if (signal.aborted) return;
      setFallback({ reason: 'failed', video: wantVideo });
    } finally {
      if (pending.current === controller) pending.current = undefined;
    }
    startRegular('voice', wantVideo);
  };
  const switchToRegular = (next: LiveFallback) => {
    if (next.reason === 'declined') useRegularCallThisSession = true;
    setFallback(next);
    setLive(undefined);
    if (next.reason === 'mic') {
      dispatch({ type: 'START' });
      dispatch({ type: 'MIC_FAILED', error: 'permission-denied' });
    } else {
      startRegular('voice', next.video);
    }
  };
  const toggleSubtitles = () => setSubtitles((v) => !v);
  const toText = () => {
    voice.cancel();
    dispatch({ type: 'USE_TEXT' });
  };
  const toVoice = () => (consent ? dispatch({ type: 'USE_VOICE' }) : setAskConsent(true));
  const onSubmit = (text: string) => {
    voice.cancel();
    dispatch({ type: 'SEND_TYPED', text });
  };
  const fallbackNote = fallback?.reason === 'failed' || fallback?.reason === 'quota' ? (
    <p role="status" className="m-0 text-sm text-ink-soft" data-testid="live-fallback">
      {tc(fallback.reason === 'quota' ? 'liveQuota' : 'liveFailed')}
    </p>
  ) : null;

  const turnsNote = (
    <div className="flex flex-col items-center gap-0.5 text-sm text-ink-muted">
      <p className="m-0 font-bold" data-testid="turn-rule">
        {tc(regularVideo ? 'turnRuleVideo' : 'turnRule')}
      </p>
      {turnsLeft !== null && (
        <p className="m-0" data-testid="turns-left">
          {t('turnsLeft', { n: turnsLeft })}
        </p>
      )}
    </div>
  );

  if (Live) return <Live video={wantVideo} subtitles={subtitles} onSubtitles={toggleSubtitles} onFallback={switchToRegular} onAgain={onAgain} onSwitchToVideo={onSwitchToVideo} subscribeBackground={subscribeBackground} />;

  if (phase === 'idle') {
    return (
      <CallPage><section className="flex flex-col items-center gap-3 rounded-2xl border border-line-strong bg-surface p-5 text-center shadow-card">
        <CuTit mood="chao" size={112} />
        {fallbackNote}
        <p className="m-0 text-[15px] text-ink-soft">{regularVideo ? tc('videoIntro') : t('callIntro')}</p>
        {askConsent ? (
          <VoiceConsent
            text={t('voicePrivacyCall')}
            onCancel={() => setAskConsent(false)}
            onAgree={() => {
              setAskConsent(false);
              dispatch({ type: 'START', video: regularVideo });
            }}
          />
        ) : (
          <div className="flex w-full flex-col gap-2">
            <Button size="lg" style={full} onClick={() => void startVoice()}>
              <Icon name={regularVideo ? 'camera' : 'goi'} size={22} />
              {regularVideo ? tc('videoStart') : t('callStart')}
            </Button>
            <Button variant="secondary" style={full} onClick={() => {
              pending.current?.abort();
              pending.current = undefined;
              startRegular('text', false);
            }}>
              {t('typeInstead')}
            </Button>
          </div>
        )}
        {turnsNote}
        {fallback?.messages?.length ? (
          <>
            <Button variant="danger" onClick={() => dispatch({ type: 'HANG_UP' })}>{t('hangUp')}</Button>
            <CallCaptions messages={fallback.messages} />
          </>
        ) : null}
      </section></CallPage>
    );
  }

  if (phase === 'ended') {
    const summary = {
      turns: state.turns + (fallback?.turns ?? 0), words, messages: session.messages, onAgain,
      quota: state.reason === 'quota' ? state.error : undefined,
      note: state.reason === 'max-turns' ? t('callMaxTurns') : undefined
    };
    const getWords = state.reason === 'hangup' || state.reason === 'max-turns' ? fallback?.getWords : undefined;
    return getWords === undefined ? <CallPage><CallSummary {...summary} /></CallPage> : (
      <CallPage><Suspense fallback={<CallSummary {...summary} wordsNotice={null} />}>
        <LiveCallSummary {...summary} loadWords={getWords} />
      </Suspense></CallPage>
    );
  }

  const recording = voice.status === 'recording';
  const status =
    phase === 'listening'
      ? voice.status === 'transcribing'
        ? t('callHearing')
        : tc('statusListening')
      : phase === 'thinking'
        ? state.video
          ? tc('statusWatching')
          : tc('statusThinking')
        : phase === 'speaking'
          ? tc('statusSpeaking')
          : phase === 'typing'
            ? t('callTyping')
            : state.error ?? (voice.error ? t(`voice.${voice.error}`) : t('callPaused'));

  const byText = state.input === 'text';
  const busy = phase === 'thinking' || phase === 'speaking';
  return (
    <CallView
      mood={phase === 'speaking' ? 'noi' : phase === 'thinking' ? 'suy-nghi' : phase === 'listening' ? 'nghe' : 'chao'}
      status={status}
      time={turnsLeft !== null && (
        <p className="cl-time" data-testid="turns-left"><span className="sr-only">{t('turnsLeft', { n: turnsLeft })}</span><span aria-hidden="true">{tc('turnsShort', { n: turnsLeft })}</span></p>
      )}
      level={recording ? voice.level : 0}
      messages={[...(fallback?.messages ?? []), ...session.messages]}
      subtitles={subtitles}
      onSubtitles={toggleSubtitles}
      camera={{
        onVideo: state.video ? setVideoElement : undefined,
        onOff: onCameraOff,
        onOn: regularVideo ? () => dispatch({ type: 'CAMERA_ON' }) : onSwitchToVideo,
        switches: !regularVideo,
        note: state.cameraNote
      }}
      mic={{ on: !byText, onToggle: byText ? toVoice : toText, disabled: busy }}
      typing={byText}
      onTyping={(open) => { if (open) toText(); }}
      onSend={onSubmit}
      sendDisabled={busy}
      onHangup={() => dispatch({ type: 'HANG_UP' })}
      menu={(
        <>
          <button type="button" aria-pressed={slow} onClick={() => (slow ? setSlow(false) : replaySlow())} disabled={phase === 'thinking'}>
            {slow ? t('slowOn') : t('slowDown')}
          </button>
          <p data-testid="turn-rule">{tc(state.video ? 'turnRuleVideo' : 'turnRule')}</p>
        </>
      )}
    >
      {fallbackNote && <div className="cl-note">{fallbackNote}</div>}
      {state.micError && (
        <div role="alert" className="cl-extra rounded-xl bg-danger-soft p-3 text-danger-ink">
          <p className="m-0 text-sm">
            {t(`voice.${state.micError}` as 'voice.failed')} {t('micToText')}
          </p>
          {state.micError === 'permission-denied' && canOpenAppSettings() && (
            <Button variant="secondary" onClick={() => void openAppSettings()}>
              {t('openSettings')}
            </Button>
          )}
        </div>
      )}
      {phase === 'paused' && (
        <div className="cl-extra">
          {state.error && state.pendingText ? (
            <Button onClick={() => dispatch({ type: 'RETRY' })}>{t('retry')}</Button>
          ) : (
            <Button onClick={() => dispatch({ type: 'RESUME' })}>{t('callResume')}</Button>
          )}
        </div>
      )}
      {askConsent && (
        <VoiceConsent
          text={t('voicePrivacyCall')}
          onCancel={() => setAskConsent(false)}
          onAgree={() => {
            setAskConsent(false);
            dispatch({ type: 'USE_VOICE' });
          }}
        />
      )}
    </CallView>
  );
}
