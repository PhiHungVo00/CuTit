import { useEffect, useRef, useState } from 'react';
import { appAlert } from '../ui/appAlert';
import { GatewayRequestError } from '@vietlearning/api-client';
import { usePcmRecorder } from '../record/usePcmRecorder';
import { transcribe } from './chatGateway';
import { getDeviceSettings, updateDeviceSettings } from '../more/deviceSettings';
import { conversationMessages } from '../i18n/tools';
import { getUiLanguage } from '../i18n';
import { serviceMessages } from '../shell/serviceStatus';

export const MAX_VOICE_MS = 15_000;
export const COUNTDOWN_FROM_MS = 10_000;

export function useChatVoice(onTranscript: (text: string) => void) {
  const t = conversationMessages.useT();
  const recorder = usePcmRecorder({ discardAfterUse: true });
  const { start, stop, result, state, error, errorCode } = recorder;
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [hitLimit, setHitLimit] = useState(false);
  const startedAt = useRef(0);
  const request = useRef<AbortController | null>(null);
  const receive = useRef(onTranscript);
  receive.current = onTranscript;

  useEffect(() => {
    if (state !== 'recording') return;
    startedAt.current = Date.now();
    setHitLimit(false);
    const countdown = setInterval(() => {
      const elapsed = Date.now() - startedAt.current;
      setSecondsLeft(
        elapsed >= COUNTDOWN_FROM_MS
          ? Math.max(0, Math.ceil((MAX_VOICE_MS - elapsed) / 1000))
          : null,
      );
    }, 250);
    const timer = setTimeout(() => void stop(), MAX_VOICE_MS);
    return () => {
      clearTimeout(timer);
      clearInterval(countdown);
      setSecondsLeft(null);
      if (Date.now() - startedAt.current >= MAX_VOICE_MS - 500) setHitLimit(true);
    };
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
    if (getDeviceSettings().voiceConsent) {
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
    errorCode,
    secondsLeft,
    hitLimit,
    clearNote: () => {
      setNote('');
      setHitLimit(false);
    },
    start: () => {
      if (uploading || state === 'recording') return;
      setNote('');
      setHitLimit(false);
      if (getDeviceSettings().voiceConsent) {
        void start();
        return;
      }
      toggle();
    },
    stop: () => {
      if (state === 'recording') void stop();
    },
    toggle,
  };
}
