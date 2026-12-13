/**
 * Chuẩn bị ảnh trước khi gửi (Dự án 4, Task 9): vẽ lại lên canvas rồi mã hóa WebP.
 * Vẽ lại = byte đầu ra do trình duyệt sinh từ điểm ảnh, nên EXIF/GPS của tệp gốc KHÔNG bao giờ đi theo.
 * Cạnh dài ≤ 1280 (khớp CHAT_LIMITS.imageMaxEdge), tệp ≤ 2 MB (khớp CHAT_LIMITS.imageBytes; Gateway kiểm lại).
 */
export const IMAGE_MAX_EDGE = 1280;
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const QUALITIES = [0.85, 0.7, 0.55, 0.4, 0.3];

export interface Decoded {
  width: number;
  height: number;
  close?: () => void;
}
export interface ImageDeps {
  decode(file: Blob): Promise<Decoded>;
  /** Vẽ `src` ở cỡ w×h rồi mã hóa; null nếu không mã hóa được */
  encode(src: Decoded, w: number, h: number, type: string, quality: number): Promise<Blob | null>;
}

export class ImageError extends Error {
  constructor(public code: 'image_decode' | 'image_too_big') {
    super(code);
  }
}

export function scaleToFit(w: number, h: number, maxEdge: number): { width: number; height: number } {
  const longest = Math.max(w, h);
  if (longest <= maxEdge) return { width: w, height: h };
  const k = maxEdge / longest;
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

type DecodeStep = (file: Blob) => Promise<Decoded>;

/** Giải mã bằng thẻ <img>: WebView vẽ được gì thì đọc được nấy (một số máy `createImageBitmap` từ chối ảnh camera) */
const viaImgElement: DecodeStep = (file) =>
  new Promise((resolve, reject) => {
    if (typeof Image === 'undefined' || typeof URL?.createObjectURL !== 'function') return reject(new Error('no image element'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    // Một số WebView treo không báo gì với ảnh rất lớn: hết 15 giây coi là lỗi để người dùng thấy báo lỗi thay vì chờ mãi
    const timer = setTimeout(() => {
      URL.revokeObjectURL(url);
      reject(new Error('img decode timeout'));
    }, 15_000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(Object.assign(img, { width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) }) as unknown as Decoded);
    };
    img.onerror = () => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      reject(new Error('img decode'));
    };
    img.src = url;
  });

/**
 * Các cách giải mã lần lượt (lỗi #9 thử điện thoại thật: chọn ảnh xong mà không có yêu cầu tải lên nào). Cách đầu giữ đúng
 * hướng ảnh chụp dọc (`imageOrientation: from-image`); WebView cũ không nhận tùy chọn đó hoặc từ chối ảnh thì thử tiếp.
 */
export const DECODE_STEPS: readonly DecodeStep[] = [
  (file) => createImageBitmap(file, { imageOrientation: 'from-image' }),
  (file) => createImageBitmap(file),
  viaImgElement
];

export async function decodeImage(file: Blob, steps: readonly DecodeStep[] = DECODE_STEPS): Promise<Decoded> {
  let last: unknown = new Error('image_decode');
  for (const step of steps) {
    try {
      const d = await step(file);
      if (d.width > 0 && d.height > 0) return d;
      d.close?.();
      last = new Error('empty image');
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/** Bộ giải mã/mã hóa thật (trình duyệt). */
export const browserImageDeps: ImageDeps = {
  decode: (file) => decodeImage(file),
  async encode(src, w, h, type, quality) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(src as unknown as CanvasImageSource, 0, 0, w, h);
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
  }
};

export async function prepareImageDetailed(file: Blob, deps: ImageDeps = browserImageDeps): Promise<{ blob: Blob; width: number; height: number }> {
  let src: Decoded;
  try {
    src = await deps.decode(file);
  } catch {
    throw new ImageError('image_decode');
  }
  try {
    const { width, height } = scaleToFit(src.width, src.height, IMAGE_MAX_EDGE);
    for (const type of ['image/webp', 'image/jpeg']) {
      for (const q of QUALITIES) {
        const blob = await deps.encode(src, width, height, type, q);
        // Trình duyệt không hỗ trợ WebP sẽ trả PNG: thử JPEG thay vì gửi PNG nặng
        if (!blob || blob.type !== type) break;
        if (blob.size <= IMAGE_MAX_BYTES) return { blob, width, height };
      }
    }
    throw new ImageError('image_too_big');
  } finally {
    src.close?.();
  }
}

export async function prepareImage(file: Blob, deps?: ImageDeps): Promise<Blob> {
  return (await prepareImageDetailed(file, deps)).blob;
}
