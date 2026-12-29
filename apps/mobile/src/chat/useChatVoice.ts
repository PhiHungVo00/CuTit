import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { appAlert } from '../ui/appAlert';
import { GatewayRequestError } from '@vietlearning/api-client';
import { usePcmRecorder } from '../record/usePcmRecorder';
import { transcribe } from './chatGateway';
import { updateDeviceSettings, useDeviceSettings } from '../more/deviceSettings';
import { conversationMessages } from '../i18n/tools';
import { getUiLanguage } from '../i18n';
import { serviceMessages } from '../shell/serviceStatus';

export function useChatVoice(onTranscript: (text: string) => void) {
  const t = conversationMessages.useT();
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
      setNote(conversationMessages.t('voice.too-short'));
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
          conversationMessages.t(
            mock ? 'voiceMock' : text ? 'voiceCheck' : 'voice.no-speech',
          ),
        );
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        if (cause instanceof GatewayRequestError && cause.code === 'stt_disabled') {
          setNote(serviceMessages.t('aiPaused'));
          return;
        }
        const kind =
          cause instanceof GatewayRequestError ? cause.kind : undefined;
        setNote(
          conversationMessages.t(
            kind === 'quota'
              ? 'voice.quota'
              : kind === 'offline' || kind === 'timeout'
              ? 'voice.network'
              : 'voice.failed',
          ),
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
      setNote(t('voice.unsupported'));
      return;
    }
    if (voiceConsent) {
      void start();
      return;
    }
    appAlert(
      t('voicePrivacyTitle'),
      t('voicePrivacyShort'),
      [
        { text: t('notNow'), style: 'cancel' },
        {
          text: t('agreeRecord'),
          onPress: () => {
            void updateDeviceSettings({ voiceConsent: true }).then(start)
              .catch(() => setNote(getUiLanguage() === 'en' ? 'Could not save settings. Please try again.' : 'Chưa lưu được cài đặt. Hãy thử lại.'));
          },
        },
      ],
      {
        cancelable: true,
        lockIcon: true,
        details: { label: t('consentDetails'), text: t('voicePrivacy') },
        link: { label: t('privacyPolicy'), route: '/quyen-rieng-tu' },
      },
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
