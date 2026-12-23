import { describe, expect, it } from 'vitest';
import { SilenceDetector, type SilenceEvent } from './silenceDetector';

/** Đẩy mức âm `rms` mỗi 50 ms trong `ms`, trả sự kiện khác 'none' đầu tiên (kèm thời điểm) */
function feed(d: SilenceDetector, start: number, ms: number, rms: number) {
  for (let t = start; t < start + ms; t += 50) {
    const e = d.push(rms, t);
    if (e !== 'none') return { e, t };
  }
  return { e: 'none' as const, t: start + ms };
}

/** Đẩy mức theo khối 128 mẫu ở `sampleRate`, mức tại thời điểm `elapsed` do `levelAt` quyết định */
function feedBlocks(
  d: SilenceDetector,
  sampleRate: number,
  totalMs: number,
  levelAt: (elapsedMs: number, block: number) => number,
  startMs = 0,
): { e: SilenceEvent; t: number; stoppedAt: number } {
  const blockMs = (128 / sampleRate) * 1000;
  let block = 0;
  for (let elapsed = 0; elapsed < totalMs; elapsed += blockMs, block++) {
    const e = d.push(levelAt(elapsed, block), startMs + elapsed);
    if (e !== 'none') return { e, t: startMs + elapsed, stoppedAt: elapsed };
  }
  return { e: 'none', t: startMs + totalMs, stoppedAt: totalMs };
}

const RATES = [48_000, 16_000];

describe('SilenceDetector — phát hiện người học ngừng nói', () => {
  it('im lặng hoàn toàn => no-speech ở 8 giây (không treo micro)', () => {
    const r = feed(new SilenceDetector(), 0, 10_000, 0.001);
    expect(r.e).toBe('no-speech');
    expect(r.t).toBeGreaterThanOrEqual(8000);
    expect(r.t).toBeLessThan(8100);
  });

  it('nói 1 giây rồi im 1.2 giây => end', () => {
    const d = new SilenceDetector();
    feed(d, 0, 400, 0.002); // nền ồn
    expect(feed(d, 400, 1000, 0.2).e).toBe('none');
    const r = feed(d, 1400, 3000, 0.002);
    expect(r.e).toBe('end');
    expect(r.t).toBeGreaterThanOrEqual(1350 + 1200);
    expect(r.t).toBeLessThan(1400 + 1300);
  });

  it('ngừng ngắn giữa câu (< 1.2 s) không cắt lời', () => {
    const d = new SilenceDetector();
    feed(d, 0, 1000, 0.2);
    expect(feed(d, 1000, 700, 0.002).e).toBe('none');
    expect(feed(d, 1700, 800, 0.2).e).toBe('none');
  });

  it('ồn/nói liên tục => cắt ở 15 giây (max)', () => {
    const r = feed(new SilenceDetector(), 0, 20_000, 0.3);
    expect(r.e).toBe('max');
    expect(r.t).toBeGreaterThanOrEqual(15_000);
  });

  it('nền ồn đều (quạt, xe) không bị tính là lời nói; tiếng nói to hơn nền mới tính', () => {
    const d = new SilenceDetector();
    // nền 0.03 (trên ngưỡng tối thiểu 0.015) nhưng đều => sau 8 s vẫn là no-speech
    expect(feed(d, 0, 9000, 0.03).e).toBe('no-speech');
  });

  it('tiếng “cạch” rất ngắn (< 120 ms có tiếng) không tính là bắt đầu nói', () => {
    const d = new SilenceDetector();
    feed(d, 0, 400, 0.002);
    feed(d, 400, 60, 0.4);
    expect(feed(d, 550, 2000, 0.002).e).toBe('none');
  });

  it.each(RATES)('khối 128 mẫu ở %i Hz: khối tụt ngưỡng xen kẽ vẫn nhận lời nói => end', (rate) => {
    const d = new SilenceDetector();
    const r = feedBlocks(d, rate, 4000, (elapsed, block) => {
      if (elapsed < 400) return 0.001;
      if (elapsed < 1000) return block % 5 === 0 ? 0.002 : 0.2;
      return 0.001;
    });
    expect(r.e).toBe('end');
    expect(d.speaking).toBe(true);
  });

  it.each(RATES)('khối 128 mẫu ở %i Hz: câu ngắn 160 ms mức nhỏ 0.03 trên nền 0.001 => end khoảng 1,2 s sau khi ngừng', (rate) => {
    const d = new SilenceDetector();
    const r = feedBlocks(d, rate, 4000, (elapsed) => {
      if (elapsed < 500) return 0.001;
      if (elapsed < 660) return 0.03;
      return 0.001;
    });
    expect(r.e).toBe('end');
    const afterStop = r.t - 660;
    expect(afterStop).toBeGreaterThan(1100);
    expect(afterStop).toBeLessThan(1400);
  });

  it.each(RATES)('khối 128 mẫu ở %i Hz: câu nhỏ nhiều âm tiết 100 ms cách 120 ms => end', (rate) => {
    const d = new SilenceDetector();
    const r = feedBlocks(d, rate, 4500, (elapsed) => {
      if (elapsed < 400) return 0.001;
      const phase = (elapsed - 400) % 220;
      return phase < 100 && elapsed < 400 + 220 * 4 ? 0.03 : 0.001;
    });
    expect(r.e).toBe('end');
    expect(d.speaking).toBe(true);
  });

  it.each(RATES)('khối 128 mẫu ở %i Hz: nói ngay từ mẫu đầu tiên, không có khoảng im trước => end', (rate) => {
    const d = new SilenceDetector();
    const r = feedBlocks(d, rate, 3500, (elapsed) => (elapsed < 500 ? 0.2 : 0.001));
    expect(r.e).toBe('end');
    expect(d.speaking).toBe(true);
  });

  it.each(RATES)('khối 128 mẫu ở %i Hz: gõ phím xung 20 ms mức 0.3 mỗi 150 ms => no-speech', (rate) => {
    const d = new SilenceDetector();
    const r = feedBlocks(d, rate, 9000, (elapsed) => (elapsed % 150 < 20 ? 0.3 : 0.001));
    expect(r.e).toBe('no-speech');
    expect(r.t).toBeGreaterThanOrEqual(7900);
    expect(r.t).toBeLessThan(8200);
    expect(d.speaking).toBe(false);
  });

  it.each(RATES)('khối 128 mẫu ở %i Hz: im rồi nền ồn đều 0.03 từ giây thứ 1 => end trước 8 s', (rate) => {
    // Chủ ý: đã nhận nhầm là nói thì thà kết thúc sớm gửi câu còn hơn bỏ câu thật.
    const r = feedBlocks(new SilenceDetector(), rate, 9000, (elapsed) => (elapsed < 1000 ? 0.001 : 0.03));
    expect(r.e).toBe('end');
    expect(r.t).toBeLessThan(8000);
  });

  it.each(RATES)('khối 128 mẫu ở %i Hz: nói to trên nền ồn đều 0.02 rồi ngừng, nền vẫn còn => end', (rate) => {
    const d = new SilenceDetector();
    const r = feedBlocks(d, rate, 5000, (elapsed) => {
      if (elapsed >= 500 && elapsed < 1500) return 0.2;
      return 0.02;
    });
    expect(r.e).toBe('end');
    expect(d.speaking).toBe(true);
  });

  it.each([0, 40, 60])('khối 128 mẫu 48 kHz: nói 0.2, nói nhỏ 0.05 dài có chỗ tụt %i ms => end sau 4300 ms', (dipMs) => {
    const r = feedBlocks(new SilenceDetector(), 48_000, 8000, (elapsed) => {
      if (elapsed < 300) return 0.001;
      if (elapsed < 1300) return 0.2;
      if (elapsed < 4300) {
        const phase = (elapsed - 1300) % 300;
        return dipMs > 0 && phase < dipMs ? 0.002 : 0.05;
      }
      return 0.001;
    });
    expect(r.e).toBe('end');
    expect(r.t).toBeGreaterThan(4300);
  });

  it('khối 128 mẫu 48 kHz: 9 s mức 0.03 có chỗ tụt 60 ms mỗi 300 ms => end sau 9500 ms', () => {
    const r = feedBlocks(new SilenceDetector(), 48_000, 12_000, (elapsed) => {
      if (elapsed < 500) return 0.001;
      if (elapsed < 9500) return (elapsed - 500) % 300 < 60 ? 0.002 : 0.03;
      return 0.001;
    });
    expect(r.e).toBe('end');
    expect(r.t).toBeGreaterThan(9500);
  });

  it('khối 128 mẫu 48 kHz: 9 s mức 0.03 đều tuyệt đối rồi im => end, không phải no-speech', () => {
    const r = feedBlocks(new SilenceDetector(), 48_000, 12_000, (elapsed) => {
      if (elapsed < 500) return 0.001;
      if (elapsed < 9500) return 0.03;
      return 0.001;
    });
    expect(r.e).toBe('end');
  });

  it('khối 128 mẫu 48 kHz: nói 1 s mức 0.03 rồi nền đều 0.02 kéo dài => end trước 8000 ms', () => {
    const d = new SilenceDetector();
    const r = feedBlocks(d, 48_000, 9000, (elapsed) => {
      if (elapsed < 300) return 0.001;
      if (elapsed < 1300) return 0.03;
      return 0.02;
    });
    expect(r.e).toBe('end');
    expect(r.t).toBeLessThan(8000);
    expect(d.speaking).toBe(true);
  });

  it('khối 128 mẫu 48 kHz: nghỉ 600 ms rồi các xung 40 ms mức 0.2 mỗi 120 ms => end sau 3500 ms', () => {
    const r = feedBlocks(new SilenceDetector(), 48_000, 6500, (elapsed) => {
      if (elapsed < 500) return 0.001;
      if (elapsed < 1500) return 0.2;
      if (elapsed < 2100) return 0.001;
      if (elapsed < 3500) return (elapsed - 2100) % 120 < 40 ? 0.2 : 0.001;
      return 0.001;
    });
    expect(r.e).toBe('end');
    expect(r.t).toBeGreaterThan(3500);
  });

  it('khối 128 mẫu 48 kHz: nói 1 s rồi gõ phím 20 ms mức 0.3 mỗi 150 ms mãi => max ở 15000 ms', () => {
    const r = feedBlocks(new SilenceDetector(), 48_000, 20_000, (elapsed) => {
      if (elapsed < 1000) return 0.2;
      return (elapsed - 1000) % 150 < 20 ? 0.3 : 0.001;
    });
    expect(r.e).toBe('max');
    expect(r.t).toBeGreaterThanOrEqual(15_000);
    expect(r.t).toBeLessThan(15_100);
  });
});
