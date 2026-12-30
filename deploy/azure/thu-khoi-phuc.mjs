// Thử khôi phục bản sao lưu trên Azure vào PGlite tạm. Chỉ ĐỌC Azure; không chạm Neon, không chạm kho tệp đang chạy.
// Chạy trên máy chủ: sudo nice node thu-khoi-phuc.mjs <YYYYMMDDTHHMMSSZ>  (docs/van-hanh/BACKUP.md §4). Chỉ in số đếm, tự xóa thư mục tạm.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
const R = '/opt/becutit/current/apps/gateway';
const { PGlite } = await import(`${R}/node_modules/@electric-sql/pglite/dist/index.js`);
const URL0 = readFileSync('/etc/becutit/backup.env', 'utf8').match(/^BACKUP_AZURE_CONTAINER_URL=(.*)$/m)[1].replace(/["']/g, '').replace(/\/+$/, '');
const tok = (await (await fetch('http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fstorage.azure.com%2F', { headers: { metadata: 'true' } })).json()).access_token;
const H = { authorization: `Bearer ${tok}`, 'x-ms-version': '2023-11-03' };
const work = mkdtempSync('/var/tmp/khoi-phuc-thu-');
const get = async (name) => {
  const res = await fetch(`${URL0}/ngay/${name}`, { headers: H });
  if (!res.ok) throw new Error(`tải ${name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const ok = createHash('sha256').update(buf).digest('hex') === res.headers.get('x-ms-meta-sha256');
  console.log(`${name}: ${buf.length} byte, sha256 ${ok ? 'KHỚP' : 'SAI'}`);
  if (!ok) throw new Error('sha256 sai');
  writeFileSync(`${work}/${name}`, buf, { mode: 0o600 });
  return `${work}/${name}`;
};
// Bị ngắt giữa chừng (Ctrl-C, đứt SSH) cũng phải xóa bản chép dữ liệu thật.
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { rmSync(work, { recursive: true, force: true }); process.exit(130); });
const count = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length;
try {
  const stamp = process.argv[2];
  const dump = await get(`becutit-${stamp}.dump`);
  const t0 = Date.now();
  execFileSync('pg_restore', ['--no-owner', '--no-privileges', '-f', `${work}/p.sql`, dump]);
  const db = new PGlite();
  console.log('PGlite:', (await db.query('show server_version')).rows[0].server_version);
  let sql = [], copy = null, data = [];
  const flush = async () => { const s = sql.join('\n'); sql = []; if (s.replace(/^--.*$/gm, '').trim()) await db.exec(s); };
  for (const line of readFileSync(`${work}/p.sql`, 'utf8').split('\n')) {
    if (copy) {
      if (line === '\\.') { await db.query(copy, [], { blob: new Blob([data.map((l) => l + '\n').join('')]) }); copy = null; data = []; }
      else data.push(line);
    } else if (/^COPY .* FROM stdin;$/.test(line)) { await flush(); copy = line.replace(/FROM stdin;$/, "FROM '/dev/blob';"); }
    else if (!line.startsWith('\\') && !/^SET transaction_timeout/.test(line)) sql.push(line);
  }
  await flush();
  await db.exec('set search_path to public');
  const mig = (await db.query('select count(*)::int n from drizzle.__drizzle_migrations')).rows[0].n;
  const journal = JSON.parse(readFileSync(`${R}/drizzle/meta/_journal.json`, 'utf8')).entries.length;
  const tables = (await db.query("select table_name t from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1")).rows;
  let total = 0; const out = [];
  for (const { t } of tables) { const n = (await db.query(`select count(*)::int n from public."${t}"`)).rows[0].n; total += n; out.push(`${t}=${n}`); }
  const fk = (await db.query("select count(*)::int n from pg_constraint where contype='f'")).rows[0].n;
  console.log(`KHÔI PHỤC DB xong ${((Date.now() - t0) / 1000).toFixed(1)} s: ${mig} migration (bản đang chạy có ${journal}), ${tables.length} bảng, ${total} dòng, ${fk} khóa ngoại`);
  console.log(out.filter((s) => /^(users|refresh_tokens|srs_cards|xp_events|daily_activity|learner_progress|friendships|audit_events)=/.test(s)).join(' '));
  await db.close();
  const tar = await get(`becutit-${stamp}.tep.tar.gz`);
  mkdirSync(`${work}/tep`);
  execFileSync('tar', ['-xzf', tar, '-C', `${work}/tep`]);
  console.log(`KHO TỆP giải nén được ${count(`${work}/tep`)} tệp`);
  const blob = readFileSync('/etc/becutit/gateway.env', 'utf8').match(/^BLOB_DIR=(.*)$/m)?.[1].replace(/["']/g, '');
  if (blob) console.log(`kho tệp đang chạy (chỉ đếm): ${count(blob)} tệp`);
} finally {
  rmSync(work, { recursive: true, force: true });
  console.log('đã xóa thư mục tạm', work);
}
