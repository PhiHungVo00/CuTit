import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { BUNDLED } from '@vietlearning/content';
import type { BlobStore } from '../blob/BlobStore.js';

export const IMAGE_FILE_RE = /^[a-f0-9]{64}\.(svg|webp)$/;

function isBelow(root: string, file: string): boolean {
  const fromRoot = relative(root, file);
  return fromRoot !== '' && fromRoot !== '..' && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot);
}

/** Đường dẫn thật của `name` nằm trong `dir` (chặn traversal và liên kết trỏ ra ngoài). */
async function insideDir(dir: string, name: string): Promise<string | null> {
  try {
    const root = await realpath(dir);
    if (isAbsolute(name)) return null;
    const candidate = resolve(root, name);
    // Kiểm tra trước khi phân giải để không tra cứu đường dẫn nằm ngoài thư mục.
    if (!isBelow(root, candidate)) return null;
    const file = await realpath(candidate);
    // Vẫn kiểm tra đường dẫn thật để chặn liên kết trỏ ra ngoài.
    return isBelow(root, file) ? file : null;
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

interface CachedPackEntry {
  path: string;
  stamp: string;
  parsed: boolean;
  data: unknown;
}

interface CachedPackDir {
  packsDir: string;
  entries: Map<string, CachedPackEntry>;
  values: unknown[];
}

const packDirCache = new Map<string, CachedPackDir>();

/** Đọc và nhớ gói `dir/packs/*.json` theo thư mục; vẫn kiểm tra đường dẫn/liên kết, danh sách tệp và dấu thời gian/kích thước mỗi lần gọi. */
export async function readCachedBundledPacks(dir: string): Promise<readonly unknown[]> {
  const packsDir = await insideDir(dir, 'packs');
  if (!packsDir) {
    packDirCache.delete(dir);
    return [];
  }
  let names: string[];
  try {
    names = (await readdir(packsDir)).filter((name) => name.endsWith('.json'));
  } catch {
    packDirCache.delete(dir);
    return [];
  }
  if (!names.length) {
    packDirCache.delete(dir);
    return [];
  }
  const prev = packDirCache.get(dir);
  const prevEntries = prev?.packsDir === packsDir ? prev.entries : undefined;
  const next = new Map<string, CachedPackEntry>();
  let changed = !prevEntries;

  for (const name of names) {
    const file = await insideDir(dir, join('packs', name));
    if (!file) continue;
    let stamp: string;
    try {
      const info = await stat(file, { bigint: true });
      if (!info.isFile()) continue;
      stamp = `${info.mtimeNs}:${info.size}:${info.ctimeNs}`;
    } catch {
      continue;
    }
    const cached = prevEntries?.get(name);
    if (cached && cached.path === file && cached.stamp === stamp) {
      next.set(name, cached);
      continue;
    }
    changed = true;
    try {
      next.set(name, {
        path: file,
        stamp,
        parsed: true,
        data: JSON.parse((await readFile(file)).toString('utf8')),
      });
    } catch {
      /* Bỏ qua gói hỏng nhưng nhớ dấu thời gian để không parse lặp lại khi tệp chưa đổi. */
      next.set(name, { path: file, stamp, parsed: false, data: undefined });
    }
  }

  if (!next.size) {
    packDirCache.delete(dir);
    return [];
  }
  if (!changed && prev && prevEntries && next.size === prevEntries.size) return prev.values;
  const values = [...next.values()].filter((entry) => entry.parsed).map((entry) => entry.data);
  packDirCache.set(dir, { packsDir, entries: next, values });
  return values;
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
