/**
 * Thử THẬT hai tính năng soạn bài (Task 14 làm lại + Task 15) bằng khóa đã cấu hình. KHÔNG in khóa.
 * - Tạo âm thanh: gọi CONTENT_TTS_PROVIDER (mặc định Gemini khi có GEMINI_API_KEY) cho 3 câu Bắc/Nam/Trung.
 * - Nhập AI: gửi một đoạn giáo trình mẫu qua chuỗi LLM riêng của nhập AI, in đề xuất.
 * Dùng:  pnpm --filter @vietlearning/gateway build && node apps/gateway/scripts/content-ai-smoke.mjs
 *   OUT_DIR=<thư mục>  ghi các tệp .wav ra đó;  PRINT_AUDIO=1  in WAV dạng base64 giữa dấu mốc (cho CI).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConfig } from '../dist/config.js';
import { createAiProviders } from '../dist/providers/registry.js';
import { createContentTtsProvider } from '../dist/providers/tts.js';
import { validateAudioWav } from '../dist/services/content/audio.js';
import { proposeContent } from '../dist/services/content/import/ai.js';
import { cleanText } from '../dist/services/content/import/text.js';

const config = loadConfig({ ...process.env, NODE_ENV: 'development' });
let failed = false;

const tts = createContentTtsProvider(config);
console.log('Tạo âm thanh:', tts ? `${tts.name} (${config.GEMINI_TTS_MODEL}, giọng ${config.GEMINI_TTS_VOICE})` : 'TẮT');
const samples = [
  { file: 'bac-xin-chao.wav', text: 'Xin chào, tôi tên là Lan.', dialect: 'north' },
  { file: 'nam-troi-dep.wav', text: 'Hôm nay trời đẹp quá.', dialect: 'south' },
  { file: 'trung-an-com.wav', text: 'Mời bạn ăn cơm.', dialect: 'central' },
];
if (tts) {
  if (process.env.OUT_DIR) await mkdir(process.env.OUT_DIR, { recursive: true });
  for (const s of samples) {
    const t0 = Date.now();
    try {
      const { wav } = await tts.synthesize({ text: s.text, dialect: s.dialect });
      const data = Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength);
      validateAudioWav(data);
      console.log(`  ok ${s.dialect} "${s.text}": ${data.length} byte, ${Date.now() - t0} ms`);
      if (process.env.OUT_DIR) await writeFile(join(process.env.OUT_DIR, s.file), data);
      if (process.env.PRINT_AUDIO === '1') console.log(`AM-THANH-BAT-DAU ${s.file}\n${data.toString('base64')}\nAM-THANH-KET-THUC ${s.file}`);
    } catch (err) {
      failed = true;
      console.log(`  LỖI ${s.dialect}: ${err?.code ?? err?.name} ${err?.message ?? ''}`.slice(0, 300));
    }
  }
} else failed = true;

const log = { info: () => {}, warn: (o, m) => console.log('[warn]', m, JSON.stringify(o)) };
const ai = createAiProviders(config, { log });
console.log('Nhập AI:', config.CONTENT_AI_IMPORT_ENABLED && ai.contentImport ? ai.contentImport.name : 'TẮT');
if (config.CONTENT_AI_IMPORT_ENABLED && ai.contentImport) {
  const doc = `Bài 3: Chào hỏi
Từ mới: xin chào (hello), cảm ơn (thank you), tạm biệt (goodbye), tên (name).
Mẫu câu: Tôi tên là Lan. Bạn tên là gì? Rất vui được gặp bạn.
Hội thoại: A: Xin chào! Tôi tên là Lan. B: Chào Lan, tôi là Nam. Rất vui được gặp bạn.`;
  const t0 = Date.now();
  try {
    const proposal = await proposeContent(ai.contentImport, cleanText(doc));
    console.log(`  ok: ${proposal.items.length} mục, ${proposal.lessons.length} bài, ${Date.now() - t0} ms`);
    for (const item of proposal.items) console.log(`   - ${item.kind}: ${JSON.stringify(item.doc).slice(0, 160)}`);
    for (const lesson of proposal.lessons) console.log(`   - bài "${lesson.title}" (${lesson.exercises.length} bài tập, unit ${lesson.unitId ?? '?'})`);
  } catch (err) {
    failed = true;
    console.log(`  LỖI: ${err?.code ?? err?.name} ${err?.message ?? ''}`.slice(0, 300));
  }
} else failed = true;

process.exit(failed ? 1 : 0);
