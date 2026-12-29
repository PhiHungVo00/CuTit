import { useEffect, useRef, useState } from 'react';
import { GatewayRequestError } from '@vietlearning/api-client';
import { transcribe } from '../chat/chatGateway';
import { beginVoiceAccess, confirmVoice, onVoiceInvalidated, voiceCurrent, type VoiceAccess } from '../chat/voiceConsent';
import { usePcmRecorder } from '../record/usePcmRecorder';

/** Cùng bộ mã với `VoiceError` của web, thêm `paused` khi quản trị tạm dừng nhận giọng nói. */
export type CallVoiceError =
  | 'permission-denied' | 'unsupported' | 'too-short' | 'no-speech' | 'network' | 'quota' | 'failed' | 'paused';

/** Máy chưa có bản ghi tự dừng thì cắt ở mức này, bằng giới hạn của bộ tự dừng. */
const FALLBACK_LIMIT_MS = 8_000;

/** Micro của cuộc gọi: mở, tự dừng khi ngừng nói, chép lời rồi trả chữ. Không bao giờ tự mở lại. */
export function useCallVoice({ onText, onError, onSpoken }: {
  onText(text: string, access: VoiceAccess): void;
  onError(error: CallVoiceError): void;
  /** Người học vừa nói xong, chưa chép lời: lúc chụp ảnh kèm câu nói. */
  onSpoken?(): void;
}) {
  const [transcribing, setTranscribing] = useState(false);
  const request = useRef<AbortController | null>(null);
  const bound = useRef<VoiceAccess | undefined>(undefined);
  const capture = useRef<VoiceAccess | undefined>(undefined);
  const pending = useRef<AbortController | null>(null);
  const recorder = usePcmRecorder({ discardAfterUse: true, speechEndpoint: true, beforeNativeStart: async () => {
    const access = capture.current;
    const signal = pending.current?.signal;
    return voiceCurrent(access, signal) && await confirmVoice(access, signal) && voiceCurrent(access, signal);
  } });
  const { state, result, errorCode, start, stop, cancel, endpointSupported } = recorder;
  const handlers = useRef({ onText, onError, onSpoken });
  handlers.current = { onText, onError, onSpoken };
  useEffect(() => {
    const off = onVoiceInvalidated(() => {
      if (!capture.current && !request.current) return;
      capture.current = undefined;
      pending.current?.abort();
      request.current?.abort();
      setTranscribing(false);
      void cancel();
      handlers.current.onError('failed');
    });
    return () => { off(); pending.current?.abort(); request.current?.abort(); };
  }, [cancel]);


  useEffect(() => {
    if (state !== 'recording' || endpointSupported) return;
    const timer = setTimeout(() => void stop(), FALLBACK_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [state, stop, endpointSupported]);

  useEffect(() => {
    if (state === 'error' && errorCode) { capture.current = undefined; handlers.current.onError(errorCode); }
  }, [state, errorCode]);

  useEffect(() => {
    if (!result) return;
    const access = capture.current;
    if (!voiceCurrent(access)) { void cancel(); return; }
    if (result.endpointReason === 'no-speech' || result.durationMs < 500) {
      capture.current = undefined;
      void cancel();
      handlers.current.onError(result.endpointReason === 'no-speech' ? 'no-speech' : 'too-short');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setTranscribing(true);
    handlers.current.onSpoken?.();
    transcribe(result.path, controller.signal, access).then(
      ({ text, mock }) => {
        if (!voiceCurrent(access, controller.signal)) return;
        setTranscribing(false);
        // Chữ mẫu của Gateway thử nghiệm không phải lời người học nói.
        if (mock) handlers.current.onError('failed');
        else if (text.trim()) handlers.current.onText(text.trim(), access);
        else handlers.current.onError('no-speech');
      },
      (cause: unknown) => {
        if (controller.signal.aborted) return;
        setTranscribing(false);
        const known = cause instanceof GatewayRequestError ? cause : undefined;
        handlers.current.onError(
          known?.code === 'stt_disabled' ? 'paused'
            : known?.code === 'quota_exceeded' ? 'quota'
              : known?.kind === 'offline' || known?.kind === 'timeout' ? 'network'
                : 'failed',
        );
      },
    ).finally(() => {
      if (request.current === controller) {
        request.current = null;
        capture.current = undefined;
        setTranscribing(false);
        void cancel();
      }
    });
    return () => controller.abort();
  }, [result]);

  return {
    recording: state === 'recording',
    transcribing,
    bind: (access: VoiceAccess) => { bound.current = access; },
    start: async () => {
      if (pending.current || capture.current || request.current) return;
      const task = new AbortController();
      pending.current = task;
      try {
        const access = bound.current ?? await beginVoiceAccess(task.signal);
        if (!access) { if (!task.signal.aborted) handlers.current.onError('failed'); return; }
        // A call remains bound to its first owner. Invalidated proof is never
        // implicitly replaced by the next signed-in person on an automatic turn.
        bound.current = access;
        capture.current = access;
        if (!(await confirmVoice(access, task.signal)) || !voiceCurrent(access, task.signal)) {
          if (!task.signal.aborted) handlers.current.onError('failed');
          capture.current = undefined;
          return;
        }
        await start();
      } catch { if (!task.signal.aborted) handlers.current.onError('failed'); capture.current = undefined; }
      finally { if (pending.current === task) pending.current = null; }
    },
    cancel: () => {
      pending.current?.abort();
      pending.current = null;
      capture.current = undefined;
      request.current?.abort();
      request.current = null;
      setTranscribing(false);
      void cancel();
    },
  };
}
