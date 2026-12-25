import { useCallback, useEffect, useRef, useState } from 'react';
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
};

type Session = {
  id: string;
  native: NativeRecorder;
  completion?: Promise<void>;
};

let nextSessionId = 0;
const sessionPrefix = Date.now().toString();

export function usePcmRecorder(): {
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
    };
  }, []);

  const start = useCallback(async () => {
    if (!mounted.current || active.current) {
      return;
    }

    setState('idle');
    setResult(null);
    setError(null);

    const native = NativeModules.CuTitRecord as NativeRecorder | undefined;
    if (Platform.OS !== 'android' || !native) {
      setError('Thiết bị chưa hỗ trợ ghi âm.');
      setState('error');
      return;
    }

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
      permission = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
      );
    } catch {
      fail('Không thể xin quyền micro.');
      return;
    }
    if (active.current !== session) {
      return;
    }
    if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
      fail('Cần cấp quyền micro.');
      return;
    }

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
          }
        } catch (cause) {
          const code = (cause as { code?: string } | null)?.code;
          fail(
            code === 'E_RECORD_BUSY'
              ? 'Micro đang được sử dụng.'
              : code === 'E_RECORD_EMPTY'
              ? 'Bản ghi quá ngắn.'
              : 'Không thể ghi âm.',
          );
        } finally {
          ready();
        }
      })();
    });
  }, []);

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
