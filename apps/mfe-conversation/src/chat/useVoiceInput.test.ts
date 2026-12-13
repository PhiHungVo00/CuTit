// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioCaptureBridge } from '@vietlearning/audio-dsp';

const request = vi.fn();
vi.mock('@vietlearning/api-client', () => ({ request: (...a: unknown[]) => request(...a) }));

// Hook nạp lười hai gói này bằng `import()`: nạp sẵn lúc thu thập tệp (không tính giờ), nếu không thì test đầu tiên phải
// biên dịch chúng trong hạn 5 giây và hết giờ khi `pnpm test` chạy song song mọi gói
import '@vietlearning/audio-dsp';
import '@vietlearning/contracts/api';
import { useVoiceInput } from './useVoiceInput';

function fakeBridge(opts: { fail?: string } = {}) {
  const b = {
    cancel: vi.fn(),
    record: vi.fn(async () => {
      if (opts.fail) throw Object.assign(new Error(opts.fail), { code: opts.fail });
    }),
    finish: vi.fn(async () => ({ pcm: new Float32Array(16000), sampleRate: 16000, durationMs: 1000 }))
  };
  return b as unknown as AudioCaptureBridge & typeof b;
}

afterEach(() => {
  request.mockReset();
  vi.useRealTimers();
});

describe('nhập bằng giọng nói', () => {
  it('ghi âm → gửi WAV multipart → trả chữ cho ô nhập (không tự gửi)', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    request.mockResolvedValue({ text: ' Chào cô ', confidence: 0.9, words: [], mock: false });
    const bridge = fakeBridge();
    const onText = vi.fn();
    const { result } = renderHook(() => useVoiceInput(onText, async () => bridge));

    await act(() => result.current.start());
    expect(result.current.status).toBe('recording');
    vi.advanceTimersByTime(1200);
    await act(() => result.current.stop());

    expect(onText).toHaveBeenCalledWith({ text: 'Chào cô', mock: false });
    const [path, opts] = request.mock.calls[0];
    expect(path).toBe('/v1/speech/transcribe');
    const file = (opts.body as FormData).get('audio') as Blob;
    expect(file.type).toBe('audio/wav');
    expect(file.size).toBe(44 + 16000 * 2);
    expect(result.current.status).toBe('idle');
  });

  it('bấm dừng quá sớm => báo "too-short", không gửi', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const bridge = fakeBridge();
    const { result } = renderHook(() => useVoiceInput(vi.fn(), async () => bridge));
    await act(() => result.current.start());
    vi.advanceTimersByTime(100);
    await act(() => result.current.stop());
    expect(result.current.error).toBe('too-short');
    expect(bridge.cancel).toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('tự dừng sau 15 giây', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    request.mockResolvedValue({ text: 'xin chào', confidence: 1, words: [], mock: true });
    const onText = vi.fn();
    const { result } = renderHook(() => useVoiceInput(onText, async () => fakeBridge()));
    await act(() => result.current.start());
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    await vi.waitFor(() => expect(onText).toHaveBeenCalledWith({ text: 'xin chào', mock: true }));
  });

  it('autoStop (gọi thoại): nói rồi ngừng ~1.2 s => tự dừng và gửi; lượt 2 vẫn mở micro được', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    request.mockResolvedValue({ text: 'Xin chào', confidence: 1, words: [], mock: true });
    let level: ((rms: number) => void) | undefined;
    const make = () => {
      const b = fakeBridge();
      b.record.mockImplementation(async (cb?: (rms: number) => void) => {
        level = cb;
      });
      return b;
    };
    const onText = vi.fn();
    const { result } = renderHook(() => useVoiceInput(onText, async () => make(), { autoStop: true }));
    const speak = async (ms: number, rms: number) => {
      for (let t = 0; t < ms; t += 50) {
        vi.advanceTimersByTime(50);
        await act(async () => level?.(rms));
      }
    };
    for (let turn = 1; turn <= 2; turn++) {
      await act(() => result.current.start());
      expect(result.current.status).toBe('recording');
      await speak(400, 0.002);
      await speak(1000, 0.3);
      await speak(1500, 0.002);
      await vi.waitFor(() => expect(onText).toHaveBeenCalledTimes(turn));
      await vi.waitFor(() => expect(result.current.status).toBe('idle'));
    }
  });

  it('autoStop: khung âm thanh tới dồn một cục (máy chậm) vẫn dùng GIỜ ÂM THANH, không dùng giờ lúc nhận => vẫn nhận ra nói rồi ngừng', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    request.mockResolvedValue({ text: 'Xin chào', confidence: 1, words: [], mock: true });
    let level: ((rms: number, audioMs?: number) => void) | undefined;
    const b = fakeBridge();
    b.record.mockImplementation(async (cb?: (rms: number, audioMs?: number) => void) => {
      level = cb;
    });
    const onText = vi.fn();
    const { result } = renderHook(() => useVoiceInput(onText, async () => b, { autoStop: true }));
    await act(() => result.current.start());
    // Toàn bộ 2,9 s âm thanh (0,4 s im, 1 s nói, 1,5 s im) tới trong cùng một lúc: đồng hồ thật không nhúc nhích
    await act(async () => {
      for (let t = 0; t < 2900; t += 50) level?.(t < 400 || t >= 1400 ? 0.002 : 0.3, t);
    });
    await vi.waitFor(() => expect(onText).toHaveBeenCalledTimes(1));
    expect(result.current.error).toBeNull();
  });

  it('autoStop: không nói gì 8 giây => tắt micro, lỗi no-speech, không gửi', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    let level: ((rms: number) => void) | undefined;
    const b = fakeBridge();
    b.record.mockImplementation(async (cb?: (rms: number) => void) => {
      level = cb;
    });
    const { result } = renderHook(() => useVoiceInput(vi.fn(), async () => b, { autoStop: true }));
    await act(() => result.current.start());
    for (let t = 0; t < 8200; t += 50) {
      vi.advanceTimersByTime(50);
      await act(async () => level?.(0.001));
    }
    expect(result.current.error).toBe('no-speech');
    expect(result.current.status).toBe('idle');
    expect(b.cancel).toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('autoStop: micro trả về im lặng tuyệt đối 8 giây HAI lần liền => lần đầu no-speech (có thể đang nghĩ), lần hai silent-mic (lỗi #3 điện thoại thật)', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    let level: ((rms: number) => void) | undefined;
    const b = fakeBridge();
    b.record.mockImplementation(async (cb?: (rms: number) => void) => {
      level = cb;
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { result } = renderHook(() => useVoiceInput(vi.fn(), async () => b, { autoStop: true }));
    const silentRound = async () => {
      await act(() => result.current.start());
      for (let t = 0; t < 8200; t += 50) {
        vi.advanceTimersByTime(50);
        await act(async () => level?.(0));
      }
    };
    await silentRound();
    expect(result.current.error).toBe('no-speech');
    expect(warn).not.toHaveBeenCalled();
    await silentRound();
    expect(result.current.error).toBe('silent-mic');
    expect(result.current.status).toBe('idle');
    expect(b.cancel).toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled(); // để lần thử máy thật thấy trong logcat
    warn.mockRestore();
  });

  it('từ chối quyền micro / không nghe được lời / mất mạng => lỗi tương ứng', async () => {
    const denied = renderHook(() => useVoiceInput(vi.fn(), async () => fakeBridge({ fail: 'permission-denied' })));
    await act(() => denied.result.current.start());
    expect(denied.result.current.error).toBe('permission-denied');
    expect(denied.result.current.status).toBe('idle');

    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    request.mockResolvedValueOnce({ text: '  ', confidence: 0, words: [], mock: false });
    const silent = renderHook(() => useVoiceInput(vi.fn(), async () => fakeBridge()));
    await act(() => silent.result.current.start());
    vi.advanceTimersByTime(1000);
    await act(() => silent.result.current.stop());
    expect(silent.result.current.error).toBe('no-speech');

    request.mockRejectedValueOnce(Object.assign(new Error('x'), { kind: 'offline' }));
    const off = renderHook(() => useVoiceInput(vi.fn(), async () => fakeBridge()));
    await act(() => off.result.current.start());
    vi.advanceTimersByTime(1000);
    await act(() => off.result.current.stop());
    expect(off.result.current.error).toBe('network');

    // hết thời lượng nhận giọng nói hôm nay: báo đúng là hết lượt, không đổ cho micro/nhận dạng
    request.mockRejectedValueOnce(Object.assign(new Error('x'), { kind: 'quota', code: 'quota_exceeded' }));
    const quota = renderHook(() => useVoiceInput(vi.fn(), async () => fakeBridge()));
    await act(() => quota.result.current.start());
    vi.advanceTimersByTime(1000);
    await act(() => quota.result.current.stop());
    expect(quota.result.current.error).toBe('quota');
  });
});
