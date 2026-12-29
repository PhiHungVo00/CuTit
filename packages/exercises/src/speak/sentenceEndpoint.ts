/** Energy endpoint only: these events never assert that words or pronunciation are correct.
 * Uses the audio sample clock, not arrival time of AudioWorklet messages. */
export const NO_SENTENCE_SPEECH_MS = 4000;
export const SENTENCE_QUIET_MS = 1100;
const WINDOW_MS = 20;
const HISTORY_MS = 2000;
const MIN_RUN_MS = 80;
const MIN_VOICED_MS = 120;
const MAX_GAP_MS = 200;

export type EndpointEvent = 'none' | 'end' | 'no-speech' | 'max';
type Window = { end: number; ms: number; rms: number };
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export class SentenceEndpoint {
  private last = 0;
  private accMs = 0;
  private accSq = 0;
  private history: Window[] = [];
  private floor = 0;
  private voiced = false;
  private lastVoice = 0;
  private terminal: EndpointEvent = 'none';

  constructor(private readonly maxMs: number) {}

  get heardActivity(): boolean { return this.voiced; }

  push(rms: number, audioMs: number): EndpointEvent {
    if (this.terminal !== 'none') return this.terminal;
    if (!Number.isFinite(audioMs) || !Number.isFinite(rms) || audioMs <= this.last || rms < 0) return 'none';
    const dt = audioMs - this.last;
    this.last = audioMs;
    // A missing block is not evidence of sustained sound. A real worklet reports ~2–8 ms blocks;
    // aggregate larger valid blocks, but do not invent energy across an unobserved gap.
    if (dt <= 100) {
      this.accMs += dt;
      this.accSq += rms * rms * dt;
      if (this.accMs >= WINDOW_MS) {
        const w = { end: audioMs, ms: this.accMs, rms: Math.sqrt(this.accSq / this.accMs) };
        this.accMs = this.accSq = 0;
        this.history.push(w);
        while (this.history.length && this.history[0]!.end < audioMs - HISTORY_MS) this.history.shift();
        if (!this.voiced) {
          const levels = this.history.map(x => x.rms).sort((a, b) => a - b);
          const noise = levels[Math.floor(levels.length * 0.2)] ?? 0;
          const threshold = clamp(noise * 2.5, 0.01, 0.08);
          let run = 0, gap = 0, accumulated = 0, counted = false;
          for (const frame of this.history) {
            if (frame.rms < threshold) {
              run = 0;
              counted = false;
              gap += frame.ms;
              if (gap > MAX_GAP_MS) accumulated = 0;
            } else {
              run += frame.ms;
              if (run >= MIN_RUN_MS) {
                accumulated += counted ? frame.ms : run;
                counted = true;
                gap = 0;
                if (accumulated >= MIN_VOICED_MS) {
                  this.voiced = true;
                  this.floor = noise;
                  this.lastVoice = frame.end;
                }
              }
            }
          }
        } else if (w.rms >= clamp(this.floor * 1.8, 0.006, 0.08)) {
          // Freeze the initial quiet floor so a soft syllable later in a short sentence is not treated as background.
          this.lastVoice = audioMs;
        }
      }
    } else {
      this.accMs = this.accSq = 0;
      // A discontinuity is neither voiced nor observed quiet. Discard pre-voice runs
      // across the gap; after voice require a new fully observed trailing silence.
      if (this.voiced) this.lastVoice = audioMs;
      else this.history = [];
    }
    // Bounded even with continuing sound; pure energy cannot distinguish every loud background from speech.
    if (audioMs >= this.maxMs) this.terminal = this.voiced ? 'max' : 'no-speech';
    else if (this.voiced && audioMs - this.lastVoice >= SENTENCE_QUIET_MS) this.terminal = 'end';
    else if (!this.voiced && audioMs >= NO_SENTENCE_SPEECH_MS) this.terminal = 'no-speech';
    return this.terminal;
  }
}
