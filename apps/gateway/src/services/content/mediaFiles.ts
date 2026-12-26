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

export async function hasMediaFile(dir: string, name: string): Promise<boolean> {
  const file = await insideDir(dir, name);
  if (!file) return false;
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** Danh sách tệp `*.json` trong `dir/packs`, trả rỗng nếu `packs` không tồn tại hoặc là liên kết trỏ ra ngoài `dir`. */
export async function listSafePackNames(dir: string): Promise<string[]> {
  const packsDir = await insideDir(dir, 'packs');
  if (!packsDir) return [];
  try {
    return (await readdir(packsDir)).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
}

/** Tệp tranh mang sẵn được xác định: được gói `packs/*.json` trên đĩa trỏ tới (bỏ qua gói hỏng hoặc thư mục trỏ ra ngoài). */
export async function bundledMediaFiles(dir: string): Promise<Set<string>> {
  const files = new Set<string>();
  for (const name of await listSafePackNames(dir)) {
    const data = await readMediaFile(dir, join('packs', name));
    if (!data) continue;
    try {
      const parsed = JSON.parse(data.toString('utf8')) as { items?: Record<string, unknown> };
      if (!parsed || typeof parsed.items !== 'object' || parsed.items === null) continue;
      for (const file of Object.values(parsed.items)) {
        if (typeof file === 'string' && IMAGE_FILE_RE.test(file)) files.add(file);
      }
    } catch {
      /* gói hỏng: bỏ qua */
    }
  }
  return files;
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
