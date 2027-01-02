#!/usr/bin/env node
/**
 * Đóng gói Gateway cho máy ảo Azure: node apps/gateway/scripts/pack-release.mjs <tag>
 * Tạo out/gateway-<tag>.tar.gz + out/gateway-<tag>.tar.gz.sha256 (định dạng `sha256sum -c`).
 * Hình gói (update.sh dựa vào): apps/gateway/dist/index.js, apps/gateway/drizzle/, data/fluent-index.json + data/fluent/, node_modules (prod). KHÔNG có .env*, .data/.
 * Workflow .github/workflows/dong-goi-gateway.yml, .github/workflows/cap-nhat-may-chu-thu.yml và người dùng (dự phòng khi hết phút Actions) gọi cùng script này.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const tag = process.argv[2];
if (!tag || !/^[A-Za-z0-9._-]+$/.test(tag)) {
  console.error('Dùng: node apps/gateway/scripts/pack-release.mjs <tag>  (tag chỉ gồm chữ, số, . _ -)');
  process.exit(2);
}
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: repo, stdio: 'inherit', ...opts });
const pnpm = (...args) => run('corepack', ['pnpm', ...args]);

pnpm('turbo', 'run', 'build', '--filter=@vietlearning/gateway...');

const stage = mkdtempSync(join(tmpdir(), 'becutit-pack-'));
const pkgDir = join(stage, 'pkg');
try {
  pnpm('--filter', '@vietlearning/gateway', 'deploy', '--prod', '--legacy', pkgDir);
  // `pnpm deploy` đặt gói ở gốc; update.sh/service cần apps/gateway/dist/index.js => bọc lại đúng đường dẫn
  const root = join(stage, 'root');
  const dest = join(root, 'apps', 'gateway');
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(pkgDir, dest, { recursive: true, verbatimSymlinks: true });
  for (const bad of ['.env', '.data']) rmSync(join(dest, bad), { recursive: true, force: true });
  if (!existsSync(join(dest, 'dist', 'index.js'))) throw new Error('thiếu dist/index.js sau khi build');
  if (!existsSync(join(dest, 'drizzle'))) throw new Error('thiếu drizzle/ (migration) trong gói');

  // /healthz vẫn xanh nếu thiếu data/. So sánh bản đã đóng gói với nguồn trước khi tạo tarball.
  const source = join(repo, 'apps', 'gateway', 'data');
  const catalog = JSON.parse(readFileSync(join(source, 'fluent-index.json'), 'utf8'));
  if (!catalog.length) throw new Error('chỉ mục tranh Fluent rỗng');
  for (const file of ['fluent-index.json', 'fluent/LICENSE', ...catalog.map(({ file }) => 'fluent/' + file)]) {
    if (!readFileSync(join(source, file)).equals(readFileSync(join(dest, 'data', file)))) {
      throw new Error('tài nguyên Fluent khác bản nguồn: ' + file);
    }
  }

  const out = join(repo, 'out');
  mkdirSync(out, { recursive: true });
  const name = `gateway-${tag}.tar.gz`;
  run('tar', ['-czf', join(out, name), '-C', root, '.']);
  const sum = createHash('sha256').update(readFileSync(join(out, name))).digest('hex');
  writeFileSync(join(out, `${name}.sha256`), `${sum}  ${name}\n`);
  console.log(`Đã tạo out/${name} (sha256 ${sum})`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
