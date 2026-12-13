import { afterEach, describe, expect, it, vi } from 'vitest';
import { isAudioBusy } from '@vietlearning/shared/audio/focus';
import { startRingtone } from './ringtone';

/** Lỗi #7 thử điện thoại thật: có cuộc gọi đến khi app đang mở mà không có tiếng chuông. */
function fakeCtx() {
  const oscs: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[] = [];
  const ctx = {
    currentTime: 0,
    state: 'running',
    destination: {},
    resume: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    createGain: () => ({ gain: { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect: vi.fn(() => ({})) }),
    createOscillator: () => {
      const o = { frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      oscs.push(o);
      return o;
    }
  };
  return { ctx, oscs };
}

afterEach(() => vi.useRealTimers());

describe('chuông cuộc gọi đến', () => {
  it('đổ chuông lặp lại, rung, hạ nhạc nền; tắt thì dừng hẳn và đóng âm thanh', () => {
    vi.useFakeTimers();
    const { ctx, oscs } = fakeCtx();
    const vibrate = vi.fn();
    const stop = startRingtone({ createContext: () => ctx as never, vibrate });
    expect(oscs.length).toBeGreaterThan(0);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(isAudioBusy()).toBe(true);
    const first = oscs.length;
    vi.advanceTimersByTime(3_000);
    expect(oscs.length).toBeGreaterThan(first);
    expect(vibrate).toHaveBeenCalledTimes(2);
    stop();
    const after = oscs.length;
    vi.advanceTimersByTime(9_000);
    expect(oscs.length).toBe(after);
    expect(ctx.close).toHaveBeenCalled();
    expect(vibrate).toHaveBeenLastCalledWith(0);
    expect(isAudioBusy()).toBe(false);
    stop(); // gọi lặp vô hại
  });

  it('máy không phát được âm thanh thì vẫn rung, không ném lỗi', () => {
    const vibrate = vi.fn();
    const stop = startRingtone({ createContext: () => null, vibrate });
    expect(vibrate).toHaveBeenCalled();
    stop();
  });
});
