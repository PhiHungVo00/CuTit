import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const speak = vi.fn(async () => undefined);
vi.mock('@vietlearning/native', () => ({ getDeviceSpeech: () => ({ speak, stop: async () => undefined }) }));
vi.mock('@vietlearning/api-client/config', () => ({ gatewayBaseUrl: () => 'http://gw.test' }));

import { isAudioBusy } from '@vietlearning/shared/audio/focus';
import { _resetPacks, findAudioKey, playIntroPicture, playText, prefetchPack, SLOW_RATE, stopPlayback } from './coursePlayer';

const KEY = 'a'.repeat(64);

/** Cache Storage giả trong RAM */
function fakeCaches() {
  const store = new Map<string, Response>();
  const cache = {
    put: vi.fn(async (url: string, res: Response) => void store.set(url, res)),
    match: vi.fn(async (url: string) => store.get(url)?.clone()),
    add: vi.fn(async (url: string) => void store.set(url, new Response(new Blob(['RIFF'])))),
  };
  vi.stubGlobal('caches', { open: async () => cache });
  return { store, cache };
}

beforeEach(() => {
  _resetPacks();
  speak.mockClear();
  // All requests use local synthetic manifest fixtures, never a real Gateway.
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
});
afterEach(() => vi.unstubAllGlobals());

describe('coursePlayer', () => {
  it('tải gói: lưu manifest + tệp vào Cache Storage, bỏ khóa không hợp lệ', async () => {
    const { store } = fakeCaches();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: { 'Xin chào': KEY, xấu: '../../x' } }))));
    expect(await prefetchPack('u1', 'south')).toBe(1);
    expect(store.has('http://gw.test/audio/packs/u1-south.json')).toBe(true);
    expect(store.has(`http://gw.test/audio/${KEY}.wav`)).toBe(true);
    expect(findAudioKey('Xin chào', 'south')).toBe(KEY);
    expect(findAudioKey('Xin chào', 'north')).toBeUndefined();
    expect(findAudioKey('xấu', 'south')).toBeUndefined();
  });

  it('mất mạng: đọc manifest đã lưu; không có gì => 0, không ném lỗi', async () => {
    const { store } = fakeCaches();
    store.set('http://gw.test/audio/packs/u1-south.json', new Response(JSON.stringify({ items: { 'cảm ơn': KEY } })));
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    await prefetchPack('u1', 'south');
    expect(findAudioKey('cảm ơn', 'south')).toBe(KEY);
    _resetPacks();
    fakeCaches();
    expect(await prefetchPack('u2', 'north')).toBe(0);
  });

  it.each([false, true])('exact common WAV precedes generic device voice (strict: %s)', async (exact) => {
    fakeCaches();
    const fetchPack = vi.fn(async (url: string) => url.endsWith('chung-south.json')
      ? Response.json({ items: { 'Xin chào': KEY } })
      : Response.json({ items: { 'Xin chào': 'b'.repeat(64) } }));
    vi.stubGlobal('fetch', fetchPack);
    const played: string[] = [];
    class A {
      playbackRate = 1;
      preservesPitch = false;
      onended: (() => void) | null = null;
      constructor(url: string) { played.push(url); }
      play() { queueMicrotask(() => this.onended?.()); return Promise.resolve(); }
      pause() {}
    }
    vi.stubGlobal('Audio', A);
    expect(await playText('Xin chào', 'south', { exact })).toBe(true);
    expect(fetchPack.mock.calls.map(([url]) => url)).toEqual(['http://gw.test/audio/packs/chung-south.json']);
    expect(played).toEqual([`http://gw.test/audio/${KEY}.wav`]);
    expect(speak).not.toHaveBeenCalled();
  });

  it.each(['missing', 'playback-error'] as const)('a labeled South sample is unavailable (%s), never North or device TTS', async (mode) => {
    fakeCaches();
    const fetchPack = vi.fn(async (url: string) => url.endsWith('chung-south.json')
      ? Response.json({ items: mode === 'missing' ? {} : { 'Xin chào': KEY } })
      : Response.json({ items: { 'Xin chào': 'b'.repeat(64) } }));
    vi.stubGlobal('fetch', fetchPack);
    const played: string[] = [];
    class A {
      constructor(url: string) { played.push(url); }
      play() { return Promise.reject(new Error('WAV unavailable')); }
      pause() {}
    }
    vi.stubGlobal('Audio', A);
    expect(await playText('Xin chào', 'south', { exact: true })).toBe(false);
    expect(fetchPack.mock.calls.map(([url]) => url)).toEqual(['http://gw.test/audio/packs/chung-south.json']);
    expect(played).toEqual(mode === 'missing' ? [] : [`http://gw.test/audio/${KEY}.wav`]);
    expect(speak).not.toHaveBeenCalled();
    expect(isAudioBusy()).toBe(false);
  });

  it('cancels strict common playback while its manifest is loading', async () => {
    fakeCaches();
    let finish!: (r: Response) => void;
    const fetchPack = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
    vi.stubGlobal('fetch', fetchPack);
    const audio = vi.fn();
    vi.stubGlobal('Audio', audio);
    const turn = new AbortController();
    const pending = playText('Xin chào', 'south', { exact: true, signal: turn.signal });
    await vi.waitFor(() => expect(fetchPack).toHaveBeenCalled());
    turn.abort();
    finish(Response.json({ items: { 'Xin chào': KEY } }));
    expect(await pending).toBe(false);
    expect(audio).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
  });

  it('chưa có tệp dựng sẵn => đọc bằng TTS của máy', async () => {
    fakeCaches();
    await playText('câu chưa có', 'south');
    expect(speak).toHaveBeenCalledWith('câu chưa có', expect.anything());
  });

  it('đọc chậm (🐢): TTS của máy giảm tốc 0.75 lần', async () => {
    fakeCaches();
    await playText('câu chưa có', 'south', { slow: true });
    const rate = (speak.mock.calls[0] as unknown as [string, { rate: number }])[1].rate;
    expect(rate).toBeCloseTo(0.85 * SLOW_RATE);
  });

  it('báo khi không có tệp dựng sẵn và giọng máy không phát được', async () => {
    speak.mockRejectedValueOnce(new Error('no-vietnamese-voice'));
    expect(await playText('cân', 'north')).toBe(false);
  });

  it('đọc chậm (🐢): tệp dựng sẵn phát playbackRate 0.75, giữ cao độ', async () => {
    fakeCaches();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: { 'Xin chào': KEY } }))));
    await prefetchPack('u1', 'north');
    const made: { playbackRate: number; preservesPitch: boolean }[] = [];
    class FakeAudio {
      playbackRate = 1;
      preservesPitch = false;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        made.push(this);
      }
      play() {
        setTimeout(() => this.onended?.(), 0);
        return Promise.resolve();
      }
      pause() {}
    }
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
    await playText('Xin chào', 'north', { slow: true });
    await playText('Xin chào', 'north');
    expect(made.map((a) => [a.playbackRate, a.preservesPitch])).toEqual([
      [SLOW_RATE, true],
      [1, true]
    ]);
    expect(speak).not.toHaveBeenCalled();
  });
});

describe('coursePlayer báo điều phối âm thanh (nhạc nền phải dừng)', () => {
  async function ready() {
    fakeCaches();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: { 'Xin chào': KEY } }))));
    await prefetchPack('u1', 'north');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
  }
  const fakeAudio = (end: 'ended' | 'error' | 'never') => {
    const seenBusy: boolean[] = [];
    class A {
      playbackRate = 1;
      preservesPitch = false;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      play() {
        seenBusy.push(isAudioBusy());
        if (end === 'ended') setTimeout(() => this.onended?.(), 0);
        if (end === 'error') setTimeout(() => this.onerror?.(), 0);
        return Promise.resolve();
      }
      pause() {}
    }
    vi.stubGlobal('Audio', A);
    return seenBusy;
  };

  it('hủy khi tệp truyện còn tải thì không phát tệp hoặc TTS', async () => {
    await ready();
    let finishCache!: (response: Response) => void;
    const match = vi.fn(() => new Promise<Response>((resolve) => { finishCache = resolve; }));
    vi.stubGlobal('caches', { open: async () => ({ match }) });
    const seen = fakeAudio('ended');
    const controller = new AbortController();
    const playback = playText('Xin chào', 'north', { signal: controller.signal });
    await vi.waitFor(() => expect(match).toHaveBeenCalled());
    controller.abort();
    finishCache(new Response('test bytes'));
    await playback;
    expect(seen).toEqual([]);
    expect(speak).not.toHaveBeenCalled();
  });

  it('nghe thay tranh: không mượn tệp cùng từ ở gói khác, không lùi về TTS', async () => {
    await ready();
    const seen = fakeAudio('ended');
    expect(await playIntroPicture('Xin chào', new AbortController().signal)).toBe(false);
    expect(seen).toEqual([]);
    expect(speak).not.toHaveBeenCalled();
  });

  it.each(['central', 'south'] as const)('nghe thay tranh: dùng gói đúng miền %s, không mượn gói Bắc', async (dialect) => {
    const other = dialect === 'central' ? 'south' : 'central';
    fakeCaches();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith(`u0a-${dialect}.json`)) return Response.json({ items: { 'bò': KEY } });
      if (url.endsWith(`u0c-${dialect}.json`)) return Response.json({ items: { 'cá': KEY } });
      if (url.endsWith(`u0a-${other}.json`)) return Response.json({ items: { 'bà': KEY } });
      return new Response(null, { status: 404 });
    }));
    await prefetchPack('u0a', dialect);
    await prefetchPack('u0c', dialect);
    vi.stubGlobal('crypto', { subtle: { digest: vi.fn(async () => new Uint8Array(32).fill(0xaa).buffer) } });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:cue', revokeObjectURL: () => undefined }));
    const seen = fakeAudio('ended');
    expect(await playIntroPicture('bò', new AbortController().signal, dialect)).toBe(true);
    expect(await playIntroPicture('cá', new AbortController().signal, dialect)).toBe(true);
    expect(await playIntroPicture('bò', new AbortController().signal, other)).toBe(false);
    expect(seen).toEqual([true, true]);
  });

  it.each([
    ['missing', 'u0a'], ['corrupt', 'u0a'], ['error', 'u0a'], ['ended', 'u0a'],
    ['cancelled', 'u0a'], ['interrupted', 'u0a'], ['ended', 'u0c'],
  ] as const)(
    'nghe thay tranh: kiểm đúng tệp trước khi phát (%s, %s)', async (mode, unit) => {
      const { store } = fakeCaches();
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: { 'cá': KEY } }))));
      await prefetchPack(unit, 'north');
      const url = `http://gw.test/audio/${KEY}.wav`;
      if (mode === 'missing') store.delete(url);
      else store.set(url, new Response('test bytes'));
      const digest = vi.fn(async () => new Uint8Array(32).fill(mode === 'corrupt' ? 0xbb : 0xaa).buffer);
      vi.stubGlobal('crypto', { subtle: { digest } });
      vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:cue', revokeObjectURL: () => undefined }));
      const seen = fakeAudio(mode === 'interrupted' ? 'never' : mode === 'error' ? 'error' : 'ended');
      const controller = new AbortController();
      if (mode === 'cancelled') controller.abort();
      const result = playIntroPicture('cá', controller.signal);
      if (mode === 'interrupted') {
        await vi.waitFor(() => expect(isAudioBusy()).toBe(true));
        controller.abort();
      }
      expect(await result).toBe(mode === 'ended');
      if (mode === 'corrupt') expect(digest).toHaveBeenCalledWith('SHA-256', expect.anything());
      expect(seen).toEqual(['ended', 'error', 'interrupted'].includes(mode) ? [true] : []);
      expect(speak).not.toHaveBeenCalled();
      expect(isAudioBusy()).toBe(false);
    });

  it('nghe thay tranh: phát gói u0d miền Nam, không phát khi chọn miền khác', async () => {
    fakeCaches();
    const fetchPack = vi.fn(async () => Response.json({ items: { 'mèo': KEY } }));
    vi.stubGlobal('fetch', fetchPack);
    await prefetchPack('u0d', 'south');
    const digest = vi.fn(async () => new Uint8Array(32).fill(0xaa).buffer);
    vi.stubGlobal('crypto', { subtle: { digest } });
    vi.stubGlobal('URL', Object.assign(class extends URL {}, {
      createObjectURL: () => 'blob:cue',
      revokeObjectURL: () => undefined,
    }));
    const seen = fakeAudio('ended');

    expect(await playIntroPicture('mèo', new AbortController().signal, 'south')).toBe(true);
    expect(await playIntroPicture('mèo', new AbortController().signal, 'north')).toBe(false);
    expect(await playIntroPicture('mèo', new AbortController().signal, 'central')).toBe(false);
    expect(seen).toEqual([true]);
    expect(digest).toHaveBeenCalledTimes(1);
    expect(fetchPack).toHaveBeenCalledTimes(1);
    expect(speak).not.toHaveBeenCalled();
  });

  it('tệp dựng sẵn: bận khi đang phát, hết bận khi phát xong', async () => {
    await ready();
    const seen = fakeAudio('ended');
    await playText('Xin chào', 'north');
    expect(seen).toEqual([true]);
    expect(isAudioBusy()).toBe(false);
  });

  it('tệp lỗi giữa chừng => hết bận (rơi về TTS của máy)', async () => {
    await ready();
    fakeAudio('error');
    await playText('Xin chào', 'north');
    expect(isAudioBusy()).toBe(false);
  });

  it('stopPlayback() khi đang phát => hết bận', async () => {
    await ready();
    fakeAudio('never');
    void playText('Xin chào', 'north');
    await new Promise((r) => setTimeout(r, 30));
    expect(isAudioBusy()).toBe(true);
    stopPlayback();
    expect(isAudioBusy()).toBe(false);
  });
});
