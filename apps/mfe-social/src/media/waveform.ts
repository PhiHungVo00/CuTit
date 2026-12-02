/**
 * Sóng âm cho tin thoại (≤ 64 cột, số nguyên 0–255). Chỉ lấy biên độ lớn nhất mỗi đoạn: KHÔNG phải thuật toán A1/A2.
 */
export const WAVEFORM_MAX = 64;

export function downsampleWaveform(samples: Float32Array, bars = WAVEFORM_MAX): number[] {
  const n = Math.min(bars, samples.length);
  if (n === 0) return [];
  const step = samples.length / n;
  const peaks: number[] = [];
  let top = 0;
  for (let i = 0; i < n; i++) {
    let p = 0;
    const end = Math.floor((i + 1) * step);
    for (let j = Math.floor(i * step); j < end; j++) p = Math.max(p, Math.abs(samples[j]!));
    peaks.push(p);
    top = Math.max(top, p);
  }
  if (top === 0) return peaks.map(() => 0);
  return peaks.map((p) => Math.min(255, Math.round((p / top) * 255)));
}

export interface WaveformDeps {
  decode(blob: Blob): Promise<Float32Array>;
}

const browserWaveformDeps: WaveformDeps = {
  async decode(blob) {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) throw new Error('no audio context');
    const ctx = new Ctx();
    try {
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
      return buf.getChannelData(0);
    } finally {
      void ctx.close();
    }
  }
};

/** Lỗi giải mã (một số máy không giải mã được WebM) → [] để vẫn gửi được, chỉ thiếu hình sóng */
export async function computeWaveform(blob: Blob, deps: WaveformDeps = browserWaveformDeps): Promise<number[]> {
  try {
    return downsampleWaveform(await deps.decode(blob));
  } catch {
    return [];
  }
}
