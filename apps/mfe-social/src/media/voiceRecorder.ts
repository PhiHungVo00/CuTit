/**
 * Ghi âm tin thoại (Dự án 4, Task 9): MediaRecorder Opus/WebM, dự phòng MP4/AAC; tối đa 120 giây thì tự dừng.
 * Micro luôn được trả lại (track.stop) khi dừng, hủy hoặc tự dừng. Mọi phụ thuộc trình duyệt đều tiêm được để test.
 */
import { acquireAudio } from '@vietlearning/shared/audio/focus';

export const MAX_VOICE_MS = 120_000;
export const MIN_VOICE_MS = 500;

export type RecorderErrorCode = 'denied' | 'no_mic' | 'unsupported' | 'failed';
export class RecorderError extends Error {
  constructor(public code: RecorderErrorCode) {
    super(code);
  }
}

export interface VoiceResult {
  blob: Blob | null;
  durationMs: number;
  /** ngắn hơn MIN_VOICE_MS: bỏ, không gửi */
  tooShort: boolean;
}

interface RecorderLike {
  state: string;
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null;
  onstop: (() => void) | null;
  start(): void;
  stop(): void;
}
export interface RecorderDeps {
  getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream>;
  MediaRecorder?: { new (s: MediaStream, o?: { mimeType?: string }): RecorderLike; isTypeSupported(m: string): boolean };
  now?: () => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (id: unknown) => void;
}

export interface VoiceRecorder {
  /** Xin micro rồi bắt đầu ghi. `onAutoStop` được gọi khi đủ thời gian tối đa (kết quả đã chốt). */
  start(onAutoStop?: (r: VoiceResult) => void): Promise<void>;
  stop(): Promise<VoiceResult>;
  cancel(): void;
  readonly recording: boolean;
}

const MIMES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

export function browserRecorderDeps(): RecorderDeps {
  return {
    getUserMedia: typeof navigator !== 'undefined' ? navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices) : undefined,
    MediaRecorder: typeof MediaRecorder !== 'undefined' ? (MediaRecorder as unknown as RecorderDeps['MediaRecorder']) : undefined
  };
}

export function createVoiceRecorder(deps: RecorderDeps = browserRecorderDeps()): VoiceRecorder {
  const now = deps.now ?? (() => Date.now());
  const setT = deps.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  const clearT = deps.clearTimeout ?? ((id) => clearTimeout(id as number));
  let stream: MediaStream | null = null;
  let rec: RecorderLike | null = null;
  let chunks: Blob[] = [];
  let startedAt = 0;
  let timer: unknown = null;
  let finish: ((r: VoiceResult) => void) | null = null;
  let discard = false;
  /** Báo điều phối âm thanh: nhạc nền dừng trong lúc thu để không lọt vào bản ghi */
  let hold: (() => void) | null = null;

  const release = () => {
    if (timer !== null) clearT(timer);
    timer = null;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    hold?.();
    hold = null;
  };

  const stopNow = (): Promise<VoiceResult> =>
    new Promise((resolve) => {
      const r = rec;
      if (!r || r.state !== 'recording') return resolve({ blob: null, durationMs: 0, tooShort: true });
      const durationMs = Math.min(now() - startedAt, MAX_VOICE_MS);
      finish = (res) => resolve(res);
      r.onstop = () => {
        const type = r.mimeType || chunks[0]?.type || 'audio/webm';
        const tooShort = durationMs < MIN_VOICE_MS;
        const res: VoiceResult = discard || tooShort ? { blob: null, durationMs, tooShort } : { blob: new Blob(chunks, { type }), durationMs, tooShort: false };
        rec = null;
        chunks = [];
        release();
        finish?.(res);
        finish = null;
      };
      r.stop();
    });

  return {
    get recording() {
      return rec?.state === 'recording';
    },
    async start(onAutoStop) {
      const MR = deps.MediaRecorder;
      if (!deps.getUserMedia || !MR) throw new RecorderError('unsupported');
      try {
        stream = await deps.getUserMedia({ audio: true });
      } catch (e) {
        const name = (e as { name?: string }).name;
        throw new RecorderError(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'no_mic' : 'failed');
      }
      hold = acquireAudio('record');
      try {
        const mimeType = MIMES.find((m) => MR.isTypeSupported(m));
        rec = new MR(stream, mimeType ? { mimeType } : undefined);
        chunks = [];
        discard = false;
        rec.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        startedAt = now();
        rec.start();
      } catch {
        release();
        rec = null;
        throw new RecorderError('failed');
      }
      timer = setT(() => {
        timer = null;
        void stopNow().then((r) => onAutoStop?.(r));
      }, MAX_VOICE_MS);
    },
    stop: stopNow,
    cancel() {
      discard = true;
      const r = rec;
      if (r && r.state === 'recording') {
        r.onstop = () => undefined;
        try {
          r.stop();
        } catch {
          /* đã dừng */
        }
      }
      rec = null;
      chunks = [];
      release();
    }
  };
}
