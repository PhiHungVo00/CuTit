import { describe, expect, it } from 'vitest';
import { CONTENT_CACHE, createStore } from './store';
import { syncContent } from './sync';
import { fakeCaches, fakeGateway, makeFixture, type Fixture } from './testKit';

const deps = (caches: ReturnType<typeof fakeCaches>, gw: ReturnType<typeof fakeGateway>) => ({ baseUrl: 'http://gw', fetch: gw.fetch, now: () => 0, caches });
const packCalls = (gw: ReturnType<typeof fakeGateway>) => gw.calls.filter((u) => u.includes('/packs/'));

describe('syncContent', () => {
  it('cache đã có 2 trong 3 băm giống ⇒ chỉ tải 1 gói', async () => {
    const caches = fakeCaches();
    let fx: Fixture | null = makeFixture(1, { a: { word: 'w1' }, b: { word: 'w2' }, c: { word: 'w3' } });
    const gw = fakeGateway(() => fx);
    expect(await syncContent(deps(caches, gw))).toBe('downloaded');
    expect(packCalls(gw)).toHaveLength(4); // 3 unit + dùng chung
    fx = makeFixture(2, { a: { word: 'w1' }, b: { word: 'w2' }, c: { word: 'w3-moi' } });
    const gw2 = fakeGateway(() => fx);
    expect(await syncContent(deps(caches, gw2))).toBe('downloaded');
    expect(packCalls(gw2)).toHaveLength(1);
    expect((await createStore(caches).readManifest())?.version).toBe(2);
  });

  it('gói tải về sai băm ⇒ failed, manifest cũ còn nguyên', async () => {
    const caches = fakeCaches();
    const fx1 = makeFixture(1, { a: { word: 'w1' } });
    expect(await syncContent(deps(caches, fakeGateway(() => fx1)))).toBe('downloaded');
    const fx2 = makeFixture(2, { a: { word: 'w9' } });
    expect(await syncContent(deps(caches, fakeGateway(() => fx2, { corrupt: true })))).toBe('failed');
    expect((await createStore(caches).readManifest())?.version).toBe(1);
  });

  it('offline (fetch ném lỗi) ⇒ failed, không ném', async () => {
    const caches = fakeCaches();
    expect(await syncContent(deps(caches, fakeGateway(() => null)))).toBe('failed');
    expect(await createStore(caches).readManifest()).toBeNull();
  });

  it('304 ⇒ unchanged, không tải gói nào', async () => {
    const caches = fakeCaches();
    const fx = makeFixture(1, { a: { word: 'w1' } });
    await syncContent(deps(caches, fakeGateway(() => fx)));
    const gw = fakeGateway(() => fx);
    expect(await syncContent(deps(caches, gw))).toBe('unchanged');
    expect(packCalls(gw)).toHaveLength(0);
  });

  it('điểm cần soi 5: manifest mới chỉ đổi version ⇒ unchanged về gói, không fetch gói, vẫn ghi version mới', async () => {
    const caches = fakeCaches();
    const fx1 = makeFixture(1, { a: { word: 'w1' } });
    await syncContent(deps(caches, fakeGateway(() => fx1)));
    const fx2: Fixture = { packs: fx1.packs, manifest: { ...fx1.manifest, version: 2 } };
    const gw = fakeGateway(() => fx2);
    expect(await syncContent(deps(caches, gw))).toBe('unchanged');
    expect(packCalls(gw)).toHaveLength(0);
    expect((await createStore(caches).readManifest())?.version).toBe(2);
  });

  it('xóa gói không còn manifest nào trỏ tới; manifest chỉ ghi khi đủ gói', async () => {
    const caches = fakeCaches();
    await syncContent(deps(caches, fakeGateway(() => makeFixture(1, { a: { word: 'w1' } }))));
    const before = caches.stores.get(CONTENT_CACHE)!.size; // manifest + 1 unit + shared
    await syncContent(deps(caches, fakeGateway(() => makeFixture(2, { a: { word: 'w2' } }))));
    expect(caches.stores.get(CONTENT_CACHE)!.size).toBe(before);
    // một gói 404 giữa chừng ⇒ failed và manifest vẫn là bản 2
    const fx3 = makeFixture(3, { a: { word: 'w3' } });
    const hash = fx3.manifest.units.a.hash;
    fx3.packs.delete(hash);
    expect(await syncContent(deps(caches, fakeGateway(() => fx3)))).toBe('failed');
    expect((await createStore(caches).readManifest())?.version).toBe(2);
  });

  it('manifest hỏng ⇒ failed', async () => {
    const caches = fakeCaches();
    const f = (async () => new Response('{"version":"x"}')) as unknown as typeof fetch;
    expect(await syncContent({ baseUrl: 'http://gw', fetch: f, now: () => 0, caches })).toBe('failed');
  });
});
