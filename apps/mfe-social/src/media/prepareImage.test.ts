import { describe, expect, it, vi } from 'vitest';
import { browserImageDeps, prepareImageDetailed, scaleToFit, type ImageDeps } from './prepareImage';

/** Ảnh JPEG giả có khối EXIF + GPS ở đầu tệp */
const jpegWithExif = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe1]), 'Exif\0\0GPSLatitude=10.77;GPSLongitude=106.69', new Uint8Array([0xff, 0xd9])], { type: 'image/jpeg' });
const bytes = (b: Blob) =>
  new Promise<string>((res) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.readAsBinaryString(b);
  });

const deps = (w: number, h: number, sizeFor: (q: number) => number = () => 1000) => {
  const encode = vi.fn(async (_d: unknown, ow: number, oh: number, type: string, q: number) => new Blob([new Uint8Array(Math.max(sizeFor(q), 32)), `pixels ${ow}x${oh}`], { type }));
  const d: ImageDeps = { decode: async () => ({ width: w, height: h }), encode };
  return { d, encode };
};

describe('scaleToFit', () => {
  it('không phóng to, giữ tỉ lệ, cạnh dài ≤ 1280', () => {
    expect(scaleToFit(4000, 3000, 1280)).toEqual({ width: 1280, height: 960 });
    expect(scaleToFit(3000, 4000, 1280)).toEqual({ width: 960, height: 1280 });
    expect(scaleToFit(800, 600, 1280)).toEqual({ width: 800, height: 600 });
  });
});

describe('prepareImage', () => {
  it('bộ giải mã trình duyệt đóng bitmap đúng một lần sau khi mã hóa', async () => {
    const bitmap = { width: 192, height: 192, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
    try {
      const encode = vi.fn(async () => new Blob(['pixels'], { type: 'image/webp' }));
      await expect(prepareImageDetailed(jpegWithExif(), { ...browserImageDeps, encode })).resolves.toMatchObject({ width: 192, height: 192 });
      expect(encode.mock.calls).toHaveLength(1);
      expect(bitmap.close).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('ra image/webp, KHÔNG còn Exif/GPS (đọc lại byte đầu ra)', async () => {
    const input = jpegWithExif();
    expect(await bytes(input)).toContain('Exif');
    const r = await prepareImageDetailed(input, deps(1000, 800).d);
    expect(r.blob.type).toBe('image/webp');
    const out = await bytes(r.blob);
    expect(out).not.toContain('Exif');
    expect(out).not.toContain('GPS');
  });

  it('4000×3000 → cạnh dài 1280', async () => {
    const { d, encode } = deps(4000, 3000);
    const r = await prepareImageDetailed(jpegWithExif(), d);
    expect([r.width, r.height]).toEqual([1280, 960]);
    expect(encode.mock.calls[0]!.slice(1, 3)).toEqual([1280, 960]);
  });

  it('quá 2 MB thì giảm chất lượng dần cho tới khi vừa', async () => {
    const { d, encode } = deps(1280, 960, (q) => (q > 0.6 ? 3 * 1024 * 1024 : 1_000_000));
    const r = await prepareImageDetailed(jpegWithExif(), d);
    expect(r.blob.size).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(encode.mock.calls.length).toBeGreaterThan(1);
  });

  it('trình duyệt không mã hóa được WebP (trả PNG) → dùng JPEG', async () => {
    const d: ImageDeps = {
      decode: async () => ({ width: 100, height: 100 }),
      encode: async (_d, _w, _h, type) => new Blob(['x'], { type: type === 'image/webp' ? 'image/png' : type })
    };
    expect((await prepareImageDetailed(jpegWithExif(), d)).blob.type).toBe('image/jpeg');
  });

  it('không đọc được ảnh → ném lỗi image_decode', async () => {
    const d: ImageDeps = { decode: async () => Promise.reject(new Error('bad')), encode: async () => null };
    await expect(prepareImageDetailed(jpegWithExif(), d)).rejects.toMatchObject({ code: 'image_decode' });
  });
});
