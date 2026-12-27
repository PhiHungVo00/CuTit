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
};

type RecorderState = 'idle' | 'recording' | 'done' | 'error';

type NativeRecorder = {
  start(id: string, onStarted: () => void): Promise<PcmResult>;
  stop(id: string): void;
  discard(path: string): void;
};

type Session = {
  id: string;
  native: NativeRecorder;
  completion?: Promise<void>;
  releaseAudio?: () => void;
};

let nextSessionId = 0;
const sessionPrefix = Date.now().toString();

export function usePcmRecorder({ discardAfterUse = false } = {}): {
  state: RecorderState;
  result: PcmResult | null;
  error: string | null;
  start(): Promise<void>;
  stop(): Promise<void>;
} {
  const [state, setState] = useState<RecorderState>('idle');
  const [result, setResult] = useState<PcmResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<Session | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const session = active.current;
      active.current = null;
      if (session?.completion) {
        session.native.stop(session.id);
      }
      session?.releaseAudio?.();
    };
  }, []);

  useEffect(() => {
    if (!discardAfterUse || !result) return;
    return () => (NativeModules.CuTitRecord as NativeRecorder | undefined)?.discard(result.path);
  }, [discardAfterUse, result]);

  const start = useCallback(async () => {
    if (!mounted.current || active.current) {
      return;
    }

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
          const recording = await native.start(session.id, () => {
            if (active.current === session) {
              setState('recording');
            }
            ready();
          });
          if (active.current === session) {
            active.current = null;
            setResult(recording);
            setState('done');
          } else if (discardAfterUse) {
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
  }, [discardAfterUse]);

  const stop = useCallback(async () => {
    const session = active.current;
    if (!session) {
      return;
    }
    if (!session.completion) {
      active.current = null;
      return;
    }
    session.native.stop(session.id);
    await session.completion;
  }, []);

  return { state, result, error, start, stop };
}
