/**
 * Nạp nội dung viết tay vào DB và phát hành bản số 1. Chạy:
 *   pnpm --filter @vietlearning/gateway content:seed
 * Nạp riêng nội dung người học (nhập vai, văn hóa, xưng hô, phương ngữ, trang app) thành nháp:
 *   pnpm --filter @vietlearning/gateway content:seed:learner
 * Dùng DATABASE_URL (hoặc PGlite ở .data) và BLOB_DIR như Gateway. DB đã có nội dung thì không làm gì.
 */
import { loadConfig } from '../src/config.js';
import { createDbProvider } from '../src/db/client.js';
import { redactDbErrorText } from '../src/lib/dbErrorRedact.js';
import { redactDbErrorText } from '../src/lib/dbErrorRedact.js';
import { createBlobStore } from '../src/services/blob/index.js';
import { seedAndPublish } from '../src/services/content/bootstrap.js';
import { seedLearnerContent } from '../src/services/content/seed.js';

const config = loadConfig(process.env);
const provider = createDbProvider(config);
try {
  const db = await provider.get();
  if (process.argv.includes('--learner-content')) {
    console.log(`Đã nạp ${await seedLearnerContent(db)} mục nội dung người học vào kho nháp.`);
  } else {
    const r = await seedAndPublish(db, createBlobStore(config), { audioDir: config.TTS_AUDIO_DIR });
    console.log(r.skipped ? 'DB đã có nội dung, bỏ qua.' : `Đã nạp ${r.entries} mục, ${r.audio} âm thanh; phát hành bản ${r.version} (loại ${r.excluded}).`);
  }
} catch (err) {
  console.error('Lỗi:', redactDbErrorText(err));
  process.exitCode = 1;
} finally {
  await provider.close();
}
