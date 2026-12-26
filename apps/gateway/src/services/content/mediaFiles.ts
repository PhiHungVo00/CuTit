import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { BUNDLED } from '@vietlearning/content';
import type { BlobStore } from '../blob/BlobStore.js';

export const IMAGE_FILE_RE = /^[a-f0-9]{64}\.(svg|webp)$/;

/** Đường dẫn thật của `name` nằm trong `dir` (chặn traversal và liên kết trỏ ra ngoài). */
async function insideDir(dir: string, name: string): Promise<string | null> {
  try {
    const root = await realpath(dir);
    const file = await realpath(join(root, name));
    const fromRoot = relative(root, file);
    if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) return null;
    return file;
  } catch {
    return null;
  }
}

export async function readMediaFile(dir: string, name: string): Promise<Buffer | null> {
  const file = await insideDir(dir, name);
  if (!file) return null;
  try {
    return await readFile(file);
  } catch {
    return null;
  }
}

async function hasMediaFile(dir: string, name: string): Promise<boolean> {
  const file = await insideDir(dir, name);
  if (!file) return false;
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** Danh sách tệp `*.json` trong `dir/packs`, trả rỗng nếu `packs` không tồn tại hoặc là liên kết trỏ ra ngoài `dir`. */
async function listSafePackNames(dir: string): Promise<string[]> {
  const packsDir = await insideDir(dir, 'packs');
  if (!packsDir) return [];
  try {
    return (await readdir(packsDir)).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
}

/** Đọc lần lượt để dừng ngay khi tìm thấy tệp trong gói âm thanh hoặc tranh. */
export async function* readBundledPacks(dir: string): AsyncGenerator<unknown> {
  for (const name of await listSafePackNames(dir)) {
    const data = await readMediaFile(dir, join('packs', name));
    if (!data) continue;
    try {
      yield JSON.parse(data.toString('utf8'));
    } catch {
      /* Bỏ qua gói hỏng. */
    }
  }
}

const BUNDLED_MEDIA_FILES = new Set(BUNDLED.media.map((item) => item.file).filter((file): file is string => typeof file === 'string'));

/** Tệp tranh có thật trong kho tệp, thư mục tranh mang sẵn hoặc danh mục tranh gốc (dùng khi lưu và khi phát hành). */
export async function mediaFileExists(
  blob: Pick<BlobStore, 'exists'>, mediaDir: string | undefined, file: string
): Promise<boolean> {
  if (!IMAGE_FILE_RE.test(file)) return false;
  if (await blob.exists(`content/media/${file}`)) return true;
  if (BUNDLED_MEDIA_FILES.has(file)) return true;
  return mediaDir ? hasMediaFile(mediaDir, file) : false;
}
