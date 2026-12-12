// Data source: https://github.com/microsoft/fluentui-emoji (MIT).
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [checkout] = process.argv.slice(2);
if (!checkout) throw new Error('Dùng: node tools/media/fluent-index.mjs <thư mục Fluent Emoji đã giải nén>');
const assets = join(checkout, 'assets');
const data = fileURLToPath(new URL('../../apps/gateway/data/', import.meta.url));
const out = join(data, 'fluent');
const entries = [];
await mkdir(out, { recursive: true });
await copyFile(join(checkout, 'LICENSE'), join(out, 'LICENSE'));
for (const dir of (await readdir(assets, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
  if (!dir.isDirectory()) continue;
  const folder = join(assets, dir.name, 'Flat');
  const files = await readdir(folder, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const flat = files.filter((file) => file.isFile() && file.name.endsWith('.svg'));
  if (flat.length === 0) continue;
  if (flat.length !== 1) throw new Error(`Cần đúng một SVG Flat cho ${dir.name}`);
  const metadata = JSON.parse(await readFile(join(assets, dir.name, 'metadata.json'), 'utf8'));
  const file = `${dir.name}/Flat/${flat[0].name}`;
  await mkdir(join(out, dir.name, 'Flat'), { recursive: true });
  await copyFile(join(assets, file), join(out, file));
  entries.push({ fluentName: dir.name, file, keywords: metadata.keywords ?? [] });
}
await writeFile(join(data, 'fluent-index.json'), JSON.stringify(entries, null, 2) + '\n');
console.log(`Đã nạp ${entries.length} tranh Flat.`);
