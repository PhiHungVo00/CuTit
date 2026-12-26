import { join } from 'node:path';
import { AudioPackSchema } from '@vietlearning/contracts/api';
import type { AuthoringBundle } from '@vietlearning/contracts/course';
import type { Db } from '../../db/client.js';
import type { FileAudioStore } from '../tts/audioStore.js';
import { bundledMediaFiles, IMAGE_FILE_RE, listSafePackNames, readMediaFile } from './mediaFiles.js';
import { latestRelease } from './publish.js';

/** Đọc an toàn một tệp trong `packs/` của thư mục tài nguyên mang sẵn (không theo liên kết trỏ ra ngoài). */
async function readSafePack(dir: string, name: string): Promise<string | null> {
  const data = await readMediaFile(dir, join('packs', name));
  return data ? data.toString('utf8') : null;
}

/** Khóa WAV mang sẵn được xác định bởi các gói âm thanh trên đĩa. */
export async function bundledAudioKeys(audioDir: string): Promise<Set<string>> {
  const keys = new Set<string>();
  for (const name of await listSafePackNames(audioDir)) {
    const text = await readSafePack(audioDir, name);
    if (!text) continue;
    try {
      const pack = AudioPackSchema.safeParse(JSON.parse(text));
      if (pack.success) for (const key of Object.values(pack.data.items)) keys.add(key);
    } catch {
      /* gói hỏng: bỏ qua */
    }
  }
  return keys;
}

async function latestAudioKeys(db: Db): Promise<Set<string>> {
  const keys = new Set<string>();
  const row = await latestRelease(db);
  if (!row) return keys;
  const map = row.audioMap as Record<string, Record<string, string>> | null;
  for (const pack of Object.values(map ?? {})) {
    if (!pack || typeof pack !== 'object') continue;
    for (const key of Object.values(pack)) if (typeof key === 'string') keys.add(key);
  }
  return keys;
}

async function latestMediaFiles(db: Db): Promise<Set<string>> {
  const files = new Set<string>();
  const row = await latestRelease(db);
  if (!row) return files;
  const bundle = row.snapshot as AuthoringBundle | null;
  for (const image of bundle?.media ?? []) {
    if (typeof image.file === 'string' && IMAGE_FILE_RE.test(image.file)) files.add(image.file);
  }
  return files;
}

/** WAV được phép tải công khai: thuộc bản phát hành mới nhất hoặc gói âm thanh mang sẵn trên đĩa. */
export async function publicAudioAllowed(db: Db, store: FileAudioStore, key: string): Promise<boolean> {
  if ((await latestAudioKeys(db)).has(key)) return true;
  return (await bundledAudioKeys(store.dir)).has(key);
}

/** Tranh được phép tải công khai: thuộc bản phát hành mới nhất hoặc gói tranh mang sẵn trên đĩa. */
export async function publicMediaAllowed(db: Db, mediaDir: string, file: string): Promise<boolean> {
  if ((await latestMediaFiles(db)).has(file)) return true;
  return (await bundledMediaFiles(mediaDir)).has(file);
}
