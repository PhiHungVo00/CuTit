/**
 * Phát hiện người học ngừng nói cho màn gọi thoại (luật ngưỡng năng lượng đơn giản — KHÔNG phải thuật toán
 * xử lý tín hiệu mới ngoài A1–A8: chỉ so mức RMS mà bộ thu âm sẵn có đã tính, với nền ồn ước lượng).
 *
 * - Gộp khối theo giờ âm thanh thành cửa sổ ≥ 20 ms; chỉ lưu mức các cửa sổ tối đa 5000 ms gần nhất.
 * - Chưa nói: nền = phân vị 20% của 2000 ms gần nhất; ngưỡng = kẹp(nền × 2,5; 0,01; 0,08).
 *   Duyệt một vòng 2000 ms gần nhất: đoạn liền ≥ 80 ms mới tính; nghỉ > 200 ms đếm lại;
 *   cộng dồn ≥ minSpeechMs thì khóa spokeAt = tMs (không bao giờ về chưa nói) và ghi startNoise.
 * - Đã nói: nền = startNoise trong 5000 ms đầu kể từ lúc bắt đầu nói; sau đó
 *   nền = max(startNoise, phân vị 10% của 5000 ms gần nhất). Ngưỡng = kẹp(nền × 1,8; 0,006; 0,08);
 *   cửa sổ nào ≥ ngưỡng thì cập nhật lastLoudAt; im ≥ silenceMs => 'end'.
 * - Chưa nói sau noSpeechMs => 'no-speech'. Tổng ≥ maxMs => 'max' (kiểm trước tiên).
 */
export type SilenceEvent = 'none' | 'end' | 'no-speech' | 'max';

export interface SilenceOptions {
  silenceMs?: number;
  noSpeechMs?: number;
  maxMs?: number;
  minSpeechMs?: number;
}

const MIN_THRESHOLD = 0.01, MIN_THRESHOLD_AFTER = 0.006, MAX_THRESHOLD = 0.08;
const NOISE_WINDOW_MS = 2000, AFTER_NOISE_WINDOW_MS = 5000;
const WINDOW_MS = 20, MIN_RUN_MS = 80, MAX_GAP_MS = 200;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export class SilenceDetector {
  private readonly silenceMs: number;
  private readonly noSpeechMs: number;
  private readonly maxMs: number;
  private readonly minSpeechMs: number;
  private start: number | null = null;
  private lastT = 0;
  private accSq = 0;
  private accDt = 0;
  private levels: number[] = [];
  private spans: number[] = [];
  private spokeAt: number | null = null;
  private startNoise = 0;
  private lastLoudAt = 0;

  constructor(o: SilenceOptions = {}) {
    this.silenceMs = o.silenceMs ?? 1200;
    this.noSpeechMs = o.noSpeechMs ?? 8000;
    this.maxMs = o.maxMs ?? 15000;
    this.minSpeechMs = o.minSpeechMs ?? 120;
  }

  /** Đã nghe thấy lời nói chưa (để giao diện đổi chữ "Đang nghe…" → "Mình đang nghe bạn nói") */
  get speaking(): boolean {
    return this.spokeAt !== null;
  }

  push(rms: number, tMs: number): SilenceEvent {
    if (this.start === null) {
      this.start = this.lastT = tMs;
      return 'none';
    }
    const elapsed = tMs - this.start;
    const dt = Math.max(0, tMs - this.lastT);
    this.lastT = tMs;
    if (dt > 0) {
      this.accSq += rms * rms * dt;
      this.accDt += dt;
      if (this.accDt >= WINDOW_MS) {
        const w = this.accDt;
        const level = Math.sqrt(this.accSq / w);
        this.accSq = this.accDt = 0;
        this.levels.push(level);
        this.spans.push(w);
        while (this.levels.length > Math.round(AFTER_NOISE_WINDOW_MS / w)) {
          this.levels.shift();
          this.spans.shift();
        }
        if (this.spokeAt === null) this.checkBeforeSpeech(tMs, w);
        else this.checkAfterSpeech(level, tMs, w);
      }
    }
    if (elapsed >= this.maxMs) return 'max';
    if (this.spokeAt !== null && tMs - this.lastLoudAt >= this.silenceMs) return 'end';
    if (this.spokeAt === null && elapsed >= this.noSpeechMs) return 'no-speech';
    return 'none';
  }

  /** Phân vị p của các mức trong ms gần nhất (cửa sổ ước lượng dài w ms) */
  private percentile(ms: number, p: number, w: number): number {
    const sorted = this.levels.slice(-Math.round(ms / w)).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length * p)] ?? 0;
  }

  private checkBeforeSpeech(tMs: number, w: number): void {
    const noise = this.percentile(NOISE_WINDOW_MS, 0.2, w);
    const threshold = clamp(noise * 2.5, MIN_THRESHOLD, MAX_THRESHOLD);
    const from = Math.max(0, this.levels.length - Math.round(NOISE_WINDOW_MS / w));
    let time = tMs;
    for (let i = this.levels.length - 1; i >= from; i--) time -= this.spans[i];
    let run = 0, gap = 0, speech = 0, counted = false;
    for (let i = from; i < this.levels.length; i++) {
      const d = this.spans[i];
      time += d;
      if (this.levels[i] < threshold) {
        run = 0;
        counted = false;
        gap += d;
        if (gap > MAX_GAP_MS) speech = 0;
      } else {
        run += d;
        if (run >= MIN_RUN_MS) {
          speech += counted ? d : run;
          counted = true;
          gap = 0;
          this.lastLoudAt = time;
          if (this.spokeAt === null && speech >= this.minSpeechMs) {
            this.spokeAt = tMs;
            this.startNoise = noise;
          }
        }
      }
    }
  }

  private checkAfterSpeech(level: number, tMs: number, w: number): void {
    const noise =
      tMs - (this.spokeAt as number) < AFTER_NOISE_WINDOW_MS
        ? this.startNoise
        : Math.max(this.startNoise, this.percentile(AFTER_NOISE_WINDOW_MS, 0.1, w));
    if (level >= clamp(noise * 1.8, MIN_THRESHOLD_AFTER, MAX_THRESHOLD)) this.lastLoudAt = tMs;
  }
}
