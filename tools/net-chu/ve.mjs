// Vẽ bảng duyệt nét chữ tô: mẫu tham chiếu (phông Playwrite VN, OFL — chỉ để so, không đóng vào app) bên trái,
// nét của app bên phải (chấm đầu nét + số thứ tự). Dùng: node tools/net-chu/ve.mjs <tệp.png> [chữ...]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(resolve('apps/host-shell/package.json'));
const { chromium } = require('@playwright/test');
const [out, ...only] = process.argv.slice(2);
const glyphs = JSON.parse(readFileSync(process.env.STROKES ?? 'packages/exercises/src/trace/strokes.json', 'utf8'));
const marks = { huyen: 'à', sac: 'á', hoi: 'ả', nga: 'ã', nang: 'ạ' };
const colors = ['#d9480f', '#1971c2', '#2b8a3e', '#9c36b5', '#e67700'];
const S = 0.6; // px mỗi đơn vị
const grid = (w) => Array.from({ length: 9 }, (_, i) => `<line x1="0" x2="${w}" y1="${i * 100}" y2="${i * 100}" stroke="${i === 5 ? '#c92a2a' : '#c5d9f1'}" stroke-width="${i === 5 ? 4 : 2}"/>`).join('')
  + Array.from({ length: Math.ceil(w / 100) + 1 }, (_, i) => `<line y1="0" y2="800" x1="${i * 100}" x2="${i * 100}" stroke="#e3eefb" stroke-width="2"/>`).join('');
const svg = (w, body) => `<svg width="${w * S}" height="${800 * S}" viewBox="0 0 ${w} 800">${grid(w)}${body}</svg>`;
const cell = ([key, g]) => {
  const ref = svg(400, `<text x="200" y="500" text-anchor="middle" font-family="Playwrite VN" font-size="360" fill="#222">${marks[key] ?? key}</text>`);
  const strokes = g.strokes.map((d, i) => `<path d="${d}" fill="none" stroke="${colors[i % colors.length]}" stroke-width="22" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>`).join('');
  const starts = g.strokes.map((d, i) => {
    const [, x, y] = /M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/.exec(d);
    return `<circle cx="${x}" cy="${y}" r="24" fill="${colors[i % colors.length]}"/><text x="${x}" y="${+y + 11}" text-anchor="middle" font-size="32" fill="#fff" font-family="sans-serif">${i + 1}</text>`;
  }).join('');
  return `<figure><figcaption>${key}</figcaption>${ref}${svg(g.width, strokes + starts)}</figure>`;
};
const items = Object.entries(glyphs).filter(([k]) => !only.length || only.includes(k));
const html = `<!doctype html><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Playwrite+VN" rel="stylesheet">
<style>body{margin:8px;font:16px sans-serif;display:flex;flex-wrap:wrap;gap:8px;width:1180px;background:#fff}figure{margin:0;border:1px solid #ccc;padding:4px;display:flex;gap:10px;align-items:start}figcaption{font-weight:700;min-width:2.5em}</style>${items.map(cell).join('')}`;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1200, height: 600 } });
await page.setContent(html, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
