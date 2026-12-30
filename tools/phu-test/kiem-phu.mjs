// Kiểm bảng phủ test: node tools/phu-test/kiem-phu.mjs [thư-mục-gốc]
// Đọc tools/phu-test/app.json và tools/phu-test/quan-tri-may-chu.json, mỗi tệp:
//   {"features":[{"id","source","route"?,"tests":[...],"thieu"?}], "boQua":[{"source","lyDo"}]}
// (source và tests có thể là chuỗi hoặc mảng chuỗi; đường dẫn tính từ gốc repo, dấu /).
// ĐỎ khi: thiếu tệp khai báo; id trống/trùng; tệp source hoặc tests không tồn tại; tests rỗng
// (trừ khi có "thieu":"lý do" thì chỉ cảnh báo); hoặc có tệp nguồn mới chưa khai báo:
//   - apps/gateway/src/routes/**/*.ts
//   - màn quản trị: apps/admin/src/**/*Page.tsx và *Workspace.tsx
//   - màn app: apps/host-shell/src/screens/** và apps/mfe-*/src/screens/**
// (không tính *.test.*, *.d.ts). Tệp không phải màn/route khai trong "boQua" kèm "lyDo"
// ("source" kết thúc bằng "/" hoặc "/**" nghĩa là cả thư mục).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DECLARATION_FILES = ['tools/phu-test/app.json', 'tools/phu-test/quan-tri-may-chu.json'];

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.turbo', 'coverage', 'test-results']);

const toPosix = (p) => String(p).replace(/\\/g, '/').replace(/^\.\//, '');
const asList = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const isTestFile = (p) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(p) || /\.d\.ts$/.test(p);

/** Liệt kê tệp (đường dẫn tương đối, dấu /) dưới thư mục `dir` của root. */
export function walk(root, dir) {
  const abs = join(root, dir);
  if (!existsSync(abs)) return [];
  const out = [];
  for (const name of readdirSync(abs)) {
    if (SKIP_DIRS.has(name)) continue;
    const rel = `${dir}/${name}`;
    const st = statSync(join(root, rel));
    if (st.isDirectory()) out.push(...walk(root, rel));
    else out.push(rel);
  }
  return out;
}

/** Tệp nguồn bắt buộc phải khai báo. */
export function requiredSources(root) {
  const res = [];
  const ts = (p) => /\.tsx?$/.test(p) && !isTestFile(p);
  for (const f of walk(root, 'apps/gateway/src/routes')) if (ts(f)) res.push(f);
  // Component ngoài screens/: có test cạnh tệp (X.test.tsx) thì coi như đã phủ, không thì phải khai báo.
  // So tên không phân biệt hoa thường (motivation.test.tsx cho Motivation.tsx), cho cùng kết quả trên Windows và Linux.
  const hasSibling = (f) => {
    const cut = f.lastIndexOf('/');
    const want = f.slice(cut + 1).replace(/\.tsx$/, '.test.tsx').toLowerCase();
    return readdirSync(join(root, f.slice(0, cut))).some((n) => n.toLowerCase() === want);
  };
  const component = (f) => /\.tsx$/.test(f) && !isTestFile(f) && !hasSibling(f);
  for (const f of walk(root, 'apps/admin/src')) if (ts(f) && (/(Page|Workspace)\.tsx$/.test(f) || component(f))) res.push(f);
  for (const f of walk(root, 'apps/host-shell/src/screens')) if (ts(f)) res.push(f);
  const apps = existsSync(join(root, 'apps')) ? readdirSync(join(root, 'apps')) : [];
  for (const a of apps.filter((n) => n.startsWith('mfe-')).sort()) {
    for (const f of walk(root, `apps/${a}/src`)) if ((f.startsWith(`apps/${a}/src/screens/`) && ts(f)) || component(f)) res.push(f);
  }
  return res.sort();
}

function skipMatches(entrySource, file) {
  const s = toPosix(entrySource);
  if (s.endsWith('/**')) return file.startsWith(s.slice(0, -2));
  if (s.endsWith('/')) return file.startsWith(s);
  return file === s;
}

/** Logic chính. `data` = mảng { file, json } đã đọc; trả { errors, warnings, ok }. */
export function kiemPhu(root, data) {
  const errors = [];
  const warnings = [];
  const declared = new Set();
  const skips = [];
  const ids = new Map();

  for (const { file, json } of data) {
    if (!json || !Array.isArray(json.features)) {
      errors.push(`${file}: thiếu mảng "features".`);
      continue;
    }
    json.features.forEach((f, i) => {
      const label = `${file} › ${f?.id || `#${i}`}`;
      if (!f || typeof f.id !== 'string' || f.id.trim() === '') {
        errors.push(`${file} › #${i}: thiếu "id".`);
        return;
      }
      if (ids.has(f.id)) errors.push(`${label}: id trùng với ${ids.get(f.id)}.`);
      else ids.set(f.id, file);

      const sources = asList(f.source).map(toPosix);
      if (sources.length === 0) errors.push(`${label}: thiếu "source".`);
      for (const s of sources) {
        declared.add(s);
        if (!existsSync(join(root, s))) errors.push(`${label}: tệp source không tồn tại: ${s}`);
      }
      const tests = asList(f.tests).map(toPosix);
      const thieu = typeof f.thieu === 'string' && f.thieu.trim() !== '';
      if (tests.length === 0) {
        if (thieu) warnings.push(`${label}: chưa có test (thieu: ${f.thieu})`);
        else errors.push(`${label}: "tests" rỗng và không có "thieu" giải thích.`);
      }
      for (const t of tests) {
        if (!existsSync(join(root, t))) errors.push(`${label}: tệp test không tồn tại: ${t}`);
      }
    });
    for (const [i, b] of (json.boQua ?? []).entries()) {
      if (!b || typeof b.source !== 'string' || typeof b.lyDo !== 'string' || b.lyDo.trim() === '') {
        errors.push(`${file} › boQua[${i}]: cần "source" và "lyDo".`);
        continue;
      }
      skips.push(b.source);
    }
  }

  for (const f of requiredSources(root)) {
    if (declared.has(f)) continue;
    if (skips.some((s) => skipMatches(s, f))) continue;
    errors.push(`Tệp nguồn chưa khai báo (thêm vào "features" hoặc "boQua"): ${f}`);
  }
  return { errors, warnings, ok: errors.length === 0 };
}

export function run(root = resolve(fileURLToPath(new URL('../..', import.meta.url)))) {
  const data = [];
  const errors = [];
  for (const file of DECLARATION_FILES) {
    const abs = join(root, file);
    if (!existsSync(abs)) {
      errors.push(`Thiếu tệp khai báo: ${file}`);
      continue;
    }
    try {
      data.push({ file, json: JSON.parse(readFileSync(abs, 'utf8')) });
    } catch (e) {
      errors.push(`${file}: JSON hỏng (${e.message})`);
    }
  }
  const r = kiemPhu(root, data);
  const all = [...errors, ...r.errors];
  const lines = [
    ...r.warnings.map((w) => `CẢNH BÁO ${w}`),
    ...all.map((e) => `LỖI ${e}`),
    all.length === 0 ? `OK: bảng phủ khớp mã nguồn (${r.warnings.length} cảnh báo).` : `ĐỎ: ${all.length} lỗi.`,
  ];
  return { ok: all.length === 0, lines };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = run(process.argv[2] ? resolve(process.argv[2]) : undefined);
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
