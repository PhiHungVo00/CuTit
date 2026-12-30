import type { Db } from '../../db/client.js';
import type { BlobStore } from '../blob/BlobStore.js';
import { loadLatestIntoProcess, publish } from './publish.js';
import { seedFromBundled } from './seed.js';

/**
 * Nạp ban đầu + phát hành bản số 1 (dùng cho lệnh `content:seed` và, ở NODE_ENV=development, lúc khởi động khi DB trống).
 * DB đã có nội dung thì không làm gì thêm.
 */
export async function seedAndPublish(
  db: Db,
  blob: BlobStore,
  opts: { audioDir?: string; now?: Date } = {}
): Promise<{ skipped: boolean; entries: number; audio: number; version: number | null; excluded: number }> {
  const now = opts.now ?? new Date();
  const seeded = await seedFromBundled(db, { now, blob, audioDir: opts.audioDir });
  if (seeded.skipped) return { ...seeded, version: null, excluded: 0 };
  const out = await publish(db, blob, { actorUserId: null, now });
  if (!out.ok) throw new Error(`Phát hành bản đầu bị chặn: ${JSON.stringify('errors' in out ? out.errors.slice(0, 5) : out)}`);
  return { ...seeded, version: out.version, excluded: out.excluded.length };
}

/** Khởi động Gateway: tự nạp+phát hành khi dev và DB trống, rồi nạp bản mới nhất vào tiến trình. */
export async function startupContent(
  db: Db,
  blob: BlobStore,
  opts: { autoSeed: boolean; audioDir?: string }
): Promise<number | null> {
  if (opts.autoSeed) await seedAndPublish(db, blob, { audioDir: opts.audioDir });
  return loadLatestIntoProcess(db);
}
