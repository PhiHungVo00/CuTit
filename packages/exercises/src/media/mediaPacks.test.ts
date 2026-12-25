import { afterEach, expect, it, vi } from 'vitest';
import { MEDIA_CACHE, mediaUrl, prefetchMediaPack } from './mediaPacks';

vi.mock('@vietlearning/api-client/config', () => ({ gatewayBaseUrl: () => 'http://gw.test' }));

const fileName = `${'a'.repeat(64)}.svg`;
const fileUrl = `http://gw.test/media/${fileName}`;

afterEach(() => vi.unstubAllGlobals());

it('lưu manifest và tranh, bỏ tên tệp nằm ngoài định dạng của gói', async () => {
  const manifest = new Response(JSON.stringify({ items: { m1: fileName, m2: '../bad.svg' } }));
  const cache = { put: vi.fn().mockResolvedValue(undefined), match: vi.fn().mockResolvedValue(undefined), add: vi.fn().mockResolvedValue(undefined) };
  const open = vi.fn().mockResolvedValue(cache);
  vi.stubGlobal('caches', { open });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(manifest));

  expect(await prefetchMediaPack('u0a')).toBe(1);
  expect(open).toHaveBeenCalledWith(MEDIA_CACHE);
  expect(cache.put).toHaveBeenCalledWith('http://gw.test/media/packs/u0a.json', expect.any(Response));
  expect(cache.add).toHaveBeenCalledExactlyOnceWith(fileUrl);
  expect(mediaUrl('m1')).toBe(fileUrl);
  expect(mediaUrl('m2')).toBeUndefined();
});

it('dùng gói đã lưu khi ngoại tuyến và trả 0 khi chưa có gói', async () => {
  const manifestUrl = 'http://gw.test/media/packs/u0b.json';
  const cache = {
    put: vi.fn().mockResolvedValue(undefined),
    match: vi.fn((url: string) => {
      if (url === manifestUrl) return new Response(JSON.stringify({ items: { m3: fileName } }));
      if (url === fileUrl) return new Response('svg');
      return undefined;
    }),
    add: vi.fn()
  };
  vi.stubGlobal('caches', { open: async () => cache });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));

  expect(await prefetchMediaPack('u0b')).toBe(1);
  expect(mediaUrl('m3')).toBe(fileUrl);
  expect(cache.add).not.toHaveBeenCalled();
  expect(await prefetchMediaPack('u0e')).toBe(0);
  expect(mediaUrl('m4')).toBeUndefined();
});
