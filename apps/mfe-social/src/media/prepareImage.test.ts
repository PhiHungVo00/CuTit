import { afterEach, describe, expect, it, vi } from 'vitest';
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


afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function legacyBrowser({ width = 1600, height = 2400, status = 'load' } = {}) {
  const url = 'blob:cutit-qa-image';
  const create = vi.fn(() => url);
  const revoke = vi.fn();
  const image = {
    naturalWidth: width,
    naturalHeight: height,
    onload: null as (() => void) | null,
    onerror: null as (() => void) | null,
    set src(_url: string) {
      if (status === 'throw') throw new Error('cannot set source');
      queueMicrotask(() => status === 'load' ? this.onload?.() : this.onerror?.());
    },
    removeAttribute: vi.fn()
  };
  vi.stubGlobal('createImageBitmap', undefined);
  vi.stubGlobal('Image', function () { return image; });
  vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
  return { image, url, create, revoke };
}

describe('trình duyệt không có createImageBitmap', () => {
  it('vẽ phần tử ảnh ở kích thước tự nhiên sau khi thu, chỉ trả bản đã vẽ và thu hồi URL', async () => {
    const { image, url, create, revoke } = legacyBrowser();
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, type) => {
      expect(revoke).not.toHaveBeenCalled();
      callback(new Blob(['pixels'], { type }));
    });
    const input = jpegWithExif();
    const output = await prepareImageDetailed(input);
    expect(output).toMatchObject({ width: 853, height: 1280, blob: { type: 'image/webp' } });
    expect(await bytes(output.blob)).toBe('pixels');
    expect(create).toHaveBeenCalledExactlyOnceWith(input);
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(image, 0, 0, 853, 1280);
    expect(revoke).toHaveBeenCalledExactlyOnceWith(url);
    expect(image.removeAttribute).toHaveBeenCalledExactlyOnceWith('src');
    expect(image.onload).toBeNull();
    expect(image.onerror).toBeNull();
  });

  it.each([{ status: 'error' }, { status: 'throw' }, { width: 0 }])('ảnh không đọc được (%o): dọn URL, không gửi ảnh gốc', async (opts) => {
    const { url, revoke, image } = legacyBrowser(opts);
    const encode = vi.fn();
    await expect(prepareImageDetailed(jpegWithExif(), { ...browserImageDeps, encode })).rejects.toMatchObject({ code: 'image_decode' });
    expect(encode).not.toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledExactlyOnceWith(url);
    expect(image.onload).toBeNull();
    expect(image.onerror).toBeNull();
  });

  it('giữ giới hạn 2 MB và vẫn thu hồi URL khi không nén vừa', async () => {
    const { url, revoke } = legacyBrowser();
    const oversized = new Uint8Array(2 * 1024 * 1024 + 1);
    const encode = vi.fn(async (_src, _w, _h, type) => new Blob([oversized], { type }));
    await expect(prepareImageDetailed(jpegWithExif(), { ...browserImageDeps, encode })).rejects.toMatchObject({ code: 'image_too_big' });
    expect(encode).toHaveBeenCalledTimes(10);
    expect(revoke).toHaveBeenCalledExactlyOnceWith(url);
  });

  it('không dùng lối dự phòng khi bitmap có sẵn nhưng từ chối ảnh', async () => {
    const { create } = legacyBrowser();
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('bad file')));
    await expect(prepareImageDetailed(jpegWithExif())).rejects.toMatchObject({ code: 'image_decode' });
    expect(create).not.toHaveBeenCalled();
  });
});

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
