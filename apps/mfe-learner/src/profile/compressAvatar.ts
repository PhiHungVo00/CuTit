/** Ảnh đại diện: cắt vuông giữa ảnh, thu về 256 px, nén WebP (JPEG nếu trình duyệt không xuất được WebP) tới ≤ 36 KB (Gateway nhận tối đa 40 KB). */
const SIZE = 256;
const MAX_BYTES = 36 * 1024;
const MAX_INPUT = 12 * 1024 * 1024;

const toBlob = (c: HTMLCanvasElement, type: string, q: number) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, q));

/** Giới hạn chung cho cả ảnh tự chọn và ảnh dựng trên máy. */
export async function encodeAvatarCanvas(canvas: HTMLCanvasElement, formats = ['image/webp', 'image/jpeg']): Promise<Blob> {
  for (const type of formats) {
    for (const q of [0.85, 0.7, 0.55, 0.4]) {
      const b = await toBlob(canvas, type, q);
      if (!b || b.type !== type) break; // trình duyệt không xuất được định dạng này
      if (b.size <= MAX_BYTES) return b;
    }
  }
  throw new Error('avatar_too_big');
}

export async function compressAvatar(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.size > MAX_INPUT) throw new Error('avatar_input');
  const bmp = await createImageBitmap(file);
  try {
    const side = Math.min(bmp.width, bmp.height);
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const g = c.getContext('2d');
    if (!g) throw new Error('avatar_canvas');
    g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
    return await encodeAvatarCanvas(c);
  } finally {
    bmp.close();
  }
}
