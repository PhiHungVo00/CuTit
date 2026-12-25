import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUNDLED, findMedia, findSyllable, findWord, getContentSource, setContentSource } from '@vietlearning/content';
import { bootContent } from './boot';
import { CONTENT_CACHE, hasStoredContent } from './cacheKeys';
import { createStore } from './store';
import { syncContent } from './sync';
import { fakeCaches, fakeGateway, makeFixture } from './testKit';

afterEach(() => {
  setContentSource(BUNDLED);
  vi.useRealTimers();
});

describe('bootContent', () => {
  it('chỉ yêu cầu nạp chunk boot khi bộ nhớ có manifest', async () => {
    const match = vi.fn<CacheStorage['match']>().mockResolvedValueOnce(undefined).mockResolvedValueOnce(new Response('{}'));
    expect(await hasStoredContent({ match })).toBe(false);
    expect(await hasStoredContent({ match })).toBe(true);
    expect(match).toHaveBeenCalledWith('https://content.becutit.invalid/manifest.json', { cacheName: CONTENT_CACHE });
  });

  it('cache trống (offline lần đầu) ⇒ dùng bản mang sẵn, trả false', async () => {
    expect(await bootContent(fakeCaches())).toBe(false);
    expect(getContentSource()).toBe(BUNDLED);
    expect(getContentSource().course.units.map(({ id }) => id)).toEqual(['u0a', 'u0b', 'u0c', 'u0d', 'u0e', 'u0f', 'u0g', 'u1', 'u2', 'u3']);
    expect(findSyllable('y6')?.image).toBe('m3');
    expect(findMedia('m3')).toMatchObject({ reviewed: true, file: expect.stringMatching(/^[0-9a-f]{64}\.webp$/) });
  });

  it('có bản đã tải ⇒ nạp lúc khởi động', async () => {
    const caches = fakeCaches();
    const fx = makeFixture(1, { a: { word: 'zw1' }, b: { word: 'zw2' } });
    await syncContent({ baseUrl: 'http://gw', fetch: fakeGateway(() => fx).fetch, now: () => 0, caches });
    expect(await bootContent(caches)).toBe(true);
    expect(findWord('zw1')?.id).toBe('zw1');
  });

  it('thiếu một gói trong cache ⇒ coi như chưa có, dùng bản mang sẵn', async () => {
    const caches = fakeCaches();
    const fx = makeFixture(1, { a: { word: 'zw1' } });
    await syncContent({ baseUrl: 'http://gw', fetch: fakeGateway(() => fx).fetch, now: () => 0, caches });
    const store = createStore(caches);
    await store.prune(new Set()); // xóa hết gói, còn manifest
    expect(await bootContent(caches)).toBe(false);
    expect(getContentSource()).toBe(BUNDLED);
  });

  it('cache chậm: main.tsx chỉ chờ 800 ms (Promise.race với đồng hồ giả)', async () => {
    vi.useFakeTimers();
    const never = { open: () => new Promise(() => undefined) } as unknown as CacheStorage;
    const race = Promise.race([bootContent(never), new Promise((r) => setTimeout(() => r('timeout'), 800))]);
    await vi.advanceTimersByTimeAsync(800);
    expect(await race).toBe('timeout');
    expect(getContentSource()).toBe(BUNDLED);
  });
});
