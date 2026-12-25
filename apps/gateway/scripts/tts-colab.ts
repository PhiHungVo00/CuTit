/**
 * Xuất / nhập lô dựng âm thanh chạy trên máy ảo GitHub Actions (xem .github/workflows/dung-giong.yml).
 *   pnpm --filter @vietlearning/gateway tts:colab export --out <thư mục> [--pack u1|all] [--dialect south|all] [--sample 10] [--max-tries 4] [--texts-file f.json]
 *   pnpm --filter @vietlearning/gateway tts:colab import --in <thư mục results đã giải nén>
 * `export` ghi jobs.json + colab_batch.py vào <thư mục> (nén thành colab-in.zip để tải lên). Kho đích đổi bằng TTS_AUDIO_DIR.
 */
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCourse, speakableTexts, type Dialect } from '@vietlearning/content';
import { loadConfig } from '../src/config.js';
import { createTtsProvider } from '../src/providers/tts.js';
import { FileAudioStore } from '../src/services/tts/audioStore.js';
import { exportJobs, importResults } from '../src/services/tts/colabBatch.js';

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const config = loadConfig({ ...process.env, TTS_PROVIDER: 'openai-compatible' });
const store = new FileAudioStore(config.TTS_AUDIO_DIR);
const tts = createTtsProvider(config)!;
// --texts-file: [{unit, dialect, text}] — dựng riêng một danh sách câu (vd. thoại còn thiếu); nên đặt TTS_AUDIO_DIR riêng.
type Listed = { unit: string; dialect: Dialect; text: string };
const textsFile = arg('texts-file');
const command = process.argv.find((a) => a === 'export' || a === 'import');
// pnpm --filter chạy trong apps/gateway: đường dẫn tương đối tính từ nơi người dùng gõ lệnh.
const fromCwd = (p: string) => resolve(process.env.INIT_CWD ?? process.cwd(), p);
const positiveInt = (name: string, raw: string): number => {
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`--${name} phải là số nguyên dương`);
  return value;
};
const listed: Listed[] | null = textsFile ? JSON.parse(await readFile(fromCwd(textsFile), 'utf8')) : null;
const textsOf = (pack: string, dialect: Dialect): readonly string[] =>
  listed ? listed.filter((l) => l.unit === pack && l.dialect === dialect).map((l) => l.text) : speakableTexts(pack, dialect);

if (command === 'export') {
  const out = arg('out');
  if (!out) throw new Error('Thiếu --out <thư mục>');
  const DIALECTS: Dialect[] = ['north', 'central', 'south'];
  const packArg = arg('pack', 'all')!;
  const dialectArg = arg('dialect', 'all')!;
  const every = listed ? [...new Set(listed.map((l) => l.unit))] : [...getCourse().units.map((u) => u.id), 'tones', 'chung'];
  const packs = packArg === 'all' ? every : [packArg];
  const dialects = dialectArg === 'all' ? DIALECTS : [dialectArg as Dialect];
  if (!dialects.every((d) => DIALECTS.includes(d))) throw new Error('--dialect phải là north | central | south | all');
  const jobs = await exportJobs({
    sources: dialects.flatMap((dialect) => packs.map((pack) => ({ pack, dialect, texts: textsOf(pack, dialect) }))),
    tts,
    store,
    maxTries: positiveInt('max-tries', arg('max-tries') ?? '4'),
    sample: arg('sample') !== undefined ? positiveInt('sample', arg('sample')!) : undefined,
  });
  const dir = fromCwd(out);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'jobs.json'), JSON.stringify(jobs), 'utf8');
  const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  await copyFile(join(repo, 'tools', 'tts-local', 'colab_batch.py'), join(dir, 'colab_batch.py'));
  console.log(`${jobs.jobs.length} việc -> ${dir}. Chép jobs.json vào tools/tts-local/lo/<tên>.jobs.json rồi đẩy lên nhánh claude/**.`);
} else if (command === 'import') {
  const input = arg('in');
  if (!input) throw new Error('Thiếu --in <thư mục>');
  const r = await importResults({ dir: fromCwd(input), tts, store, texts: textsOf });
  console.log(
    `Đạt ${r.ok} · loại ${r.rejected} · đã có ${r.unchanged} · thiếu ${r.missing} · trung bình ${r.averageSeconds.toFixed(1)} s/câu · kho ${config.TTS_AUDIO_DIR}`
  );
} else {
  console.error('Dùng: tts-colab export --out <thư mục> | import --in <thư mục>');
  process.exit(2);
}
