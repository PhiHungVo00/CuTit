#!/usr/bin/env node
// Ảnh chụp bản phát hành làm bản mang sẵn của app.
//   pnpm content:snapshot --from <gateway-url>   tải manifest + gói, kiểm băm, ghi đè data/**, ghi release.json
//   pnpm content:snapshot --from-bundled         chỉ tính release.json từ dữ liệu đang có (không cần Gateway)
// Lỗi mạng hay sai băm thì không ghi tệp nào.
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { assembleBundle, contentHash, sha256, sparse, splitToFiles } from './lib.mjs';

const root = new URL('../../', import.meta.url);
const dataDir = new URL('packages/content/src/data/', root);
const { values } = parseArgs({ options: { from: { type: 'string' }, 'from-bundled': { type: 'boolean' } } });
if (!values.from === !values['from-bundled']) {
  console.error('Dùng: pnpm content:snapshot --from <gateway-url> | --from-bundled');
  process.exit(2);
}

const readJson = async (rel) => JSON.parse(await readFile(new URL(rel, dataDir), 'utf8'));
const writeJson = (rel, v) => writeFile(new URL(rel, dataDir), `${JSON.stringify(v, null, 2)}\n`);

const { lessonMinAppBuild, refsMinAppBuild } = await import(new URL('packages/contracts/dist/course/index.js', root));

if (values['from-bundled']) {
  const { BUNDLED } = await import(new URL('packages/content/dist/index.js', root));
  const lessons = {};
  const testOut = {};
  for (const unit of BUNDLED.course.units) {
    for (const l of unit.lessons) lessons[l.id] = lessonMinAppBuild(l);
    testOut[unit.id] = refsMinAppBuild(unit.testOut ?? []);
  }
  let prev = {};
  try { prev = await readJson('release.json'); } catch { /* lần đầu */ }
  const hash = contentHash(BUNDLED);
  const release = {
    version: prev.version ?? 0,
    publishedAt: prev.contentHash === hash && prev.publishedAt ? prev.publishedAt : new Date().toISOString(),
    contentHash: hash,
    lessonMinBuilds: sparse(lessons),
    testOutMinBuilds: sparse(testOut)
  };
  await writeJson('release.json', release);
  console.log(`release.json: version ${release.version}, contentHash ${hash.slice(0, 12)}…`);
  process.exit(0);
}

// --- từ Gateway ---
const base = values.from.replace(/\/+$/, '');
const get = async (path) => {
  const res = await fetch(`${base}${path}`);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.text();
};
const manifest = JSON.parse(await get('/v1/content/manifest'));
const bodies = new Map();
for (const hash of new Set([...Object.values(manifest.units).map((u) => u.hash), manifest.shared.hash])) {
  const body = await get(`/v1/content/packs/${hash}.json`);
  if (sha256(body) !== hash) throw new Error(`gói ${hash} sai băm`);
  bodies.set(hash, JSON.parse(body));
}
const bundle = assembleBundle(manifest, bodies);

// thứ tự mục theo tệp hiện có, để diff chỉ là phần thật sự đổi
const prevIds = {};
const names = [...splitToFiles(bundle).keys()].filter((n) => !/unit-/.test(n));
for (const n of names) {
  try { prevIds[n] = (await readJson(n)).map((x) => x.id); } catch { /* tệp mới */ }
}
const files = splitToFiles(bundle, prevIds);
const lessons = {};
const testOut = {};
for (const [unitId, u] of Object.entries(manifest.units)) {
  Object.assign(lessons, u.lessons);
  testOut[unitId] = u.testOut;
}
const release = {
  version: manifest.version,
  publishedAt: manifest.publishedAt,
  contentHash: contentHash(bundle),
  lessonMinBuilds: sparse(lessons),
  testOutMinBuilds: sparse(testOut)
};
for (const [name, value] of files) await writeJson(name, value);
await writeJson('release.json', release);
console.log(`Đã ghi ${files.size} tệp, bản ${manifest.version}, contentHash ${release.contentHash.slice(0, 12)}…`);
