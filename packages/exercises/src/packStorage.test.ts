import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { configureGateway, gatewayBaseUrl } from '@vietlearning/api-client/config';
import { _resetPacks, AUDIO_CACHE, findAudioKey, prefetchPack } from './audio/coursePlayer';
import { MEDIA_CACHE, mediaUrl, prefetchMediaPack } from './media/mediaPacks';

const baseUrl = gatewayBaseUrl();
configureGateway({ baseUrl: 'http://gw.test' });
afterAll(() => configureGateway({ baseUrl }));

const hash = 'a'.repeat(64);
const file = `${hash}.webp`;
const manifest = (items: unknown) => new Response(JSON.stringify({ items }));

function cache() {
  return {
    match: vi.fn(async (_url: string): Promise<Response | undefined> => undefined),
    put: vi.fn(async (_url: string, _copy: Response) => undefined),
    add: vi.fn(async (_url: string) => undefined)
  };
}

afterEach(() => {
  _resetPacks();
  vi.unstubAllGlobals();
});

it('tải đồng thời vẫn tách kho, mã tệp và đường dẫn của âm và tranh', async () => {
  const audio = cache(), media = cache();
  expect(AUDIO_CACHE).toBe('becutit-audio-v1');
  expect(MEDIA_CACHE).toBe('becutit-media-v1');
  const stores = new Map<string, typeof audio>([[AUDIO_CACHE, audio], [MEDIA_CACHE, media]]);
  vi.stubGlobal('caches', { open: async (name: string) => stores.get(name) });
  vi.stubGlobal('fetch', vi.fn(async () => manifest({ ' ca\u0301 ': hash, fish: file })));

  expect(await Promise.all([prefetchPack('u1', 'north'), prefetchMediaPack('u1/a')])).toEqual([1, 1]);
  expect(audio.put).toHaveBeenCalledExactlyOnceWith('http://gw.test/audio/packs/u1-north.json', expect.any(Response));
  expect(media.put).toHaveBeenCalledExactlyOnceWith('http://gw.test/media/packs/u1%2Fa.json', expect.any(Response));
  expect(audio.add).toHaveBeenCalledExactlyOnceWith(`http://gw.test/audio/${hash}.wav`);
  expect(media.add).toHaveBeenCalledExactlyOnceWith(`http://gw.test/media/${file}`);
  expect(findAudioKey('cá', 'north')).toBe(hash);
  expect(findAudioKey('fish', 'north')).toBeUndefined();
  expect(mediaUrl('fish')).toBe(`http://gw.test/media/${file}`);
  expect(mediaUrl(' ca\u0301 ')).toBeUndefined();
});

it('HTTP 404 không phục hồi manifest cũ như khi mất mạng; không ghi danh sách tranh sai', async () => {
  const store = cache();
  vi.stubGlobal('caches', { open: async () => store });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
  expect(await prefetchPack('u2', 'north')).toBe(0);
  expect(await prefetchMediaPack('u2')).toBe(0);
  expect(store.match).not.toHaveBeenCalled();

  vi.stubGlobal('fetch', vi.fn(async () => manifest([file])));
  expect(await prefetchMediaPack('u2')).toBe(0);
  expect(store.put).not.toHaveBeenCalled();
  expect(store.add).not.toHaveBeenCalled();
});

it('lỗi ghi manifest: âm đọc lại kho, tranh vẫn dùng kết quả đã kiểm tra', async () => {
  const store = cache();
  store.put.mockRejectedValue(new Error('full'));
  store.match.mockResolvedValueOnce(manifest({ cũ: hash }));
  vi.stubGlobal('caches', { open: async () => store });
  vi.stubGlobal('fetch', vi.fn(async () => manifest({ mới: hash, ox: file })));
  expect(await prefetchPack('u3', 'north')).toBe(1);
  expect(findAudioKey('cũ', 'north')).toBe(hash);
  expect(findAudioKey('mới', 'north')).toBeUndefined();
  expect(await prefetchMediaPack('u3')).toBe(1);
  expect(mediaUrl('ox')).toBe(`http://gw.test/media/${file}`);
});

it('không mở được Cache Storage: tra được manifest, không báo đã lưu tệp', async () => {
  vi.stubGlobal('caches', { open: vi.fn().mockRejectedValue(new Error('denied')) });
  vi.stubGlobal('fetch', vi.fn(async () => manifest({ bò: hash, cow: file })));
  expect(await prefetchPack('u4', 'north')).toBe(0);
  expect(await prefetchMediaPack('u4')).toBe(0);
  expect(findAudioKey('bò', 'north')).toBe(hash);
  expect(mediaUrl('cow')).toBe(`http://gw.test/media/${file}`);
});
