/**
 * Đo Lighthouse (mobile: 4G chậm giả lập + CPU chậm 4×) cho các màn hình chính, so với ngân sách TDD.
 * Chạy sau khi build: pnpm --filter @vietlearning/host-shell perf
 * Cần Chrome đã cài (đặt CHROME_PATH nếu không ở vị trí mặc định).
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 4175;
const ROUTES = process.env.LH_ROUTES ? process.env.LH_ROUTES.split(',') : ['/', '/xung-ho', '/phat-am'];
/** Lighthouse dao động giữa các lần đo: chạy nhiều lần, lấy TRUNG VỊ (cách Lighthouse CI làm) */
const RUNS = Number(process.env.LH_RUNS ?? 3);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
/** Ngân sách: LCP ≤ 2.5 s trên 4G (TDD mục chất lượng), cộng các mức tối thiểu cho điểm số */
const BUDGET = { lcpMs: 2500, cls: 0.1, tbtMs: 200, performance: 90, accessibility: 95 };
// TẠM cho màn Học ("/"), siết lại 20/12/2026 từ 4,0 giây / 85 điểm (#301) xuống 3,8 giây / 88 điểm sau khi
// tải trước hình Bà Năm và dời đồng bộ tài khoản, kiểm bản mới ra sau lần vẽ đầu (4 lượt CI: 3,4–3,6 giây, 89–91 điểm).
// Còn nợ: Lighthouse cộng mọi tác vụ có bố cục trước lúc LCP thật (chunk Motivation, WelcomeSheet, TabStudyBar...
// nạp ngay khi màn vẽ). Bớt được phần đó thì xóa ngoại lệ này để về 2500 / 90.
const ROUTE_BUDGET = { '/': { lcpMs: 3800, performance: 88 } };

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);
process.env.CHROME_PATH = chromeCandidates.find((p) => existsSync(p));
if (!process.env.CHROME_PATH) throw new Error('Không tìm thấy Chrome/Edge; đặt biến CHROME_PATH');

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], {
  stdio: 'ignore'
});
await new Promise((r) => setTimeout(r, 2500));

const outDir = mkdtempSync(join(tmpdir(), 'lh-'));
const rows = [];
let failed = false;
try {
  for (const route of ROUTES) {
    const budget = { ...BUDGET, ...ROUTE_BUDGET[route] };
    const runs = [];
    let lh;
    for (let i = 0; i < RUNS; i++) {
    const out = join(outDir, `${route.replace(/\W/g, '') || 'home'}-${i}.json`);
    const res = spawnSync(
      process.execPath,
      [
        'node_modules/lighthouse/cli/index.js',
        `http://localhost:${PORT}${route}`,
        '--quiet',
        '--chrome-flags=--headless=new',
        '--only-categories=performance,accessibility,best-practices',
        '--output=json',
        `--output-path=${out}`
      ],
      { stdio: 'inherit' }
    );
    if (res.status !== 0 || !existsSync(out)) throw new Error(`Lighthouse lỗi ở ${route}`);
    lh = JSON.parse(readFileSync(out, 'utf8'));
    const a = lh.audits;
    runs.push({
      performance: Math.round(lh.categories.performance.score * 100),
      accessibility: Math.round(lh.categories.accessibility.score * 100),
      bestPractices: Math.round(lh.categories['best-practices'].score * 100),
      fcpMs: Math.round(a['first-contentful-paint'].numericValue),
      lcpMs: Math.round(a['largest-contentful-paint'].numericValue),
      tbtMs: Math.round(a['total-blocking-time'].numericValue),
      cls: Math.round(a['cumulative-layout-shift'].numericValue * 1000) / 1000
    });
    }
    const a = lh.audits;
    const row = { route, runs: RUNS };
    for (const k of Object.keys(runs[0])) row[k] = median(runs.map((r) => r[k]));
    const problems = [
      row.lcpMs > budget.lcpMs && `LCP ${row.lcpMs}ms > ${budget.lcpMs}`,
      row.cls > budget.cls && `CLS ${row.cls} > ${budget.cls}`,
      row.tbtMs > budget.tbtMs && `TBT ${row.tbtMs}ms > ${budget.tbtMs}`,
      row.performance < budget.performance && `Performance ${row.performance} < ${budget.performance}`,
      row.accessibility < budget.accessibility && `Accessibility ${row.accessibility} < ${budget.accessibility}`
    ].filter(Boolean);
    if (problems.length) failed = true;
    // Vượt LCP thì in phần tử LCP của lần đo cuối (khỏi đoán): chữ/ảnh nào, kích thước, ở đâu
    if (row.lcpMs > budget.lcpMs) {
      const node = a['lcp-breakdown-insight']?.details?.items?.find?.((i) => i.type === 'node');
      if (node) console.log(`  [LCP ${route}] ${node.selector} ${node.boundingRect?.width}x${node.boundingRect?.height}@y${node.boundingRect?.top} «${String(node.nodeLabel).slice(0, 60)}»`);
      // Thời gian chia theo phần (chờ máy chủ, chờ bắt đầu tải, tải, chờ vẽ) để biết chậm vì phát hiện muộn hay vì mã
      const parts = a['lcp-breakdown-insight']?.details?.items?.find?.((i) => i.type === 'table')?.items ?? [];
      if (parts.length) console.log(`  [LCP ${route}] ${parts.map((p) => `${p.label ?? p.subpart} ${Math.round(p.duration)}ms`).join(' · ')}`);
      // Lighthouse cộng mọi yêu cầu bắt đầu trước lúc LCP thật xảy ra: in khoảng FCP→LCP thật và các yêu cầu bắt đầu trong đó
      const m = a.metrics?.details?.items?.[0] ?? {};
      const fcp = m.observedFirstContentfulPaint, lcp = m.observedLargestContentfulPaint;
      console.log(`  [LCP ${route}] đo thật (không bóp mạng): FCP ${fcp}ms, LCP ${lcp}ms`);
      for (const r of a['network-requests']?.details?.items ?? []) {
        if (r.networkRequestTime <= lcp) console.log(`    ${Math.round(r.networkRequestTime)}→${Math.round(r.networkEndTime)}ms ${Math.round((r.transferSize ?? 0) / 1024)}kB ${r.priority ?? ''} ${String(r.url).replace(/^https?:\/\/[^/]+/, '').slice(0, 70)}`);
      }
    }
    rows.push({ ...row, 'vượt ngân sách': problems.join('; ') || '—' });
    // In các lỗi a11y cụ thể để sửa
    for (const [id, audit] of Object.entries(a)) {
      if (lh.categories.accessibility.auditRefs.some((r) => r.id === id) && audit.score === 0) {
        console.log(`  [a11y ${route}] ${id}: ${audit.title}`);
      }
    }
  }
} finally {
  server.kill();
}
console.table(rows);
if (failed) {
  console.error('Có màn hình vượt ngân sách hiệu năng/a11y.');
  process.exit(1);
}
