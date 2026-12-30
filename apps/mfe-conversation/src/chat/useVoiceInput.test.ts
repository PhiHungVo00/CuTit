// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioCaptureBridge } from '@vietlearning/audio-dsp';

const { request, flushConsent } = vi.hoisted(() => ({ request: vi.fn(), flushConsent: vi.fn(async () => true) }));
vi.mock('@vietlearning/api-client', () => ({ request: (...a: unknown[]) => request(...a) }));
vi.mock('@vietlearning/state/sync', () => ({ getSyncEngine: () => ({ flush: flushConsent }) }));

// Hook nạp lười hai gói này bằng `import()`: nạp sẵn lúc thu thập tệp (không tính giờ), nếu không thì test đầu tiên phải
// biên dịch chúng trong hạn 5 giây và hết giờ khi `pnpm test` chạy song song mọi gói
import '@vietlearning/audio-dsp';
import '@vietlearning/contracts/api';
import { learnerStore } from '@vietlearning/state';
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
  flushConsent.mockReset().mockResolvedValue(true);
  learnerStore.getState().revokeConsent('voice');
  vi.useRealTimers();
});

describe('nhập bằng giọng nói', () => {
  it.each([
    { consented: true, expected: '4' },
    { consented: false, expected: null }
  ])('gửi WAV và trả chữ cho ô nhập khi consented=$consented', async ({ consented, expected }) => {
    if (consented) learnerStore.getState().giveConsent('voice');
    else learnerStore.getState().revokeConsent('voice');
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    request.mockResolvedValue({ text: ' Chào cô ', confidence: 0.9, words: [], mock: false });
    const bridge = fakeBridge();
    const onText = vi.fn();
    const { result } = renderHook(() => useVoiceInput(onText, async () => bridge));

    await act(() => result.current.start());
    expect(result.current.status).toBe('recording');
    vi.advanceTimersByTime(1200);
    await act(() => result.current.stop());

    expect(onText).toHaveBeenCalledWith({ text: 'Chào cô' });
    const [path, opts] = request.mock.calls[0];
    expect(path).toBe('/v1/speech/transcribe');
    expect((opts.body as FormData).get('voiceConsent')).toBe(expected);
    expect(flushConsent).toHaveBeenCalledTimes(consented ? 1 : 0);
    const file = (opts.body as FormData).get('audio') as Blob;
    expect(file.type).toBe('audio/wav');
    expect(file.size).toBe(44 + 16000 * 2);
    expect(result.current.status).toBe('idle');
  });

  it('does not upload v4 audio until consent sync succeeds', async () => {
    learnerStore.getState().giveConsent('voice');
    flushConsent.mockResolvedValue(false);
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const { result } = renderHook(() => useVoiceInput(vi.fn(), async () => fakeBridge()));
    await act(() => result.current.start());
    vi.advanceTimersByTime(1000);
    await act(() => result.current.stop());
    expect(request).not.toHaveBeenCalled();
    expect(result.current.error).toBe('network');
  });

  it('flushes and retries one time after Gateway reports voice consent missing', async () => {
    learnerStore.getState().giveConsent('voice');
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    request.mockRejectedValueOnce(Object.assign(new Error('consent required'), { code: 'voice_consent_required' }))
      .mockResolvedValueOnce({ text: ' Xin chào ', confidence: 1, words: [], mock: false });
    const onText = vi.fn();
    const { result } = renderHook(() => useVoiceInput(onText, async () => fakeBridge()));
    await act(() => result.current.start());
    vi.advanceTimersByTime(1000);
    await act(() => result.current.stop());
    expect(flushConsent).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledTimes(2);
    expect(onText).toHaveBeenCalledWith({ text: 'Xin chào' });
  });

  it.each(['Xin chào bạn', '  '])('không điền chữ mẫu từ Gateway cũ (%j); có thể thử lại với kết quả thật', async (text) => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    request.mockResolvedValueOnce({ text, confidence: 0, words: [], mock: true })
      .mockResolvedValueOnce({ text: ' Chào cô ', confidence: 0.9, words: [], mock: false });
    const onText = vi.fn();
    const { result } = renderHook(() => useVoiceInput(onText, async () => fakeBridge()));
    await act(() => result.current.start());
    vi.advanceTimersByTime(1000);
    await act(() => result.current.stop());
    expect(onText).not.toHaveBeenCalled();
    expect(result.current.error).toBe('failed');
    expect(result.current.status).toBe('idle');

    await act(() => result.current.start());
    expect(result.current.error).toBeNull();
    expect(result.current.status).toBe('recording');
    vi.advanceTimersByTime(1000);
    await act(() => result.current.stop());
    expect(onText).toHaveBeenCalledExactlyOnceWith({ text: 'Chào cô' });
    expect(result.current.status).toBe('idle');
  });

  it.each([
    { reason: { kind: 'http', code: 'llm_busy' }, expected: 'failed' },
    { reason: { kind: 'timeout' }, expected: 'network' }
  ])('không gửi chữ khi Gateway lỗi $expected', async ({ reason, expected }) => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    request.mockRejectedValueOnce(Object.assign(new Error('x'), reason));
    const onText = vi.fn();
    const { result } = renderHook(() => useVoiceInput(onText, async () => fakeBridge()));
    await act(() => result.current.start());
    vi.advanceTimersByTime(1000);
    await act(() => result.current.stop());
    expect(onText).not.toHaveBeenCalled();
    expect(result.current.error).toBe(expected);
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
    request.mockResolvedValue({ text: 'xin chào', confidence: 1, words: [], mock: false });
    const onText = vi.fn();
    const { result } = renderHook(() => useVoiceInput(onText, async () => fakeBridge()));
    await act(() => result.current.start());
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    await vi.waitFor(() => expect(onText).toHaveBeenCalledWith({ text: 'xin chào' }));
  });

  it('autoStop (gọi thoại): nói rồi ngừng ~1.2 s => tự dừng và gửi; lượt 2 vẫn mở micro được', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    request.mockResolvedValue({ text: 'Xin chào', confidence: 1, words: [], mock: false });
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
    // Gateway cũ trả chữ mẫu: không được tự gửi lượt giả vào cuộc gọi.
    request.mockResolvedValueOnce({ text: 'Xin chào bạn', confidence: 0, words: [], mock: true });
    await act(() => result.current.start());
    expect(result.current.status).toBe('recording');
    await speak(400, 0.002);
    await speak(1000, 0.3);
    await speak(1500, 0.002);
    await vi.waitFor(() => expect(result.current.status).toBe('idle'));
    expect(result.current.error).toBe('failed');
    expect(onText).not.toHaveBeenCalled();

    for (let turn = 1; turn <= 2; turn++) {
      await act(() => result.current.start());
      expect(result.current.status).toBe('recording');
      await speak(400, 0.002);
      await speak(1000, 0.3);
      await speak(1500, 0.002);
      await vi.waitFor(() => expect(onText).toHaveBeenCalledTimes(turn));
      expect(onText).toHaveBeenLastCalledWith({ text: 'Xin chào' });
      await vi.waitFor(() => expect(result.current.status).toBe('idle'));
      expect(result.current.error).toBeNull();
    }
  });

  it('autoStop: khung âm thanh tới dồn một cục (máy chậm) vẫn dùng GIỜ ÂM THANH, không dùng giờ lúc nhận => vẫn nhận ra nói rồi ngừng', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    request.mockResolvedValue({ text: 'Xin chào', confidence: 1, words: [], mock: false });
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
