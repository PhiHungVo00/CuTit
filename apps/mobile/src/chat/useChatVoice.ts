import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { appAlert } from '../ui/appAlert';
import { GatewayRequestError } from '@vietlearning/api-client';
import { usePcmRecorder } from '../record/usePcmRecorder';
import { transcribe } from './chatGateway';
import { beginVoiceAccess, confirmVoice, flushVoiceGrant, onVoiceInvalidated, voiceCurrent, voiceIdentityCurrent, type VoiceAccess } from './voiceConsent';
import { getDeviceSettings, updateDeviceSettings } from '../more/deviceSettings';
import { conversationMessages } from '../i18n/tools';
import { getUiLanguage } from '../i18n';
import { serviceMessages } from '../shell/serviceStatus';

export function useChatVoice(onTranscript: (text: string) => void) {
  const t = conversationMessages.useT();
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const capture = useRef<VoiceAccess | undefined>(undefined);
  const pending = useRef<AbortController | null>(null);
  const recorder = usePcmRecorder({ discardAfterUse: true, beforeNativeStart: async () => {
    const access = capture.current;
    const signal = pending.current?.signal;
    return voiceCurrent(access, signal) && await confirmVoice(access, signal) && voiceCurrent(access, signal);
  } });
  const { start, stop, cancel, result, state, error } = recorder;
  useEffect(() => {
    const off = onVoiceInvalidated(() => {
      if (!capture.current) return;
      capture.current = undefined;
      pending.current?.abort();
      pending.current = null;
      request.current?.abort();
      setUploading(false);
      setNote(conversationMessages.t('voice.failed'));
      void cancel();
    });
    return () => { off(); pending.current?.abort(); request.current?.abort(); };
  }, [cancel]);
  const receive = useRef(onTranscript);
  receive.current = onTranscript;

  useEffect(() => {
    if (state !== 'recording') return;
    const timer = setTimeout(() => void stop(), 15_000);
    return () => clearTimeout(timer);
  }, [state, stop]);

  useEffect(() => {
    if (!result) return;
    const access = capture.current;
    if (!voiceCurrent(access)) { void cancel(); return; }
    if (result.durationMs < 500) {
      setNote(conversationMessages.t('voice.too-short'));
      capture.current = undefined;
      void cancel();
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setUploading(true);
    setNote('');
    void transcribe(result.path, controller.signal, access)
      .then(({ text, mock }) => {
        if (!voiceCurrent(access, controller.signal)) return;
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
        if (request.current === controller) {
          request.current = null;
          capture.current = undefined;
          setUploading(false);
          void cancel();
        }
      });

    return () => controller.abort();
  }, [result]);

  function toggleWithAccess(bound?: VoiceAccess) {
    if (uploading || pending.current) return;
    if (state === 'recording') { void stop(); return; }
    setNote('');
    if (Platform.OS !== 'android') { setNote(t('voice.unsupported')); return; }
    const task = new AbortController();
    pending.current = task;
    const finish = () => { if (pending.current === task) pending.current = null; };
    const dismiss = () => { task.abort(); capture.current = undefined; finish(); };
    const failed = () => { if (!task.signal.aborted) setNote(t('voice.failed')); };
    void (async () => {
      const access = bound ?? await beginVoiceAccess(task.signal);
      if (!access) { failed(); finish(); return; }
      capture.current = access;
      const record = async () => {
        try {
          if (!(await confirmVoice(access, task.signal)) || !voiceCurrent(access, task.signal)) { failed(); return; }
          await start();
        } catch { failed(); }
        finally { finish(); }
      };
      if (getDeviceSettings().voiceConsent) { await record(); return; }
      if (bound) { failed(); finish(); return; }
      // Standalone callers use the original consent prompt, bound before it.
      appAlert(t('voicePrivacyTitle'), t('voicePrivacyShort'), [
        { text: t('notNow'), style: 'cancel', onPress: dismiss },
        { text: t('agreeRecord'), onPress: () => {
          void (async () => {
            if (pending.current !== task || !voiceIdentityCurrent(access, task.signal)) return;
            await updateDeviceSettings({ voiceConsent: true }, () => voiceIdentityCurrent(access, task.signal));
            if (await flushVoiceGrant(access, task.signal)) await record(); else failed();
          })().catch(() => setNote(getUiLanguage() === 'en' ? 'Could not save settings. Please try again.' : 'Chưa lưu được cài đặt. Hãy thử lại.')).finally(finish);
        } },
      ], { cancelable: true, onDismiss: dismiss, lockIcon: true, details: { label: t('consentDetails'), text: t('voicePrivacy') }, link: { label: t('privacyPolicy'), route: '/quyen-rieng-tu' } });
      // The exact pending task stays alive until explicit choice/dismissal.
    })().catch(() => { failed(); finish(); });
  }

  return {
    recording: state === 'recording',
    uploading,
    note: error ?? note,
    clearNote: () => setNote(''),
    showFailure: () => setNote(t('voice.failed')),
    toggle: () => toggleWithAccess(),
    toggleBound: (access: VoiceAccess) => toggleWithAccess(access),
  };
}
