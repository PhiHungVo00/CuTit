import { describe, expect, it } from 'vitest';
import { computeWaveform, downsampleWaveform } from './waveform';

describe('waveform', () => {
  it('lấy mẫu biên độ ≤ 64 số nguyên 0–255', () => {
    const s = new Float32Array(48000).map((_, i) => Math.sin(i / 50) * (i / 48000));
    const w = downsampleWaveform(s, 64);
    expect(w).toHaveLength(64);
    expect(w.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)).toBe(true);
    expect(w[63]!).toBeGreaterThan(w[2]!); // to dần
  });
  it('ít mẫu hơn số cột → ít cột hơn; rỗng → []', () => {
    expect(downsampleWaveform(new Float32Array(10), 64).length).toBeLessThanOrEqual(10);
    expect(downsampleWaveform(new Float32Array(0), 64)).toEqual([]);
  });
  it('computeWaveform: giải mã lỗi → [] (không ném)', async () => {
    expect(await computeWaveform(new Blob(['x']), { decode: async () => Promise.reject(new Error('x')) })).toEqual([]);
  });
  it('computeWaveform dùng bộ giải mã được cấp', async () => {
    const w = await computeWaveform(new Blob(['x']), { decode: async () => new Float32Array(640).fill(0.5) });
    expect(w).toHaveLength(64);
  });
});
