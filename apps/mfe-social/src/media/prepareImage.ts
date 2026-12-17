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
  image?: HTMLImageElement;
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

/** Chỉ WebView thiếu ImageBitmap đi qua phần tử ảnh với URL cục bộ, không đọc qua mạng. */
function decodeWithImage(file: Blob): Promise<Decoded> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    const clearListeners = () => {
      image.onload = null;
      image.onerror = null;
    };
    const close = () => {
      clearListeners();
      URL.revokeObjectURL(url);
      image.removeAttribute('src');
    };
    const fail = () => {
      close();
      reject(new ImageError('image_decode'));
    };
    image.onload = () => {
      const { naturalWidth: width, naturalHeight: height } = image;
      if (!width || !height) return fail();
      clearListeners();
      // Giữ nguồn tới khi canvas đã vẽ/mã hóa xong; prepareImageDetailed luôn gọi close.
      resolve({ width, height, image, close });
    };
    image.onerror = fail;
    try {
      image.src = url;
    } catch {
      fail();
    }
  });
}

/** Bộ giải mã/mã hóa thật (trình duyệt). `imageOrientation: from-image` để ảnh chụp dọc không bị xoay sau khi mất EXIF. */
export const browserImageDeps: ImageDeps = {
  decode: (file) => typeof createImageBitmap === 'function'
    ? createImageBitmap(file, { imageOrientation: 'from-image' })
    : decodeWithImage(file),
  async encode(src, w, h, type, quality) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(src.image ?? (src as unknown as CanvasImageSource), 0, 0, w, h);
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
