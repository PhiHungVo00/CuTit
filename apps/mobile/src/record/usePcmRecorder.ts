import { useCallback, useEffect, useRef, useState } from 'react';
import { acquireAudio } from '@vietlearning/shared/audio/focus';
import { getUiLanguage } from '../i18n';
import { stopSample } from '../audio/playSample';
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

const micDenied = {
  vi: 'App chưa được phép dùng micro. Bật quyền Micro cho Bé Cu Tít trong Cài đặt › Ứng dụng › Bé Cu Tít › Quyền.',
  en: 'The app isn’t allowed to use the microphone. Turn on Microphone for Bé Cu Tít in Settings › Apps › Bé Cu Tít › Permissions.',
};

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

/** Lý do dừng, để màn gọi biết khi nào phải chuyển sang gõ chữ. */
export type PcmErrorCode = 'permission-denied' | 'unsupported' | 'too-short' | 'failed';

type RecorderState = 'idle' | 'recording' | 'done' | 'error';

type NativeRecorder = {
  start(id: string, onStarted: () => void): Promise<PcmResult>;
  startWithSpeechEnd?(id: string, onStarted: () => void): Promise<PcmResult>;
  /** iOS sentence-only opt-in. Preflight requests permission without capture. */
  requestMicPermission?(): Promise<boolean>;
  startWithSpeechEndAuthorized?(id:string,onStarted:()=>void):Promise<PcmResult>;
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

export function usePcmRecorder({ discardAfterUse = false, speechEndpoint = false, beforeNativeStart,requireIOSPermissionProof=false }: {
  discardAfterUse?: boolean;
  speechEndpoint?: boolean;
  /** Opt-in external-voice consent check after OS permission; local practice is unchanged. */
  beforeNativeStart?: () => Promise<boolean>;
  requireIOSPermissionProof?:boolean;
} = {}): {
  state: RecorderState;
  result: PcmResult | null;
  error: string | null;
  errorCode: PcmErrorCode | null;
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Abandon this capture, including a late native result. Never submit it. */
  cancel(): Promise<void>;
  endpointSupported: boolean;
} {
  const [state, setState] = useState<RecorderState>('idle');
  const [result, setResult] = useState<PcmResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<PcmErrorCode | null>(null);
  const active = useRef<Session | null>(null);
  const closing = useRef<Promise<void> | null>(null);
  const startRevision = useRef(0);
  const completed = useRef<{ native: NativeRecorder; recording: PcmResult } | null>(null);
  const mounted = useRef(true);
  const permissionGuard = useRef(beforeNativeStart);
  permissionGuard.current = beforeNativeStart;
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
    setErrorCode(null);

    const en = getUiLanguage() === 'en';
    const native = NativeModules.CuTitRecord as NativeRecorder | undefined;
    if (!native) {
      setError(en ? 'This device can’t record audio in the app.' : 'Thiết bị này không hỗ trợ thu âm trong app.');
      setErrorCode('unsupported');
      setState('error');
      return;
    }

    stopSample();
    const session: Session = {
      id: sessionPrefix + '-' + ++nextSessionId,
      native,
    };
    active.current = session;
    const fail = (message: string, reason: PcmErrorCode) => {
      if (active.current === session) {
        active.current = null;
        setError(message);
        setErrorCode(reason);
        setState('error');
      }
    };

    const strictIOS=Platform.OS==='ios'&&requireIOSPermissionProof;
    if(strictIOS&&(!native.requestMicPermission||!native.startWithSpeechEndAuthorized||!permissionGuard.current)){
      fail(en?'This device can’t record audio in the app.':'Thiết bị này không hỗ trợ thu âm trong app.','unsupported');
      return;
    }
    let permission: string;
    try {
      permission = Platform.OS === 'android'
        ? await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)
        : strictIOS ? (await native.requestMicPermission!()?PermissionsAndroid.RESULTS.GRANTED:PermissionsAndroid.RESULTS.DENIED) : PermissionsAndroid.RESULTS.GRANTED;
    } catch {
      fail(en ? micDenied.en : micDenied.vi, 'permission-denied');
      return;
    }
    if (active.current !== session) {
      return;
    }
    if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
      fail(en ? micDenied.en : micDenied.vi, 'permission-denied');
      return;
    }

    // While the OS permission dialog was open, a remote revoke or owner
    // change may have happened. Do not open the native microphone on stale proof.
    if (permissionGuard.current) {
      let allowed = false;
      try { allowed = await permissionGuard.current(); } catch { /* fail closed */ }
      if (active.current !== session) return;
      if (!allowed) {
        fail(en ? 'Couldn’t record. Please try again.' : 'Không thu âm được. Vui lòng thử lại.', 'failed');
        return;
      }
    }
    session.releaseAudio = acquireAudio('record');
    await new Promise<void>(ready => {
      session.completion = (async () => {
        try {
          const started = () => {
            if (active.current === session) setState('recording');
            ready();
          };
          const recording = strictIOS ? await native.startWithSpeechEndAuthorized!(session.id,started) : speechEndpoint && native.startWithSpeechEnd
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
              ? (en ? 'The recording was too short. Hold on a little longer while you speak.' : 'Bản ghi quá ngắn. Giữ nút lâu hơn một chút khi nói.')
              : code === 'E_RECORD_PERMISSION'
              ? (en ? micDenied.en : micDenied.vi)
              : (en ? 'Couldn’t record. Please try again.' : 'Không thu âm được. Vui lòng thử lại.'),
            code === 'E_RECORD_EMPTY' ? 'too-short'
              : code === 'E_RECORD_PERMISSION' ? 'permission-denied' : 'failed',
          );
        } finally {
          session.releaseAudio?.();
          ready();
        }
      })();
    });
  }, [discardCompleted, speechEndpoint,requireIOSPermissionProof]);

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
      setErrorCode(null);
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
  return { state, result, error, errorCode, start, stop, cancel, endpointSupported };
}
