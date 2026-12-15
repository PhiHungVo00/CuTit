import { describe, it, expect } from 'vitest';
import { placeTourTip, spotlightBox } from './tourGeometry';

describe('khung sáng dựa trên nút thực', () => {
  it('chỉ mở lỗ nơi nút còn trong viewport, gồm lề sáng', () => {
    expect(spotlightBox({ x: 1, y: 488, width: 60, height: 62 }, { x: 0, y: 0, width: 320, height: 542 }))
      .toEqual({ x: 0, y: 483, width: 66, height: 59 });
    expect(spotlightBox({ x: 0, y: 700, width: 55, height: 44 }, { x: 0, y: 0, width: 320, height: 542 })).toBeNull();
  });
  it('nút tab sát đáy ở 320px: đặt tooltip ngay phía trên, không đè lên vùng rọi', () => {
    const p = placeTourTip({ x: 0, y: 0, width: 320, height: 542 }, { x: 190, y: 484, width: 66, height: 58 }, { width: 330, height: 180 });
    expect(p).toEqual({ x: 10, y: 292, width: 300, height: 180 });
  });
  it('giữ phần mô tả trong viewport phóng to và tự cuộn khi màn hình thấp', () => {
    const v = { x: 42, y: 72, width: 288, height: 254 };
    const p = placeTourTip(v, { x: 80, y: 187, width: 60, height: 55 }, { width: 330, height: 260 });
    expect(p.x).toBe(52);
    expect(p.x + p.width).toBe(320);
    expect(p.y).toBeGreaterThanOrEqual(82);
    expect(p.y + p.height).toBeLessThanOrEqual(316);
    expect(p.height).toBeLessThan(260);
  });
  it('chọn đặt bên cạnh trên desktop nếu trên/dưới không đủ', () => {
    const p = placeTourTip({ x: 0, y: 0, width: 1280, height: 700 }, { x: 40, y: 180, width: 200, height: 300 }, { width: 330, height: 230 });
    expect(p.x).toBe(252);
    expect(p.width).toBe(330);
  });
});
