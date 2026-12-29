import { useEffect, useRef, useState } from 'react';
import { GatewayRequestError } from '@vietlearning/api-client';
import { transcribe } from '../chat/chatGateway';
import { usePcmRecorder } from '../record/usePcmRecorder';

/** Cùng bộ mã với `VoiceError` của web, thêm `paused` khi quản trị tạm dừng nhận giọng nói. */
export type CallVoiceError =
  | 'permission-denied' | 'unsupported' | 'too-short' | 'no-speech' | 'network' | 'quota' | 'failed' | 'paused';

/** Máy chưa có bản ghi tự dừng thì cắt ở mức này, bằng giới hạn của bộ tự dừng. */
const FALLBACK_LIMIT_MS = 8_000;

/** Micro của cuộc gọi: mở, tự dừng khi ngừng nói, chép lời rồi trả chữ. Không bao giờ tự mở lại. */
export function useCallVoice({ onText, onError, onSpoken }: {
  onText(text: string): void;
  onError(error: CallVoiceError): void;
  /** Người học vừa nói xong, chưa chép lời: lúc chụp ảnh kèm câu nói. */
  onSpoken?(): void;
}) {
  const recorder = usePcmRecorder({ discardAfterUse: true, speechEndpoint: true });
  const { state, result, errorCode, start, stop, cancel, endpointSupported } = recorder;
  const [transcribing, setTranscribing] = useState(false);
  const request = useRef<AbortController | null>(null);
  const handlers = useRef({ onText, onError, onSpoken });
  handlers.current = { onText, onError, onSpoken };

  useEffect(() => {
    if (state !== 'recording' || endpointSupported) return;
    const timer = setTimeout(() => void stop(), FALLBACK_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [state, stop, endpointSupported]);

  useEffect(() => {
    if (state === 'error' && errorCode) handlers.current.onError(errorCode);
  }, [state, errorCode]);

  useEffect(() => {
    if (!result) return;
    if (result.endpointReason === 'no-speech' || result.durationMs < 500) {
      handlers.current.onError(result.endpointReason === 'no-speech' ? 'no-speech' : 'too-short');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setTranscribing(true);
    handlers.current.onSpoken?.();
    transcribe(result.path, controller.signal).then(
      ({ text, mock }) => {
        if (controller.signal.aborted) return;
        setTranscribing(false);
        // Chữ mẫu của Gateway thử nghiệm không phải lời người học nói.
        if (mock) handlers.current.onError('failed');
        else if (text.trim()) handlers.current.onText(text.trim());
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
    );
    return () => controller.abort();
  }, [result]);

  return {
    recording: state === 'recording',
    transcribing,
    start,
    cancel: () => {
      request.current?.abort();
      request.current = null;
      setTranscribing(false);
      void cancel();
    },
  };
}
