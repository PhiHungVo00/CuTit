import { useEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { GatewayRequestError } from '@vietlearning/api-client';
import { usePcmRecorder } from '../record/usePcmRecorder';
import { transcribe } from './chatGateway';
import { updateDeviceSettings, useDeviceSettings } from '../more/deviceSettings';

export function useChatVoice(onTranscript: (text: string) => void) {
  const recorder = usePcmRecorder({ discardAfterUse: true });
  const { start, stop, result, state, error } = recorder;
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const { voiceConsent } = useDeviceSettings();
  const request = useRef<AbortController | null>(null);
  const receive = useRef(onTranscript);
  receive.current = onTranscript;

  useEffect(() => {
    if (state !== 'recording') return;
    const timer = setTimeout(() => void stop(), 15_000);
    return () => clearTimeout(timer);
  }, [state, stop]);

  useEffect(() => {
    if (!result) return;
    if (result.durationMs < 500) {
      setNote('Bấm nút micro, nói hết câu rồi bấm lại để dừng.');
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setUploading(true);
    setNote('');
    void transcribe(result.path, controller.signal)
      .then(({ text, mock }) => {
        if (controller.signal.aborted) return;
        if (text && !mock) receive.current(text);
        setNote(
          mock
            ? 'Chữ mẫu: dịch vụ nhận dạng giọng nói chưa được nối.'
            : text
            ? 'Kiểm tra chữ nghe được rồi bấm Gửi.'
            : 'Chưa nghe rõ lời nói. Hãy nói to, gần micro hơn.',
        );
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        const kind =
          cause instanceof GatewayRequestError ? cause.kind : undefined;
        setNote(
          kind === 'quota'
            ? 'Hôm nay bạn đã dùng hết thời lượng nhận giọng nói. Hãy gõ chữ nhé — mai lại nói được.'
            : kind === 'offline' || kind === 'timeout'
            ? 'Không gửi được âm thanh. Kiểm tra kết nối mạng.'
            : 'Không nhận dạng được giọng nói. Thử lại hoặc gõ chữ.',
        );
      })
      .finally(() => {
        if (request.current === controller) request.current = null;
        if (!controller.signal.aborted) setUploading(false);
      });

    return () => controller.abort();
  }, [result]);

  function toggle() {
    if (uploading) return;
    if (state === 'recording') {
      void stop();
      return;
    }
    setNote('');
    if (Platform.OS !== 'android') {
      setNote('Thiết bị này không thu âm được trong ứng dụng. Hãy gõ chữ.');
      return;
    }
    if (voiceConsent) {
      void start();
      return;
    }
    Alert.alert(
      'Giọng nói của bạn đi đâu?',
      'Bản ghi âm được gửi tới Google Gemini (hoặc Groq khi Google bận). Bé Cu Tít không lưu bản ghi. Ứng dụng dùng gói miễn phí nên Google có thể dùng bản ghi để cải thiện sản phẩm và người của Google có thể nghe lại.',
      [
        { text: 'Để sau', style: 'cancel' },
        {
          text: 'Đồng ý, ghi âm',
          onPress: () => {
            void updateDeviceSettings({ voiceConsent: true }).then(start)
              .catch(() => setNote('Chưa lưu được cài đặt. Hãy thử lại.'));
          },
        },
      ],
    );
  }

  return {
    recording: state === 'recording',
    uploading,
    note: error ?? note,
    clearNote: () => setNote(''),
    toggle,
  };
}
