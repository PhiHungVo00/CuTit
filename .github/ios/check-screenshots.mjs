import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [exportDir, shotsDir] = process.argv.slice(2);
const manifest = JSON.parse(readFileSync(join(exportDir, 'manifest.json'), 'utf8'));
const attachments = manifest.flatMap((test) => test.attachments);
const seen = new Map();
mkdirSync(shotsDir, { recursive: true });

for (const name of ['01-hoc', '02-bai-hoc', '03-luyen-tap', '04-ban-be', '05-ho-so']) {
  const files = attachments.filter(({ suggestedHumanReadableName, exportedFileName }) =>
    exportedFileName.endsWith('.png') &&
    (suggestedHumanReadableName === name || suggestedHumanReadableName.startsWith(name + '_') ||
      suggestedHumanReadableName === name + '.png'));
  if (files.length !== 1) throw new Error(`Cần đúng một ảnh ${name}, tìm thấy ${files.length}`);
  const png = readFileSync(join(exportDir, files[0].exportedFileName));
  if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error(`Ảnh PNG lỗi: ${name}`);
  const sha = createHash('sha256').update(png).digest('hex');
  if (seen.has(sha)) throw new Error(`Hai ảnh trùng SHA-256: ${seen.get(sha)} và ${name}`);
  seen.set(sha, name);
  writeFileSync(join(shotsDir, name + '.png'), png);
}
