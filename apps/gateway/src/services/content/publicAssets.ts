import { AudioPackSchema } from '@vietlearning/contracts/api';
import { eq, sql } from 'drizzle-orm';
import { schema, type Db } from '../../db/client.js';
import type { FileAudioStore } from '../tts/audioStore.js';
import { readBundledPacks } from './mediaFiles.js';
const { contentAudio, contentReleases } = schema;

/**
 * Mức cho phép phục vụ `/audio/<sha256>.wav`:
 * - `'any'`: có dòng `approved`/`superseded`, hoặc nằm trong `audioMap` bản phát hành / gói mang sẵn (được đọc cả blob và kho TTS).
 * - `'store'`: không có dòng quản trị và không nằm trong bản phát hành / gói mang sẵn (chỉ đọc kho TTS, không đọc blob).
 * - `false`: có dòng quản trị nhưng tất cả đều chưa duyệt và không thuộc bản phát hành / gói mang sẵn.
 */
export async function publicAudioAllowed(db: Db, store: FileAudioStore, key: string): Promise<'any' | 'store' | false> {
  const rows = await db.select({ status: contentAudio.status }).from(contentAudio)
    .where(eq(contentAudio.sha256, key));
  if (rows.some(({ status }) => status === 'approved' || status === 'superseded')) return 'any';

  const [release] = await db.select({ version: contentReleases.version }).from(contentReleases)
    .where(sql`jsonb_path_exists(${contentReleases.audioMap}, '$.*.* ? (@ == $key)',
      jsonb_build_object('key', ${key}::text))`).limit(1);
  if (release) return 'any';
  for await (const data of readBundledPacks(store.dir)) {
    const pack = AudioPackSchema.safeParse(data);
    if (pack.success && Object.values(pack.data.items).includes(key)) return 'any';
  }
  return rows.length ? false : 'store';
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
