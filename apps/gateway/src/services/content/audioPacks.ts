import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { eq } from 'drizzle-orm';
import { getContentSource, isIntroUnit, packDialect, setContentSource, speakableTexts, type ContentBundle } from '@vietlearning/content';
import { AudioPackSchema, DialectSchema, type AudioPack } from '@vietlearning/contracts/api';
import { schema } from '../../db/client.js';
import type { Tx } from '../admin/audit.js';
import type { BlobStore } from '../blob/BlobStore.js';
import { PACK_FILE_RE } from '../tts/audioStore.js';

export type AudioMap = Record<string, AudioPack['items']>;

export async function buildAudioMap(tx: Tx, bundle: ContentBundle): Promise<AudioMap> {
  const t = schema.contentAudio;
  const rows = await tx.select({ text: t.text, dialect: t.dialect, key: t.sha256 }).from(t).where(eq(t.status, 'approved'));
  if (!rows.length) return {};

  const approved = new Map(rows.map(({ text, dialect, key }) => [JSON.stringify([dialect, text]), key]));
  const previous = getContentSource();
  // These lookups are synchronous. Restore the live source before yielding to another request.
  setContentSource(bundle);
  try {
    const map: AudioMap = {};
    for (const unit of bundle.course.units) {
      for (const dialect of DialectSchema.options) {
        if (packDialect(unit, dialect) !== dialect) continue;
        const entries = speakableTexts(unit.id, dialect).flatMap((text) => {
          const key = approved.get(JSON.stringify([dialect, text]))
            ?? (isIntroUnit(unit) && dialect !== 'north' ? approved.get(JSON.stringify(['north', text])) : undefined);
          return key ? [[text, key] as const] : [];
        });
        if (entries.length) map[`${unit.id}-${dialect}`] = Object.fromEntries(entries);
      }
    }
    return map;
  } finally {
    setContentSource(previous);
  }
}

function packBody(name: string, items: AudioPack['items']) {
  const split = name.lastIndexOf('-');
  return Buffer.from(JSON.stringify(AudioPackSchema.parse({
    version: 1, pack: name.slice(0, split), dialect: name.slice(split + 1),
    model: 'content', voice: 'reviewed', items,
  })));
}

/** C?p nh?t ???ng d?n c?ng khai. X?a g?i ?m thanh ?? b? ?? d?ng l?i g?i d?ng s?n. */
export async function writeReleasePacks(
  blob: BlobStore,
  media: ReadonlyMap<string, Buffer | null>,
  next: AudioMap,
  previous: AudioMap,
): Promise<void> {
  const packs = new Map(media);
  for (const name of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    const file = `${name}.json`;
    if (!PACK_FILE_RE.test(file)) throw new Error(`Invalid release audio pack: ${file}`);
    packs.set(`content/audio/packs/${file}`, Object.hasOwn(next, name) ? packBody(name, next[name]) : null);
  }
  const restore = new Map<string, Buffer | null>();
  const put = (key: string, data: Buffer) =>
    blob.put(key, Readable.from([data]), { contentType: 'application/json', maxBytes: data.length });
  try {
    for (const [key, data] of packs) {
      const object = await blob.get(key);
      const old = object ? await buffer(object.stream) : null;
      if (data && old?.equals(data) || !data && !old) continue;
      restore.set(key, old);
      if (data) await put(key, data);
      else await blob.delete(key);
    }
  } catch (error) {
    const restored = await Promise.allSettled([...restore].map(([key, old]) => old ? put(key, old) : blob.delete(key)));
    const failures = restored.flatMap((result) => result.status === 'rejected' ? [result.reason] : []);
    if (failures.length) throw new AggregateError([error, ...failures], 'Failed to restore media and audio packs after publication failure');
    throw error;
  }
}
