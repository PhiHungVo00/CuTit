// Hàm dùng chung của `snapshot.mjs` và bài kiểm: băm nội dung, ráp bundle từ gói, chia bundle ra tệp JSON.
// Không phụ thuộc gói ngoài (chỉ node:*), để chạy được ở CI không cài gì thêm.
import { createHash } from 'node:crypto';

/** JSON ổn định: khóa sắp xếp, không khoảng trắng. Phải giống `stableStringify` ở apps/gateway/src/services/content/publish.ts. */
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/** Các trường mục (ngoài `course`) của ContentBundle, theo thứ tự bundle. */
export const ITEM_FIELDS = ['words', 'sentences', 'letters', 'rimes', 'syllables', 'media', 'situations', 'stories', 'dialogues'];

/**
 * sha256 của JSON ổn định của một ContentBundle. Danh sách mục được sắp theo mã trước khi băm (thứ tự mục không có nghĩa,
 * và bundle ráp từ gói không giữ thứ tự tệp); thứ tự unit giữ nguyên vì nó là thứ tự lộ trình.
 */
export function contentHash(bundle) {
  const canon = { course: bundle.course };
  for (const f of ITEM_FIELDS) canon[f] = [...bundle[f]].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return sha256(stableStringify(canon));
}

/**
 * Ráp ContentBundle từ manifest + các gói đã tải (`packs`: hash → đối tượng JSON). Giữ thứ tự unit theo `order`,
 * kiểm băm của thân gói thô (`bodies`: hash → chuỗi) nếu có.
 */
export function assembleBundle(manifest, packs) {
  const units = Object.entries(manifest.units).sort((a, b) => a[1].order - b[1].order);
  const bundle = { course: { id: 'vi-a1', units: [] } };
  for (const f of ITEM_FIELDS) bundle[f] = [];
  const add = (items) => {
    for (const f of ITEM_FIELDS) bundle[f].push(...(items?.[f] ?? []));
  };
  for (const [, u] of units) {
    const pack = packs.get(u.hash);
    if (!pack) throw new Error(`thiếu gói ${u.hash}`);
    bundle.course.units.push(pack.unit);
    add(pack.items);
  }
  const shared = packs.get(manifest.shared.hash);
  if (!shared) throw new Error(`thiếu gói dùng chung ${manifest.shared.hash}`);
  add(shared);
  return bundle;
}

const numKey = (id) => {
  const m = /^[a-z]+-?(\d+)/i.exec(id);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
};

/** Giữ thứ tự mục theo tệp cũ (`prevIds`); mục mới nối cuối theo số trong mã. */
export function orderLike(items, prevIds) {
  const rank = new Map(prevIds.map((id, i) => [id, i]));
  return [...items].sort((a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id) : Infinity;
    const rb = rank.has(b.id) ? rank.get(b.id) : Infinity;
    if (ra !== rb) return ra < rb ? -1 : 1;
    return numKey(a.id) - numKey(b.id);
  });
}

/** Tên tệp (tương đối `packages/content/src/data/`) → nội dung, theo cách chia tệp hiện có. */
export function splitToFiles(bundle, prevIdsByFile = {}) {
  const files = new Map();
  const put = (name, items) => files.set(name, orderLike(items, prevIdsByFile[name] ?? []));
  for (const unit of bundle.course.units) files.set(`course/unit-${unit.id.replace(/^u/, '')}.json`, unit);
  // câu cũ `s*` ở data/sentences.json, câu của khóa học `cs*` ở data/course/sentences.json
  put('sentences.json', bundle.sentences.filter((s) => !s.id.startsWith('cs')));
  put('course/sentences.json', bundle.sentences.filter((s) => s.id.startsWith('cs')));
  for (const f of ['words', 'letters', 'rimes', 'syllables', 'media', 'situations', 'stories', 'dialogues']) put(`course/${f}.json`, bundle[f]);
  return files;
}

/** Bảng build tối thiểu chỉ giữ mục > 0 (mục vắng = 0), để gói đầu của app không phải mang cả bảng toàn số 0. */
export const sparse = (m) => Object.fromEntries(Object.entries(m).filter(([, v]) => v > 0));
