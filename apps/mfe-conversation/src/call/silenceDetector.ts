/**
 * Phát hiện người học ngừng nói cho màn gọi thoại (luật ngưỡng năng lượng đơn giản — KHÔNG phải thuật toán
 * xử lý tín hiệu mới ngoài A1–A8: chỉ so mức RMS mà bộ thu âm sẵn có đã tính, với nền ồn ước lượng).
 *
 * - Gộp các khối theo giờ âm thanh thành cửa sổ ~20 ms (rms²·dt và dt).
 * - Mỗi cửa sổ mới tính lại toàn bộ: nền ồn = phân vị 20% của các cửa sổ trong 2000 ms gần nhất;
 *   ngưỡng = kẹp(nền × 2,5; 0,01; 0,08).
 * - Đoạn có tiếng liền nhau ≥ 80 ms mới được tính vào thời gian nói; khoảng nghỉ > 200 ms giữa các
 *   đoạn được tính thì đếm lại từ 0. Đã nói khi cộng dồn ≥ minSpeechMs.
 * - Đã nói rồi im ≥ silenceMs => 'end'. Chưa nói gì sau noSpeechMs => 'no-speech'. Tổng ≥ maxMs => 'max'.
 */
export type SilenceEvent = 'none' | 'end' | 'no-speech' | 'max';

export interface SilenceOptions {
  silenceMs?: number;
  noSpeechMs?: number;
  maxMs?: number;
  minSpeechMs?: number;
}

const MIN_THRESHOLD = 0.01;
const MAX_THRESHOLD = 0.08;
const NOISE_WINDOW_MS = 2000;
const WINDOW_MS = 20;
const MIN_RUN_MS = 80;
const MAX_GAP_MS = 200;

interface AudioWindow {
  level: number;
  durMs: number;
  startMs: number;
  endMs: number;
}

export class SilenceDetector {
  private readonly silenceMs: number;
  private readonly noSpeechMs: number;
  private readonly maxMs: number;
  private readonly minSpeechMs: number;
  private start: number | null = null;
  private lastT = 0;
  private accSq = 0;
  private accDt = 0;
  private windows: AudioWindow[] = [];
  private spoke = false;
  private lastQuietAt: number | null = null;

  constructor(o: SilenceOptions = {}) {
    this.silenceMs = o.silenceMs ?? 1200;
    this.noSpeechMs = o.noSpeechMs ?? 8000;
    this.maxMs = o.maxMs ?? 15000;
    this.minSpeechMs = o.minSpeechMs ?? 120;
  }

  /** Đã nghe thấy lời nói chưa (để giao diện đổi chữ "Đang nghe…" → "Mình đang nghe bạn nói") */
  get speaking(): boolean {
    return this.spoke;
  }

  push(rms: number, tMs: number): SilenceEvent {
    if (this.start === null) {
      // Lần push đầu chỉ ghi mốc thời gian
      this.start = tMs;
      this.lastT = tMs;
      return 'none';
    }
    const elapsed = tMs - this.start;
    if (elapsed >= this.maxMs) return 'max';

    const dt = Math.max(0, tMs - this.lastT);
    this.lastT = tMs;
    if (dt > 0) {
      this.accSq += rms * rms * dt;
      this.accDt += dt;
      if (this.accDt >= WINDOW_MS) {
        const dur = this.accDt;
        this.windows.push({
          level: Math.sqrt(this.accSq / dur),
          durMs: dur,
          startMs: tMs - dur,
          endMs: tMs,
        });
        this.accSq = 0;
        this.accDt = 0;
        this.prune(tMs);
        this.recompute(tMs);
      }
    }

    if (
      this.spoke &&
      this.lastQuietAt !== null &&
      tMs - this.lastQuietAt >= this.silenceMs
    ) {
      return 'end';
    }
    if (!this.spoke && elapsed >= this.noSpeechMs) return 'no-speech';
    return 'none';
  }

  private prune(now: number): void {
    const keepMs = Math.max(this.maxMs, NOISE_WINDOW_MS);
    const cutoff = now - keepMs;
    let first = 0;
    while (first < this.windows.length && this.windows[first].endMs < cutoff) first++;
    if (first > 0) this.windows.splice(0, first);
  }

  /** Tính lại nền ồn, ngưỡng, thời gian nói và trạng thái trên toàn bộ cửa sổ đã lưu */
  private recompute(now: number): void {
    const recent: AudioWindow[] = [];
    for (const w of this.windows) {
      if (w.endMs >= now - NOISE_WINDOW_MS) recent.push(w);
    }
    if (recent.length === 0) {
      this.spoke = false;
      this.lastQuietAt = null;
      return;
    }
    const levels = recent.map((w) => w.level).sort((a, b) => a - b);
    const noise = levels[Math.floor(levels.length * 0.2)];
    const threshold = Math.max(
      MIN_THRESHOLD,
      Math.min(MAX_THRESHOLD, noise * 2.5),
    );

    let runDur = 0;
    let runStart = 0;
    let runEnd = 0;
    let speechTotal = 0;
    let prevEnd: number | null = null;
    let spoke = false;
    let lastQuietAt: number | null = null;
    let awaitingQuiet = false;

    const finishRun = (atEnd: boolean) => {
      if (runDur >= MIN_RUN_MS) {
        if (prevEnd !== null && runStart - prevEnd > MAX_GAP_MS) speechTotal = 0;
        speechTotal += runDur;
        if (speechTotal >= this.minSpeechMs) spoke = true;
        prevEnd = runEnd;
        lastQuietAt = null;
        awaitingQuiet = !atEnd;
      }
      runDur = 0;
    };

    for (const w of this.windows) {
      if (w.level >= threshold) {
        if (runDur === 0) runStart = w.startMs;
        runDur += w.durMs;
        runEnd = w.endMs;
      } else {
        if (runDur > 0) finishRun(false);
        if (awaitingQuiet) {
          lastQuietAt = w.endMs;
          awaitingQuiet = false;
        }
      }
    }
    if (runDur > 0) finishRun(true);

    this.spoke = spoke;
    this.lastQuietAt = lastQuietAt;
  }
}
