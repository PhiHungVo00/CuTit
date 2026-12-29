import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AppState, NativeEventEmitter, NativeModules } from 'react-native';
import { request } from '@vietlearning/api-client';
import { QuotaStatusSchema, type NewWord } from '@vietlearning/contracts/api/chat';
import { acquireAudio } from '@vietlearning/shared/audio/focus';
import { playSample, stopSample } from '../audio/playSample';
import { session } from '../auth/session';
import { useConversation, type ChatImage } from '../chat/useConversation';
import { beginCameraAccess, cameraCurrent, confirmCamera, onCameraInvalidated, type CameraAccess } from '../chat/cameraConsent';
import { onVoiceInvalidated, voiceCurrent, type VoiceAccess } from '../chat/voiceConsent';
import { callReducer, initialCall, type CameraOffReason, type CallAction } from './callMachine';
import { liveMedia, requestCallPermission } from './liveMedia';
import { useCallVoice, type CallVoiceError } from './useCallVoice';

/** Chờ Cu Tít trả lời lâu hơn mức này thì "ừm" một lần để cuộc gọi không im lặng, như web. */
const FILLER_DELAY_MS = 1200;

/** Máy có thể không bao giờ báo "đọc xong": quá mức này thì nghe tiếp, không để cuộc gọi treo. */
export function speakTimeoutMs(text: string, slow: boolean): number {
  return Math.round(Math.max(3000, 90 * text.length) * (slow ? 1.4 : 1));
}

// Micro không dùng được, hoặc hết thời lượng nhận giọng nói: gõ chữ để gọi tiếp (lượt trò chuyện vẫn còn).
const VOICE_TO_TEXT = new Set<CallVoiceError>(['permission-denied', 'unsupported', 'quota', 'paused']);

/** Một cuộc gọi theo lượt: micro tự dừng, chép lời, gửi lượt, đọc trả lời, nghe tiếp. Khớp `useCall.ts` của web. */
export function useTurnCall() {
  const [state, dispatch] = useReducer(callReducer, initialCall);
  const [words, setWords] = useState<NewWord[]>([]);
  const [turnsLeft, setTurnsLeft] = useState<number | null>(null);
  const [voiceError, setVoiceError] = useState<CallVoiceError | null>(null);
  const [slow, setSlowState] = useState(false);
  const slowRef = useRef(false);
  const lastReply = useRef('');
  const front = useRef(true);
  const latestFrame = useRef<string | undefined>(undefined);
  const cameraAccess = useRef<CameraAccess | undefined>(undefined);
  const spokenFrame = useRef<string | undefined>(undefined);
  const pendingSpeech = useRef<{ access: VoiceAccess; invalid: boolean } | undefined>(undefined);
  const speechCurrent = () => !pendingSpeech.current || !pendingSpeech.current.invalid && voiceCurrent(pendingSpeech.current.access);
  const phase = useRef(state.phase);
  phase.current = state.phase;

  const chat = useConversation({
    mode: 'call',
    onTurnDone: done => {
      if (!speechCurrent()) { dispatch({ type: 'DISCARD_SPEECH' }); return; }
      pendingSpeech.current = undefined;
      lastReply.current = done.reply;
      setWords(list => [...list, ...done.newWords]);
      const left = done.remaining?.turns ?? done.turnsLeft;
      if (typeof left === 'number') setTurnsLeft(left);
      dispatch({ type: 'THOUGHT' });
    },
    onTurnFailed: failure => dispatch(!speechCurrent() ? { type: 'DISCARD_SPEECH' } : { type: 'TURN_FAILED', quota: failure.quota, message: failure.text }),
  });
  const chatRef = useRef(chat);
  chatRef.current = chat;

  const voice = useCallVoice({
    onText: (text, access) => {
      if (!voiceCurrent(access)) return;
      pendingSpeech.current = { access, invalid: false };
      dispatch({ type: 'HEARD', text });
    },
    onError: error => {
      setVoiceError(error);
      dispatch(VOICE_TO_TEXT.has(error) ? { type: 'MIC_FAILED', error } : { type: 'NO_SPEECH' });
    },
    onSpoken: () => { spokenFrame.current = latestFrame.current; },
  });
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  useEffect(() => onVoiceInvalidated(() => {
    const speech = pendingSpeech.current;
    if (!speech) return;
    speech.invalid = true;
    spokenFrame.current = undefined;
    chatRef.current.cancel();
    dispatch({ type: 'DISCARD_SPEECH' });
  }), []);

  // Cả cuộc gọi báo điều phối âm thanh là "đang bận": nhạc nền tắt từ lúc bắt đầu tới khi gác máy.
  const inCall = state.phase !== 'idle' && state.phase !== 'ended';
  useEffect(() => (inCall ? acquireAudio('call') : undefined), [inCall]);

  // "Còn N lượt" ngay khi mở màn. Chưa có phiên hoặc lỗi mạng thì bỏ qua, lượt đầu sẽ cập nhật.
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        if (!(await session.info())) return;
        const quota = await request('/v1/quota', { schema: QuotaStatusSchema });
        if (mounted) setTurnsLeft(now => now ?? Math.max(0, quota.turns.limit - quota.turns.used));
      } catch {
        // Gateway cũ hoặc đang ngoại tuyến.
      }
    })();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (state.phase !== 'listening') return;
    setVoiceError(null);
    void voiceRef.current.start();
  }, [state.phase, state.turns]);

  useEffect(() => {
    if (state.phase !== 'thinking' || !state.pendingText) return;
    if (!speechCurrent()) { dispatch({ type: 'DISCARD_SPEECH' }); return; }
    const now = chatRef.current;
    // Gửi lại sau lỗi: dùng đúng tin cũ, không thêm dòng mới vào hội thoại.
    const failed = state.retry
      ? [...now.conversation.messages].reverse().find(m => m.role === 'user' && m.failure)
      : undefined;
    // Gõ thay nói thì chưa có ảnh lúc ngừng nói: lấy ảnh mới nhất, để mỗi câu vẫn kèm đúng 1 ảnh.
    const frame = state.video ? spokenFrame.current ?? latestFrame.current : undefined;
    spokenFrame.current = undefined;
    const access = cameraAccess.current;
    const image: ChatImage | undefined = frame && cameraCurrent(access) ? { base64: frame, uri: `data:image/jpeg;base64,${frame}`, access } : undefined;
    // A revoked image cannot be retried (not even as a misleading old photo turn).
    // The regular voice-only retry path remains unchanged.
    if (failed?.imageDiscarded) { dispatch({ type: 'TURN_FAILED', quota: false, message: '' }); return; }
    if (!now.send(state.pendingText, failed ? { existing: failed } : { image }) && (image || failed?.image)) {
      cameraOff('failed');
      dispatch({ type: 'TURN_FAILED', quota: false, message: '' });
      return;
    }
    const filler = setTimeout(() => {
      const playback = NativeModules.CuTitPlayback as { speak?(text: string, rate: number): Promise<void> } | undefined;
      void playback?.speak?.('ừm', 1)?.catch(() => undefined);
    }, FILLER_DELAY_MS);
    return () => clearTimeout(filler);
  }, [state.phase, state.pendingText, state.retry]);

  // Đọc xong, hoặc quá giờ, mới nghe tiếp.
  useEffect(() => {
    if (state.phase !== 'speaking') return;
    let waiting = true;
    const done = () => {
      if (!waiting) return;
      waiting = false;
      dispatch({ type: 'SPOKEN' });
    };
    const text = lastReply.current;
    const watchdog = setTimeout(() => {
      stopSample();
      done();
    }, speakTimeoutMs(text, slowRef.current));
    playSample(text, { slow: slowRef.current, onUnavailable: () => undefined }).then(done, done);
    return () => {
      waiting = false;
      clearTimeout(watchdog);
    };
  }, [state.phase, state.turns]);

  useEffect(() => {
    if (state.phase !== 'ended') return;
    voiceRef.current.cancel();
    chatRef.current.cancel();
    stopSample();
  }, [state.phase]);
  useEffect(() => () => stopSample(), []);

  // Rời app: đóng micro ngay, chờ người học bấm "Nói tiếp".
  const recording = voice.recording;
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (next !== 'background' || !recording) return;
      voiceRef.current.cancel();
      dispatch({ type: 'NO_SPEECH' });
    });
    return () => sub.remove();
  }, [recording]);

  const cameraOff = useCallback((reason: CameraOffReason) => {
    latestFrame.current = undefined;
    spokenFrame.current = undefined;
    cameraAccess.current = undefined;
    dispatch({ type: 'CAMERA_OFF', reason });
  }, []);

  const camera = state.video && inCall;
  useEffect(() => {
    if (!camera) return;
    if (!liveMedia) {
      cameraOff('failed');
      return;
    }
    const media = liveMedia;
    let open = true;
    const off = onCameraInvalidated(() => {
      if (cameraAccess.current) { media.stopCamera(); cameraOff('failed'); }
    });
    const emitter = new NativeEventEmitter(media);
    const frames = emitter.addListener('liveVideoFrame', event => {
      if (open && cameraCurrent(cameraAccess.current)) latestFrame.current = (event as { data: string }).data;
    });
    const errors = emitter.addListener('liveCameraError', () => { if (open) cameraOff('failed'); });
    const start = async () => {
      try {
        const access = await beginCameraAccess();
        if (!open || !access || !(await confirmCamera(access))) { if (open) cameraOff('failed'); return; }
        cameraAccess.current = access;
        if (!(await requestCallPermission('camera'))) {
          if (open) cameraOff('permission-denied');
          return;
        }
        if (!open || !cameraCurrent(access) || !(await confirmCamera(access))) { if (open) cameraOff('failed'); return; }
        const started = await media.startCamera(front.current);
        if (!open || !cameraCurrent(access)) { media.stopCamera(); if (open) cameraOff('failed'); }
        else if (!started) cameraOff('failed');
      } catch {
        if (open) cameraOff('failed');
      }
    };
    void start();
    const app = AppState.addEventListener('change', next => {
      // Hộp xin quyền cũng làm app tạm ẩn: chỉ đóng camera khi đã có hình.
      if (next === 'background' && latestFrame.current) {
        media.stopCamera();
        latestFrame.current = undefined;
      } else if (next === 'active' && !latestFrame.current) {
        const access = cameraAccess.current;
        void (async () => {
          if (!open || !access || !(await confirmCamera(access)) || !open || !cameraCurrent(access) || cameraAccess.current !== access) { if (open) cameraOff('failed'); return; }
          const started = await media.startCamera(front.current);
          if (!open || !cameraCurrent(access)) media.stopCamera();
          if (open && (!started || !cameraCurrent(access))) cameraOff('failed');
        })().catch(() => { if (open) cameraOff('failed'); });
      }
    });
    return () => {
      open = false;
      off();
      cameraAccess.current = undefined;
      frames.remove();
      errors.remove();
      app.remove();
      media.stopCamera();
      latestFrame.current = undefined;
    };
  }, [camera, cameraOff]);

  const setSlow = (value: boolean) => {
    slowRef.current = value;
    setSlowState(value);
  };

  return {
    state,
    dispatch: (action: CallAction) => {
      // An explicit typed message is independent of the prior microphone.
      if (action.type === 'SEND_TYPED') pendingSpeech.current = undefined;
      dispatch(action);
    },
    messages: chat.conversation.messages,
    voice,
    voiceError,
    words,
    turnsLeft,
    slow,
    setSlow,
    replaySlow: () => {
      setSlow(true);
      voice.cancel();
      dispatch({ type: 'REPLAY' });
    },
    cameraOff,
    flipCamera: () => {
      front.current = !front.current;
      latestFrame.current = undefined;
      const access = cameraAccess.current;
      void (async () => {
        if (!access || !(await confirmCamera(access)) || !cameraCurrent(access) || cameraAccess.current !== access) { cameraOff('failed'); return; }
        const started = await liveMedia?.startCamera(front.current);
        if (!cameraCurrent(access) || cameraAccess.current !== access) { liveMedia?.stopCamera(); return; }
        if (!started) cameraOff('failed');
      })().catch(() => cameraOff('failed'));
    },
  };
}
