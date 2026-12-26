import { AudioPackSchema } from '@vietlearning/contracts/api';
import { eq, sql } from 'drizzle-orm';
import { schema, type Db } from '../../db/client.js';
import type { FileAudioStore } from '../tts/audioStore.js';
import { readBundledPacks } from './mediaFiles.js';
const { contentAudio, contentReleases } = schema;

/** WAV của cache TTS không có dòng quản trị. Chỉ tra gói khi mọi dòng đều chưa được duyệt. */
export async function publicAudioAllowed(db: Db, store: FileAudioStore, key: string): Promise<boolean> {
  const rows = await db.select({ status: contentAudio.status }).from(contentAudio)
    .where(eq(contentAudio.sha256, key));
  if (!rows.length || rows.some(({ status }) => status === 'approved' || status === 'superseded')) return true;

  const [release] = await db.select({ version: contentReleases.version }).from(contentReleases)
    .where(sql`jsonb_path_exists(${contentReleases.audioMap}, '$.*.* ? (@ == $key)',
      jsonb_build_object('key', ${key}::text))`).limit(1);
  if (release) return true;
  for await (const data of readBundledPacks(store.dir)) {
    const pack = AudioPackSchema.safeParse(data);
    if (pack.success && Object.values(pack.data.items).includes(key)) return true;
  }
  return false;
}

/** Máy học có thể còn giữ gói của bất kỳ bản phát hành nào. */
export async function publicMediaAllowed(db: Db, mediaDir: string, file: string): Promise<boolean> {
  const [release] = await db.select({ version: contentReleases.version }).from(contentReleases)
    .where(sql`${contentReleases.snapshot} @> ${JSON.stringify({ media: [{ file }] })}::jsonb`).limit(1);
  if (release) return true;
  for await (const pack of readBundledPacks(mediaDir)) {
    if (!pack || typeof pack !== 'object' || !('items' in pack)) continue;
    if (pack.items && typeof pack.items === 'object' && Object.values(pack.items).includes(file)) return true;
  }
  return false;
}
