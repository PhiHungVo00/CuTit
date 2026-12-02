import { describe, expect, it } from 'vitest';
import { qualityPolicy } from './qualityPolicy';

describe('qualityPolicy (spec 7.2)', () => {
  it('2 người: video 360p·24 ≤ 600 kbps, thoại 32 kbps', () => {
    expect(qualityPolicy(2, 'video')).toMatchObject({ height: 360, fps: 24, maxBitrate: 600_000, cameraOffByDefault: false });
    expect(qualityPolicy(2, 'audio').maxBitrate).toBe(32_000);
  });
  it('3–4 người: video 240p·15 ≤ 250 kbps, thoại 24 kbps', () => {
    for (const n of [3, 4]) {
      expect(qualityPolicy(n, 'video')).toMatchObject({ height: 240, fps: 15, maxBitrate: 250_000, cameraOffByDefault: false });
      expect(qualityPolicy(n, 'audio').maxBitrate).toBe(24_000);
    }
  });
  it('5–6 người: camera tắt sẵn, bật được ở 160p·10 ≤ 120 kbps, thoại 16–24 kbps', () => {
    for (const n of [5, 6]) {
      expect(qualityPolicy(n, 'video')).toMatchObject({ height: 160, fps: 10, maxBitrate: 120_000, cameraOffByDefault: true });
      const a = qualityPolicy(n, 'audio').maxBitrate;
      expect(a).toBeGreaterThanOrEqual(16_000);
      expect(a).toBeLessThanOrEqual(24_000);
    }
  });
  it('số lạ được kẹp về khoảng 2–6', () => {
    expect(qualityPolicy(1, 'video').height).toBe(360);
    expect(qualityPolicy(9, 'video').height).toBe(160);
  });
});
