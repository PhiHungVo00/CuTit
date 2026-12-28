import { useCallback, useEffect, useRef, useState } from 'react';
import { acquireAudio } from '@vietlearning/shared/audio/focus';
import { getUiLanguage } from '../i18n';
import { stopSample } from '../audio/playSample';
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

export type PcmResult = {
  path: string;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  durationMs: number;
  bytes: number;
  rms: number;
  peak: number;
  /** Only opt-in native acoustic endpoint, never a pronunciation score. */
  endpointReason?: 'manual' | 'speech-end' | 'no-speech' | 'limit';
};

type RecorderState = 'idle' | 'recording' | 'done' | 'error';

type NativeRecorder = {
  start(id: string, onStarted: () => void): Promise<PcmResult>;
  startWithSpeechEnd?(id: string, onStarted: () => void): Promise<PcmResult>;
  stop(id: string): void;
  discard(path: string): void;
};

type Session = {
  id: string;
  native: NativeRecorder;
  completion?: Promise<void>;
  releaseAudio?: () => void;
  stopSent?: boolean;
  discardOnResolve?: boolean;
};

let nextSessionId = 0;
const sessionPrefix = Date.now().toString();
const requestStop = (capture: Session) => {
  if (!capture.stopSent) {
    capture.stopSent = true;
    capture.native.stop(capture.id);
  }
};

export function usePcmRecorder({ discardAfterUse = false, speechEndpoint = false } = {}): {
  state: RecorderState;
  result: PcmResult | null;
  error: string | null;
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Abandon this capture, including a late native result. Never submit it. */
  cancel(): Promise<void>;
  endpointSupported: boolean;
} {
  const [state, setState] = useState<RecorderState>('idle');
  const [result, setResult] = useState<PcmResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<Session | null>(null);
  const closing = useRef<Promise<void> | null>(null);
  const startRevision = useRef(0);
  const completed = useRef<{ native: NativeRecorder; recording: PcmResult } | null>(null);
  const mounted = useRef(true);
  const discardRef = useRef(discardAfterUse);
  discardRef.current = discardAfterUse;
  const discardCompleted = useCallback((force = false) => {
    const previous = completed.current;
    completed.current = null;
    if (previous && (force || discardRef.current)) previous.native.discard(previous.recording.path);
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      startRevision.current++;
      const capture = active.current;
      active.current = null;
      if (capture?.completion) {
        capture.discardOnResolve = discardRef.current;
        requestStop(capture);
      }
      capture?.releaseAudio?.();
      discardCompleted();
    };
  }, [discardCompleted]);

  const start = useCallback(async () => {
    const revision = startRevision.current;
    if (closing.current) await closing.current;
    if (!mounted.current || active.current || revision !== startRevision.current) {
      return;
    }

    discardCompleted();
    setState('idle');
    setResult(null);
    setError(null);

    const en = getUiLanguage() === 'en';
    const native = NativeModules.CuTitRecord as NativeRecorder | undefined;
    if (!native) {
      setError(en ? 'This device does not support recording.' : 'Thiết bị chưa hỗ trợ ghi âm.');
      setState('error');
      return;
    }

    stopSample();
    const session: Session = {
      id: sessionPrefix + '-' + ++nextSessionId,
      native,
    };
    active.current = session;
    const fail = (message: string) => {
      if (active.current === session) {
        active.current = null;
        setError(message);
        setState('error');
      }
    };

    let permission: string;
    try {
      permission = Platform.OS === 'android'
        ? await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)
        : PermissionsAndroid.RESULTS.GRANTED;
    } catch {
      fail(en ? 'Could not request microphone permission.' : 'Không thể xin quyền micro.');
      return;
    }
    if (active.current !== session) {
      return;
    }
    if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
      fail(en ? 'Microphone permission is required.' : 'Cần cấp quyền micro.');
      return;
    }

    session.releaseAudio = acquireAudio('record');
    await new Promise<void>(ready => {
      session.completion = (async () => {
        try {
          const started = () => {
            if (active.current === session) setState('recording');
            ready();
          };
          const recording = speechEndpoint && native.startWithSpeechEnd
            ? await native.startWithSpeechEnd(session.id, started)
            : await native.start(session.id, started);
          if (active.current === session) {
            active.current = null;
            completed.current = {native, recording};
            setResult(recording);
            setState('done');
          } else if (session.discardOnResolve || discardRef.current) {
            native.discard(recording.path);
          }
        } catch (cause) {
          const code = (cause as { code?: string } | null)?.code;
          fail(
            code === 'E_RECORD_BUSY'
              ? (en ? 'The microphone is in use.' : 'Micro đang được sử dụng.')
              : code === 'E_RECORD_EMPTY'
              ? (en ? 'The recording is too short.' : 'Bản ghi quá ngắn.')
              : code === 'E_RECORD_PERMISSION'
              ? (en ? 'Microphone permission is required.' : 'Cần cấp quyền micro.')
              : (en ? 'Could not record audio.' : 'Không thể ghi âm.'),
          );
        } finally {
          session.releaseAudio?.();
          ready();
        }
      })();
    });
  }, [discardCompleted, speechEndpoint]);

  const stop = useCallback(async () => {
    const session = active.current;
    if (!session) {
      return;
    }
    if (!session.completion) {
      active.current = null;
      return;
    }
    requestStop(session);
    await session.completion;
  }, []);

  const cancel = useCallback(async () => {
    startRevision.current++;
    const capture = active.current;
    active.current = null;
    discardCompleted(true);
    if (mounted.current) {
      setState('idle');
      setResult(null);
      setError(null);
    }
    if (!capture?.completion) return;
    capture.discardOnResolve = true;
    const completion = capture.completion;
    closing.current = completion;
    requestStop(capture);
    try { await completion; } finally {
      if (closing.current === completion) closing.current = null;
    }
  }, [discardCompleted]);

  const endpointSupported = speechEndpoint &&
    typeof (NativeModules.CuTitRecord as NativeRecorder | undefined)?.startWithSpeechEnd === 'function';
  return { state, result, error, start, stop, cancel, endpointSupported };
}
