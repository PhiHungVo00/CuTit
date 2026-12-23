/**
 * GoF Bridge Pattern (10): tách trừu tượng "thu âm" khỏi nền tảng thực thi.
 *
 * WebAudioDriver dùng getUserMedia + AudioWorklet (PCM float, không qua codec => giống nhau
 * trên mọi trình duyệt, đúng TDD). Trong app Capacitor, WebView Android cũng chạy getUserMedia:
 * Capacitor tự xin quyền RECORD_AUDIO khi trang yêu cầu micro (cần khai báo trong AndroidManifest),
 * nên chưa cần plugin thu âm native riêng. Nếu sau này cần (vd. ghi khi tắt màn hình), thêm một
 * driver mới cài cùng interface này.
 */
import { acquireAudio } from '@vietlearning/shared/audio/focus';
import { concatChunks, downsample } from './resample.js';

export interface RecordingResult {
  /** PCM mono 16 kHz, -1..1 */
  pcm: Float32Array;
  sampleRate: number;
  durationMs: number;
}

export interface AudioPlatformDriver {
  /** onLevel(rms, audioMs): audioMs = vị trí trong luồng thu (số mẫu đã nhận / tần số lấy mẫu), KHÔNG phụ thuộc lúc khung tới luồng chính */
  start(onLevel?: (rms: number, audioMs?: number) => void): Promise<void>;
  stop(): Promise<RecordingResult>;
  cancel(): void;
}

type ChunkListener = (pcm: Float32Array) => void;

export type CaptureErrorCode = 'permission-denied' | 'no-microphone' | 'unsupported' | 'failed';

export class CaptureError extends Error {
  constructor(public readonly code: CaptureErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'CaptureError';
  }
}

/** Mã AudioWorkletProcessor: chép từng khối 128 mẫu ra luồng chính, kèm mức âm lượng. */
const WORKLET_SOURCE = `
class CaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) {
      let s = 0;
      for (let i = 0; i < ch.length; i++) s += ch[i] * ch[i];
      this.port.postMessage({ samples: ch.slice(0), rms: Math.sqrt(s / ch.length) });
    }
    return true;
  }
}
registerProcessor('vl-capture', CaptureProcessor);
`;

export class WebAudioDriver implements AudioPlatformDriver {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private chunks: Float32Array[] = [];
  private startedAt = 0;
  private captureId = 0;

  /**
   * @param speech true = thu lời nói để chép lời (STT): BẬT khử ồn/khử vọng/tự chỉnh âm lượng của thiết bị.
   *               false (mặc định) = phân tích cao độ: tắt các bộ lọc vì chúng làm méo F0.
   */
  constructor(private readonly targetRate = 16000, private readonly speech = false) {}

  /** onChunk streams ~100 ms at targetRate using speech processing, without retaining a recording. */
  async start(onLevel?: (rms: number, audioMs?: number) => void, onChunk?: ChunkListener): Promise<void> {
    this.cancel();
    const captureId = this.captureId;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
      throw new CaptureError('unsupported', 'Thiết bị không hỗ trợ thu âm');
    }
    let stream: MediaStream;
    try {
      // Phân tích cao độ: tắt xử lý giọng tự động (làm méo F0). Chép lời: bật để giọng rõ hơn
      const dsp = this.speech || onChunk !== undefined;
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: dsp, noiseSuppression: dsp, autoGainControl: dsp }
      });
    } catch (err) {
      if (captureId !== this.captureId) return;
      const name = (err as DOMException)?.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') throw new CaptureError('permission-denied');
      if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new CaptureError('no-microphone');
      throw new CaptureError('failed', String(err));
    }
    if (captureId !== this.captureId) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    this.stream = stream;
    try {
      const context = this.ctx = new AudioContext();
      const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
      try {
        await context.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      if (captureId !== this.captureId) return;
      const source = context.createMediaStreamSource(stream);
      const node = this.node = new AudioWorkletNode(context, 'vl-capture');
      const rate = context.sampleRate;
      if (onChunk && rate < this.targetRate) throw new CaptureError('unsupported');
      const streamChunk = onChunk && this.streamChunks(rate, onChunk);
      let received = 0;
      node.port.onmessage = (e: MessageEvent<{ samples: Float32Array; rms: number }>) => {
        if (captureId !== this.captureId) return;
        const { samples, rms } = e.data;
        if (streamChunk) streamChunk(samples);
        else this.chunks.push(samples);
        received += samples.length;
        // Use sample time even when worklet messages arrive in bursts.
        if (captureId === this.captureId) onLevel?.(rms, (received / rate) * 1000);
      };
      source.connect(node);
      // Keep the worklet in the audio graph without routing the microphone to the speaker.
      const mute = context.createGain();
      mute.gain.value = 0;
      node.connect(mute).connect(context.destination);
      if (context.state === 'suspended') await context.resume();
      if (captureId === this.captureId) this.startedAt = performance.now();
    } catch (err) {
      if (captureId !== this.captureId) return;
      this.cancel();
      throw err instanceof CaptureError ? err : new CaptureError('failed');
    }
  }

  private streamChunks(rate: number, onChunk: ChunkListener): (samples: Float32Array) => void {
    const frame = new Float32Array(Math.max(1, Math.round(rate / 10)));
    let used = 0;
    return (samples) => {
      for (let offset = 0; offset < samples.length;) {
        const count = Math.min(frame.length - used, samples.length - offset);
        frame.set(samples.subarray(offset, offset + count), used);
        offset += count;
        used += count;
        if (used === frame.length) {
          used = 0;
          onChunk(rate === this.targetRate ? frame.slice() : downsample(frame, rate, this.targetRate));
        }
      }
    };
  }

  async stop(): Promise<RecordingResult> {
    const rate = this.ctx?.sampleRate ?? this.targetRate;
    const raw = concatChunks(this.chunks);
    const durationMs = performance.now() - this.startedAt;
    this.cancel();
    return { pcm: downsample(raw, rate, this.targetRate), sampleRate: this.targetRate, durationMs };
  }

  cancel(): void {
    this.captureId++;
    if (this.node) this.node.port.onmessage = null;
    this.node?.port.close();
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => undefined);
    this.node = null;
    this.stream = null;
    this.ctx = null;
    this.chunks = [];
  }
}

/** Phần trừu tượng của Bridge: nơi gọi chỉ biết record()/finish(), không biết nền tảng. */
export class AudioCaptureBridge {
  /**
   * Báo điều phối âm thanh NGAY khi bắt đầu thu (trước cả hộp thoại xin quyền micro) để nhạc nền hạ xuống
   * và không lọt vào bản thu; nhả khi finish/cancel/lỗi.
   */
  private hold: (() => void) | null = null;

  constructor(private readonly driver: AudioPlatformDriver = new WebAudioDriver()) {}

  private release(): void {
    this.hold?.();
    this.hold = null;
  }

  async record(onLevel?: (rms: number, audioMs?: number) => void): Promise<void> {
    this.release();
    this.hold = acquireAudio('record');
    try {
      await this.driver.start(onLevel);
    } catch (err) {
      this.release();
      throw err;
    }
  }

  async finish(): Promise<RecordingResult> {
    try {
      return await this.driver.stop();
    } finally {
      this.release();
    }
  }

  cancel(): void {
    try {
      this.driver.cancel();
    } finally {
      this.release();
    }
  }
}

/** Bridge thu lời nói ở 16 kHz với xử lý giọng của thiết bị. */
export function createSpeechCapture(): AudioCaptureBridge {
  return new AudioCaptureBridge(new WebAudioDriver(16000, true));
}
