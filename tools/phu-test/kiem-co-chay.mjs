// Chống xanh giả: node tools/phu-test/kiem-co-chay.mjs --json <bao-cao.json> <spec> [<spec> ...]
// Đọc báo cáo reporter JSON của Playwright; đỏ nếu một spec bắt buộc có 0 ca THỰC CHẠY
// (không có trong báo cáo, hoặc mọi ca đều skipped, ví dụ spec tự test.skip khi thiếu cờ).
// Thêm `::chuỗi` để đòi đúng ca bật cờ (tên ca chứa chuỗi đó) đã chạy, vì ca đối chứng cờ tắt không tính.
// Spec khớp theo tên tệp (basename), nên truyền `e2e/diligence.spec.ts` hay `diligence.spec.ts` đều được.
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const norm = (p) => basename(String(p).replace(/\\/g, '/'));

/** Duyệt cây suites, gom số ca chạy/bỏ qua theo tên tệp spec. */
export function countBySpec(report, title = '') {
  const counts = new Map();
  const bump = (file, key) => {
    const name = norm(file);
    if (!counts.has(name)) counts.set(name, { ran: 0, skipped: 0 });
    counts.get(name)[key] += 1;
  };
  const walk = (suite, inherited) => {
    const file = suite.file ?? inherited;
    for (const spec of suite.specs ?? []) {
      if (title && !String(spec.title ?? '').includes(title)) continue;
      for (const t of spec.tests ?? []) {
        const results = t.results ?? [];
        const skipped = t.status === 'skipped' || (results.length > 0 && results.every((r) => r.status === 'skipped'))
          || results.length === 0;
        bump(spec.file ?? file ?? '(không rõ)', skipped ? 'skipped' : 'ran');
      }
    }
    for (const child of suite.suites ?? []) walk(child, file);
  };
  for (const s of report.suites ?? []) walk(s, undefined);
  return counts;
}

/** Trả về danh sách lỗi (rỗng = tốt) và bảng đếm. */
export function checkRequired(report, required) {
  const errors = [];
  const rows = [];
  for (const req of required) {
    const [file, title] = String(req).split('::');
    const c = countBySpec(report, title).get(norm(file)) ?? { ran: 0, skipped: 0 };
    rows.push({ spec: req, ...c });
    if (c.ran === 0) {
      errors.push(`${req}: 0 ca thực chạy (${c.skipped} ca bị bỏ qua) — spec tự skip hoặc không chạy, đó là xanh giả.`);
    }
  }
  return { errors, rows };
}

export function main(argv) {
  const i = argv.indexOf('--json');
  const file = i >= 0 ? argv[i + 1] : undefined;
  const required = argv.filter((a, idx) => idx !== i && idx !== i + 1 && !a.startsWith('--'));
  if (!file || required.length === 0) {
    return { code: 2, lines: ['Cách dùng: kiem-co-chay.mjs --json <bao-cao.json> <spec> [<spec> ...]'] };
  }
  let report;
  try {
    report = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    return { code: 1, lines: [`Không đọc được báo cáo JSON ${file}: ${e.message}`] };
  }
  const { errors, rows } = checkRequired(report, required);
  const lines = rows.map((r) => `  ${r.spec}: chạy ${r.ran}, bỏ qua ${r.skipped}`);
  if (errors.length > 0) return { code: 1, lines: [...lines, ...errors.map((e) => `LỖI ${e}`)] };
  return { code: 0, lines: ['OK: mọi spec bắt buộc đều có ca thực chạy.', ...lines] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = main(process.argv.slice(2));
  console.log(r.lines.join('\n'));
  process.exit(r.code);
}
