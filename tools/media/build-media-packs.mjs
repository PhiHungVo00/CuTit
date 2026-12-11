import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: { out: { type: 'string' }, fluent: { type: 'string' }, release: { type: 'boolean' } }
});
if (!values.out || !values.fluent) {
  throw new Error('Dùng: node tools/media/build-media-packs.mjs --out <MEDIA_DIR> --fluent <clone fluentui-emoji> [--release]');
}

const dataDir = fileURLToPath(new URL('../../packages/content/src/data/course/', import.meta.url));
const readJson = async (name) => JSON.parse(await readFile(join(dataDir, name), 'utf8'));
const byId = (rows) => new Map(rows.map((row) => [row.id, row]));
const [words, syllables, media, names] = await Promise.all([
  readJson('words.json').then(byId),
  readJson('syllables.json').then(byId),
  readJson('media.json').then(byId),
  readdir(dataDir)
]);
const units = await Promise.all(names.filter((name) => /^unit-[0-9]+[a-z]?\.json$/.test(name)).sort().map(readJson));
const rendered = new Map();
const packsDir = join(values.out, 'packs');
await mkdir(packsDir, { recursive: true });

function mediaId(exercise) {
  if (exercise.type === 'meaning' || exercise.type === 'listen') return words.get(exercise.word)?.image;
  if (!('target' in exercise)) return undefined;
  if (exercise.target.kind === 'word') return words.get(exercise.target.id)?.image;
  if (exercise.target.kind === 'syllable') return syllables.get(exercise.target.id)?.image;
  return undefined;
}

const sourceDir = fileURLToPath(new URL('./source/', import.meta.url));

/** Tranh tự thiết kế (source 'ai' hoặc 'other'): đặt tệp WebP vuông 512x512 tại tools/media/source/<mã tranh>.webp (ví dụ m1.webp). Thiếu tệp thì bỏ qua, bài tự đổi sang nghe chọn. */
async function renderCustom(asset) {
  const cached = rendered.get(asset.id);
  if (cached) return cached;
  let bytes;
  try {
    bytes = await readFile(join(sourceDir, `${asset.id}.webp`));
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
  const filename = `${createHash('sha256').update(bytes).digest('hex')}.webp`;
  await writeFile(join(values.out, filename), bytes);
  rendered.set(asset.id, filename);
  return filename;
}

async function renderAsset(asset) {
  const cached = rendered.get(asset.id);
  if (cached) return cached;
  if (!asset.fluentName || !/^[\p{L}\p{N} _-]+$/u.test(asset.fluentName)) throw new Error(`Thiếu tên thư mục Fluent hợp lệ cho ${asset.id}`);
  const dir = join(values.fluent, 'assets', asset.fluentName, 'Flat');
  const candidates = (await readdir(dir)).filter((name) => name.endsWith('.svg'));
  if (candidates.length !== 1) throw new Error(`Cần đúng một SVG Flat cho ${asset.id} (${asset.fluentName})`);
  const bytes = await readFile(join(dir, candidates[0]));
  const filename = `${createHash('sha256').update(bytes).digest('hex')}.svg`;
  await writeFile(join(values.out, filename), bytes);
  rendered.set(asset.id, filename);
  return filename;
}

for (const unit of units) {
  const refs = unit.lessons.flatMap((lesson) => lesson.exercises).concat(unit.testOut ?? []);
  const ids = new Set(refs.map(mediaId).filter(Boolean));
  const items = {};
  for (const id of ids) {
    const asset = media.get(id);
    if (!asset) throw new Error(`Không tìm thấy tranh ${id} cho ${unit.id}`);
    if (values.release && !asset.reviewed) continue;
    const file = asset.source === 'fluent' ? await renderAsset(asset) : await renderCustom(asset);
    if (file) items[id] = file;
  }
  await writeFile(join(packsDir, `${unit.id}.json`), `${JSON.stringify({ items }, null, 2)}\n`);
}

if ([...rendered.values()].some((name) => name.endsWith('.svg'))) await copyFile(join(values.fluent, 'LICENSE'), join(values.out, 'LICENSE-Fluent.txt'));
console.log(`Đã dựng ${units.length} manifest, ${rendered.size} tranh Fluent Image.`);
