/**
 * Nạp nội dung viết tay vào DB và phát hành bản số 1. Chạy:
 *   pnpm --filter @vietlearning/gateway content:seed
 * Dùng DATABASE_URL (hoặc PGlite ở .data) và BLOB_DIR như Gateway. DB đã có nội dung thì không làm gì.
 */
import { loadConfig } from '../src/config.js';
import { createDbProvider } from '../src/db/client.js';
import { redactDbErrorText } from '../src/lib/dbErrorRedact.js';
import { createBlobStore } from '../src/services/blob/index.js';
import { seedAndPublish } from '../src/services/content/bootstrap.js';

const config = loadConfig(process.env);
const provider = createDbProvider(config);
try {
  const r = await seedAndPublish(await provider.get(), createBlobStore(config), { audioDir: config.TTS_AUDIO_DIR });
  console.log(r.skipped ? 'DB đã có nội dung, bỏ qua.' : `Đã nạp ${r.entries} mục, ${r.audio} âm thanh; phát hành bản ${r.version} (loại ${r.excluded}).`);
} catch (err) {
  console.error('Lỗi:', redactDbErrorText(err));
  process.exitCode = 1;
} finally {
  await provider.close();
}
