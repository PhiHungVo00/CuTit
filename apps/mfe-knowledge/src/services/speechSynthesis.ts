/**
 * Dịch vụ Phát Âm Tiếng Việt (TTS) cho Màn hình M3 (Honorific Matrix)
 *
 * Web dùng tuyến đọc chung của host. App native giữ dự phòng Gateway của màn Xưng hô.
 */
import { getDeviceSpeech, isNativePlatform, SpeechError } from '@vietlearning/native';
import { acquireAudio } from '@vietlearning/shared/audio/focus';

export type SpeechFailure = 'no-voice-available' | 'network' | 'playback';

export interface SpeechOptions {
  speed?: number; // 0.8 | 1.0 | 1.2
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (error: { code: SpeechFailure; message: string }) => void;
}

class SpeechService {
  private turn = 0;
  private reading: AbortController | null = null;
  private speaking = false;
  /** Giữ "đang phát" với điều phối âm thanh khi phát tệp giọng Gateway (giọng thiết bị tự báo trong @vietlearning/native). */
  private release: (() => void) | null = null;

  private endHold(): void {
    this.release?.();
    this.release = null;
  }

  public isSpeaking(): boolean {
    return this.speaking;
  }

  /** onEnd của lượt đang đọc: gọi khi lượt bị dừng/thay thế để UI của nơi gọi cũ không kẹt "Đang đọc". */
  private notifyInterrupted: (() => void) | null = null;

  public stop(): void {
    this.turn++;
    this.speaking = false;
    this.reading?.abort();
    this.reading = null;
    this.endHold();
    const notify = this.notifyInterrupted;
    this.notifyInterrupted = null;
    notify?.();
    getDeviceSpeech()
      .stop()
      .catch((err) => console.warn('[SpeechService] stop lỗi', err));
  }

  public async speak(text: string, options: SpeechOptions = {}): Promise<void> {
    this.stop();
    const token = ++this.turn;
    const isCurrent = () => token === this.turn;
    this.speaking = true;
    this.notifyInterrupted = options.onEnd ?? null;
    options.onStart?.();

    const finish = () => {
      if (!isCurrent()) return;
      this.endHold();
      this.speaking = false;
      this.notifyInterrupted = null;
      options.onEnd?.();
    };
    const fail = (code: SpeechFailure, message: string) => {
      if (!isCurrent()) return;
      this.endHold();
      this.speaking = false;
      this.notifyInterrupted = null;
      console.warn(`[SpeechService] ${code}: ${message}`);
      options.onError?.({ code, message });
    };

    const rate = options.speed ?? 1;
    try {
      try {
        await getDeviceSpeech().speak(text, { rate, lang: 'vi-VN' });
      } catch (err) {
        if (!isCurrent()) return;
        if (err instanceof SpeechError && err.code === 'interrupted') {
          finish();
          return;
        }
        if (!isNativePlatform()) throw err;

        const reading = new AbortController();
        this.reading = reading;
        const { playGatewaySpeech } = await import('@vietlearning/exercises/speech-fallback');
        if (!isCurrent()) return;
        this.release = acquireAudio('speech');
        await playGatewaySpeech(new Audio(), text, { rate, signal: reading.signal }, false);
      }
      finish();
    } catch (err) {
      const kind = (err as { kind?: string }).kind;
      if (kind === 'offline' || kind === 'timeout') fail('network', String(err));
      else if (err instanceof Error && err.message === 'audio') fail('playback', 'Không phát được file âm thanh');
      else fail('no-voice-available', `Thiết bị không có giọng tiếng Việt và Gateway lỗi (${kind ?? 'không rõ'})`);
    } finally {
      if (isCurrent()) this.reading = null;
    }
  }
}

export const speechService = new SpeechService();
