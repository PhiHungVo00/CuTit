import { useCallback, useEffect, useRef, useState } from 'react';
import type { AudioCaptureBridge } from '@vietlearning/audio-dsp';
import { learnerStore, VOICE_CONSENT_VERSION } from '@vietlearning/state';
import { SilenceDetector } from '../call/silenceDetector';

export type VoiceStatus = 'idle' | 'starting' | 'recording' | 'transcribing';
export type VoiceError = 'permission-denied' | 'no-microphone' | 'unsupported' | 'too-short' | 'no-speech' | 'network' | 'quota' | 'failed';

/** Một câu nói khi luyện hội thoại hiếm khi quá 15 giây: tự dừng để tiết kiệm dữ liệu và quota STT */
export const MAX_VOICE_MS = 15000;
const MIN_VOICE_MS = 500;

export interface Transcript {
  text: string;
}

/** Gửi WAV (PCM16 16 kHz mono) lên Gateway dạng multipart; tải api-client/contracts lúc cần */
async function transcribeWav(wav: ArrayBuffer, signal: AbortSignal): Promise<string | null> {
  const [{ request }, { TranscribeResponseSchema }] = await Promise.all([import('@vietlearning/api-client'), import('@vietlearning/contracts/api/endpoints')]);
  const form = new FormData();
  form.append('audio', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
  const consented = learnerStore.getState().consents.voice === true;
  if (consented) {
    // The local consent update is queued asynchronously. Do not label an upload
    // v4 until the account's consent event has reached Gateway.
    const { getSyncEngine } = await import('@vietlearning/state/sync');
    if (!await getSyncEngine()?.flush()) {
      throw Object.assign(new Error('voice consent sync failed'), { kind: 'offline', code: 'voice_consent_required' });
    }
    form.append('voiceConsent', String(VOICE_CONSENT_VERSION));
  }
  let r;
  try {
    r = await request('/v1/speech/transcribe', { body: form, schema: TranscribeResponseSchema, signal });
  } catch (error) {
    // A concurrent/background sync can race the first check. On the explicit
    // consent denial only, flush once and retry the same recording once.
    if (!consented || (error as { code?: string }).code !== 'voice_consent_required') throw error;
    const { getSyncEngine } = await import('@vietlearning/state/sync');
    if (!await getSyncEngine()?.flush()) throw error;
    r = await request('/v1/speech/transcribe', { body: form, schema: TranscribeResponseSchema, signal });
  }
  // Gateway cũ trả chữ mẫu: null là lỗi nguồn; chuỗi rỗng thật vẫn là không nghe thấy lời.
  return r.mock ? null : r.text.trim();
}

/**
 * Nhập bằng giọng nói cho M1/M7: bấm để nói → bấm lần nữa (hoặc hết 15 giây) để dừng → chữ đã chép
 * được đưa vào ô nhập để người học XEM và SỬA trước khi gửi (không tự gửi: STT có thể nghe nhầm).
 */
export interface VoiceInputOptions {
  /** Gọi thoại: tự dừng khi người học ngừng nói (SilenceDetector); không nói gì => lỗi no-speech */
  autoStop?: boolean;
}

export function useVoiceInput(onText: (t: Transcript) => void, createBridge?: () => Promise<AudioCaptureBridge>, options: VoiceInputOptions = {}) {
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [error, setError] = useState<VoiceError | null>(null);
  const [level, setLevel] = useState(0);
  const bridgeRef = useRef<AudioCaptureBridge | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const startedRef = useRef(0);
  // Thời lượng đã thu theo GIỜ ÂM THANH (ms); null = bộ thu không báo (dùng đồng hồ thường)
  const audioMsRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  // Ref thay vì đọc `status` trong closure: lượt sau của cuộc gọi không bị chặn bởi giá trị cũ
  const busyRef = useRef(false);
  const autoStop = options.autoStop === true;

  const stop = useCallback(async () => {
    const bridge = bridgeRef.current;
    if (!bridge) return;
    bridgeRef.current = null;
    window.clearTimeout(timerRef.current);
    setLevel(0);
    if ((audioMsRef.current ?? performance.now() - startedRef.current) < MIN_VOICE_MS) {
      bridge.cancel();
      setError('too-short');
      setStatus('idle');
      busyRef.current = false;
      return;
    }
    setStatus('transcribing');
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const [rec, { encodeWav }] = await Promise.all([bridge.finish(), import('@vietlearning/audio-dsp')]);
      const text = await transcribeWav(encodeWav(rec.pcm, rec.sampleRate), ac.signal);
      if (ac.signal.aborted) return;
      if (text) onTextRef.current({ text });
      else setError(text === null ? 'failed' : 'no-speech');
    } catch (err) {
      if (ac.signal.aborted) return;
      const { kind, code } = err as { kind?: string; code?: string };
      // hết thời lượng nhận giọng nói hôm nay (STT tính theo giây) — khác lỗi micro/nhận dạng
      setError(code === 'quota_exceeded' ? 'quota' : kind === 'offline' || kind === 'timeout' ? 'network' : 'failed');
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      if (!ac.signal.aborted) setStatus('idle');
      busyRef.current = false;
    }
  }, []);

  const start = useCallback(async () => {
    if (bridgeRef.current || busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setStatus('starting');
    let bridge: AudioCaptureBridge | null = null;
    try {
      const b = createBridge
        ? await createBridge()
        : (await import('@vietlearning/audio-dsp')).createSpeechCapture();
      bridge = b;
      bridgeRef.current = b;
      let n = 0;
      audioMsRef.current = null;
      const detector = autoStop ? new SilenceDetector({ maxMs: MAX_VOICE_MS }) : null;
      await b.record((rms, audioMs) => {
        if (audioMs !== undefined) audioMsRef.current = audioMs;
        if (++n % 8 === 0) setLevel(Math.min(1, rms * 6));
        if (!detector || bridgeRef.current !== b) return;
        const e = detector.push(rms, audioMs ?? performance.now());
        if (e === 'end' || e === 'max') void stop();
        else if (e === 'no-speech') {
          bridgeRef.current = null;
          window.clearTimeout(timerRef.current);
          b.cancel();
          setLevel(0);
          setError('no-speech');
          setStatus('idle');
          busyRef.current = false;
        }
      });
      startedRef.current = performance.now();
      setStatus('recording');
      timerRef.current = window.setTimeout(() => void stop(), MAX_VOICE_MS);
    } catch (err) {
      bridgeRef.current = null;
      bridge?.cancel();
      const code = (err as { code?: string }).code;
      setError(code === 'permission-denied' || code === 'no-microphone' || code === 'unsupported' ? code : 'failed');
      setStatus('idle');
      busyRef.current = false;
    }
  }, [createBridge, autoStop, stop]);

  // Rời màn hình: tắt micro, hủy yêu cầu đang chạy
  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      bridgeRef.current?.cancel();
      bridgeRef.current = null;
      abortRef.current?.abort();
    },
    []
  );

  /** Tắt micro, bỏ bản ghi và yêu cầu đang chạy (gác máy / đọc lại câu trả lời) — không gửi gì */
  const cancel = useCallback(() => {
    window.clearTimeout(timerRef.current);
    bridgeRef.current?.cancel();
    bridgeRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
    busyRef.current = false;
    setLevel(0);
    setStatus('idle');
  }, []);

  return { status, error, level, start, stop, cancel, clearError: () => setError(null) };
}
