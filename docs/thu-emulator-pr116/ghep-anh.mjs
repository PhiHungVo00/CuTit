import { createRequire } from 'node:module'; import fs from 'node:fs';
const require = createRequire(process.cwd() + '/apps/host-shell/package.json');
const sharp = require('sharp');
const dir = process.argv[2] || 'docs/thu-emulator-pr116/anh';
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png') && !f.startsWith('_')).sort();
const W = 360, H = 800, per = 8;
for (let s = 0; s * per < files.length; s++) {
  const part = files.slice(s * per, s * per + per);
  const tiles = await Promise.all(part.map(async (f, i) => ({ input: await sharp(`${dir}/${f}`).resize(W, H).toBuffer(), left: i * W, top: 0 })));
  await sharp({ create: { width: W * part.length, height: H, channels: 3, background: '#fff' } }).composite(tiles).png().toFile(`${dir}/_sheet${s + 1}.png`);
  console.log(s + 1, part.join(' '));
}
