// Kiểm cờ phát hành đã được thử ở CI: node tools/phu-test/kiem-co.mjs [thư-mục-gốc]
// Đỏ nếu một cờ VITE_*_ENABLED đang 'true' trong .github/workflows/phat-hanh.yml mà KHÔNG được bật
// ('true') ở job e2e nào của .github/workflows/ci.yml. Lý do: bản phát hành chạy cờ bật, nên mỗi cờ
// phải có ít nhất một job trình duyệt dựng bản bật cờ đó, nếu không tính năng sau cờ không có test nào.
// Không dùng thư viện YAML: chỉ đọc dòng `KEY: 'true'` (bỏ dòng chú thích).
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FLAG_LINE = /^\s*(VITE_[A-Z0-9_]+_ENABLED)\s*:\s*['"]?true['"]?\s*(?:#.*)?$/;

/** Gỡ dòng chú thích thuần (bắt đầu bằng #). */
function dropComments(text) {
  return text.split(/\r?\n/).filter((line) => !/^\s*#/.test(line));
}

/** Các cờ VITE_*_ENABLED đặt 'true' ở bất kỳ đâu trong văn bản workflow. */
export function flagsOn(text) {
  const out = new Set();
  for (const line of dropComments(text)) {
    const m = FLAG_LINE.exec(line);
    if (m) out.add(m[1]);
  }
  return out;
}

/** Tách khối `jobs:` thành { id: văn bản } theo tiêu đề job thụt 2 khoảng trắng. */
export function splitJobs(text) {
  const lines = dropComments(text);
  const start = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  if (start < 0) return {};
  const jobs = {};
  let current = null;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break; // hết khối jobs
    const head = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (head) {
      current = head[1];
      jobs[current] = [];
      continue;
    }
    if (current) jobs[current].push(line);
  }
  return Object.fromEntries(Object.entries(jobs).map(([id, ls]) => [id, ls.join('\n')]));
}

/** Job e2e = có lệnh chạy Playwright / script e2e. */
export function isE2eJob(id, body) {
  // Đòi lệnh chạy thật, không chỉ chữ "e2e" trong tên bước.
  return /playwright test|\brun e2e\b|\} e2e\b|\) e2e\b|run_e2e/i.test(body);
}

/** Cờ phát hành (đang 'true' trong phat-hanh.yml). */
export function releaseFlags(phatHanhText) {
  return flagsOn(phatHanhText);
}

/** Cờ được bật ở ít nhất một job e2e của ci.yml: Map cờ → [id job]. */
export function ciE2eFlags(ciText) {
  const map = new Map();
  for (const [id, body] of Object.entries(splitJobs(ciText))) {
    if (!isE2eJob(id, body)) continue;
    for (const flag of flagsOn(body)) {
      if (!map.has(flag)) map.set(flag, []);
      map.get(flag).push(id);
    }
  }
  return map;
}

/** Cờ phát hành mà không job e2e nào của CI bật. */
export function missingFlags(phatHanhText, ciText) {
  const covered = ciE2eFlags(ciText);
  return [...releaseFlags(phatHanhText)].filter((f) => !covered.has(f)).sort();
}

export function run(root = resolve(fileURLToPath(new URL('../..', import.meta.url)))) {
  const phatHanh = readFileSync(join(root, '.github/workflows/phat-hanh.yml'), 'utf8');
  const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  const release = releaseFlags(phatHanh);
  if (release.size === 0) {
    return { ok: false, lines: ['phat-hanh.yml không có cờ VITE_*_ENABLED nào bật: đọc sai tệp hoặc đổi định dạng?'] };
  }
  const missing = missingFlags(phatHanh, ci);
  if (missing.length > 0) {
    return {
      ok: false,
      lines: [
        'Cờ đang bật ở bản phát hành nhưng KHÔNG job e2e nào của ci.yml bật:',
        ...missing.map((f) => `  - ${f}`),
        'Thêm cờ vào job e2e bật cờ trong .github/workflows/ci.yml (hoặc tắt cờ ở phat-hanh.yml).',
      ],
    };
  }
  return { ok: true, lines: [`OK: ${release.size} cờ phát hành đều có job e2e bật cờ (${[...release].sort().join(', ')}).`] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = run(process.argv[2] ? resolve(process.argv[2]) : undefined);
  console.log(result.lines.join('\n'));
  process.exit(result.ok ? 0 : 1);
}
