// From the repo root: node tools/media/check-chibi-faces.mjs
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(new URL('../../apps/host-shell/package.json', import.meta.url));
const { chromium } = require('@playwright/test');
const learner = createRequire(new URL('../../apps/mfe-learner/package.json', import.meta.url));
const vite = new URL('dist/node/index.js', pathToFileURL(learner.resolve('vite/package.json')));
const { createServer } = await import(vite.href);
const server = await createServer({
  root: fileURLToPath(new URL('../../', import.meta.url)),
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }
});
const http = createHttpServer(server.middlewares);
http.listen(0, '127.0.0.1');
await once(http, 'listening');
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1370, height: 900 } });
  await page.route('**/chibi-check', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><body>' }));
  await page.goto(`http://127.0.0.1:${http.address().port}/chibi-check`);
  const checks = await page.evaluate(async () => {
    const { avatarChoices, avatarImage, initialChibi } = await import('/apps/mfe-learner/src/profile/chibiArt.ts');
    const hairs = ['Mái rối', 'Mái lệch', 'Mái bằng', 'Mái gợn', 'Tóc chạm vai', 'Tóc dài', 'Tóc buộc cao', 'Hai bím tóc'];
    const faces = ['Cười tươi', 'Nháy mắt', 'Cười híp mắt', 'Ngạc nhiên'];
    const fringe = [[132,135], [140,130], [136,131], [127,136], [136,137], [135,136], [182,133], [138,136]];
    // Source-space samples along thin hair edges that used to be painted skin.
    const hairEdges = {
      1: [[164, 132, 85], [167, 132, 85]],
      6: [[78, 158, 218], [79, 163, 230]],
      7: [[169, 137, 149], [175, 140, 155], [176, 141, 180]]
    };
    // The isolated eye strokes have no pigment at these points beside the ears.
    const laughEdges = { 4: [[74, 165]], 6: [[74, 160]], 7: [[74, 160]] };
    const issues = [];
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    document.body.replaceChildren();
    const css = document.createElement('style');
    css.textContent = `
      body { margin: 12px; background: #fff; color: #231b15; font: 16px system-ui; }
      section { display: grid; grid-template-columns: repeat(4, 320px); gap: 12px; width: max-content; }
      figure { margin: 0; } img { display: block; width: 320px; height: 320px; border-radius: 23%; background: #e6eee0; }
      figcaption { padding: 4px 0; }
      .zoom section { grid-template-columns: repeat(4, 420px); }
      .zoom .portrait { position: relative; overflow: hidden; width: 420px; height: 270px; background: #e6eee0; }
      .zoom img { position: absolute; width: 640px; height: 640px; left: -110px; top: -250px; border-radius: 0; }
      .zoom #bare img { top: -202.5px; }
    `;
    document.head.append(css);
    for (const hat of [true, false]) {
      const section = document.createElement('section');
      section.id = hat ? 'hat' : 'bare';
      document.body.append(section);
      for (const hair of avatarChoices.hair) {
        let original;
        for (const face of avatarChoices.face) {
          const image = new Image();
          image.src = await avatarImage({ ...initialChibi, hat, hair, face });
          await image.decode();
          const figure = document.createElement('figure');
          const caption = document.createElement('figcaption');
          caption.textContent = hairs[hair] + ' · ' + faces[face];
          const portrait = document.createElement('div');
          portrait.className = 'portrait';
          portrait.append(image);
          figure.append(portrait, caption);
          section.append(figure);
          ctx.clearRect(0, 0, 256, 256);
          ctx.drawImage(image, 0, 0, 256, 256);
          const { data } = ctx.getImageData(0, 0, 256, 256);
          const dy = hat ? 0 : 19;
          for (const [x, y, maxRed] of hairEdges[hair] ?? []) {
            const i = ((y - dy) * 256 + x) * 4;
            if (data[i] > maxRed || original && data[i] !== original[i]) {
              issues.push(`${caption.textContent} (${hat ? 'nón' : 'không nón'}): mất viền tóc tại ${x},${y}`);
            }
          }
          if (!original) {
            original = data;
            continue;
          }
          if (face === 2) for (const [x, y] of laughEdges[hair] ?? []) {
            const i = ((y - dy) * 256 + x) * 4;
            if (data[i] !== original[i]) {
              issues.push(`${caption.textContent} (${hat ? 'nón' : 'không nón'}): vệt thừa cạnh tai tại ${x},${y}`);
            }
          }
          let changed = 0;
          let facePixels = 0;
          const [hairX, hairY] = fringe[hair];
          const hairPixel = ((hairY - dy) * 256 + hairX) * 4;
          if (original[hairPixel] >= 120 || data.subarray(hairPixel, hairPixel + 4).some((value, c) => value !== original[hairPixel + c])) {
            issues.push(`${caption.textContent} (${hat ? 'nón' : 'không nón'}): điểm tóc mái đổi màu`);
          }
          for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
            const i = (y * 256 + x) * 4;
            const sourceY = y + dy;
            const expectedChange = face === 3
              ? x >= 116 && x <= 142 && sourceY >= 174 && sourceY <= 195
              : (x >= 146 && x <= 178 || face === 2 && x >= 78 && x <= 110) && sourceY >= 145 && sourceY <= 169;
            if (expectedChange && Math.abs(data[i] - original[i]) >= 32) facePixels++;
            // Giữ nguyên toàn bộ dáng ngoài, mái, thái dương và tóc hai bên.
            if (x >= 69 && x <= 189 && sourceY >= 131 && sourceY <= 204) continue;
            if (original[i + 3] < 255 && data[i + 3] === original[i + 3]) continue;
            if (data.subarray(i, i + 4).some((value, channel) => value !== original[i + channel])) changed++;
          }
          if (changed) issues.push(`${caption.textContent} (${hat ? 'nón' : 'không nón'}): ${changed} điểm ngoài vùng đổi nét`);
          if (facePixels < 100) issues.push(`${caption.textContent} (${hat ? 'nón' : 'không nón'}): nét mới không hiển thị đủ`);
        }
      }
    }
    return issues;
  });
  await page.locator('#hat').screenshot({ path: '.nhan-vat-sau.tam.png' });
  await page.locator('#bare').screenshot({ path: '.nhan-vat-sau-khong-non.tam.png' });
  await page.evaluate(() => document.body.classList.add('zoom'));
  await page.locator('#hat').screenshot({ path: '.zoom-co-non.tam.png' });
  await page.locator('#bare').screenshot({ path: '.zoom-khong-non.tam.png' });
  assert.deepEqual(checks, []);
  console.log('Chrome: đã kiểm 64 tổ hợp và chụp hai bảng ảnh.');
} finally {
  await browser?.close();
  await new Promise((resolve) => http.close(resolve));
  await server.close();
}
