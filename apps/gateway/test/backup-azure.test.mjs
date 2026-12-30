import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { backupToAzure } from '../dist/scripts/backup-azure.js';
import { directDatabaseUrl } from '../dist/services/backup/backup.js';

/** S0.2 — sao lưu DB và kho tệp hằng ngày sang Azure Blob bằng danh tính của máy ảo. Mọi máy chủ ở đây đều giả. */

const NOW = new Date('2026-12-24T19:00:00Z');

async function setup({ dump = 'echo "du lieu gia" > "$out"', uploadStatus = 201 } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'saoluu-'));
  const blobs = join(dir, 'blobs');
  await mkdir(join(blobs, 'chat'), { recursive: true });
  await mkdir(join(blobs, '.tmp'));
  await writeFile(join(blobs, 'chat', 'anh.webp'), 'anh');
  const pgDump = join(dir, 'pg_dump');
  await writeFile(pgDump, `#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = --file ] && out="$2"; shift; done\necho "$PGHOST" > "${dir}/host"\n${dump}\n`);
  await chmod(pgDump, 0o755);
  const work = join(dir, 'work');
  await mkdir(work);
  const calls = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      calls.push({ method: req.method, url: req.url, headers: req.headers, body });
      if (req.url.startsWith('/metadata/')) return res.end(JSON.stringify({ access_token: 'the-tam' }));
      if (req.url === '/ping') return res.end();
      res.writeHead(uploadStatus).end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    calls,
    work,
    dir,
    run: (over = {}) =>
      backupToAzure({
        databaseUrl: 'postgres://u:mat-khau@ep-a-pooler.vung.neon.tech/db?sslmode=require',
        blobDir: blobs,
        containerUrl: `${base}/backup`,
        imdsUrl: base,
        pingUrl: `${base}/ping`,
        workDir: work,
        pgDump,
        now: NOW,
        log: () => {},
        ...over
      }),
    close: async () => {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      await rm(dir, { recursive: true });
    }
  };
}

test('đẩy bản DB và kho tệp lên kho riêng, có mã kiểm nội dung, rồi báo đã xong', async () => {
  const s = await setup();
  try {
    await s.run();
    const [token, ...rest] = s.calls;
    assert.equal(token.headers.metadata, 'true');
    assert.match(token.url, /resource=https%3A%2F%2Fstorage\.azure\.com/);
    const puts = rest.filter((c) => c.method === 'PUT');
    assert.deepEqual(puts.map((c) => c.url), ['/backup/ngay/becutit-20261224T190000Z.dump', '/backup/ngay/becutit-20261224T190000Z.tep.tar.gz']);
    for (const p of puts) {
      assert.equal(p.headers.authorization, 'Bearer the-tam');
      assert.equal(p.headers['x-ms-blob-type'], 'BlockBlob');
      assert.equal(p.headers['if-none-match'], '*', 'không bao giờ ghi đè bản đã có');
      assert.equal(p.headers['content-md5'], createHash('md5').update(p.body).digest('base64'));
      assert.equal(p.headers['x-ms-meta-sha256'], createHash('sha256').update(p.body).digest('hex'));
    }
    assert.equal(puts[0].body.toString(), 'du lieu gia\n');
    assert.equal(s.calls.at(-1).url, '/ping');
    assert.deepEqual(await readdir(s.work), [], 'không để bản sao lại trên máy chủ');
  } finally {
    await s.close();
  }
});

test('pg_dump lỗi: không đẩy gì, không báo xong, dọn tệp dở', async () => {
  const s = await setup({ dump: 'echo do > "$out"; exit 1' });
  try {
    await assert.rejects(s.run());
    assert.equal(s.calls.filter((c) => c.method === 'PUT' || c.url === '/ping').length, 0);
    assert.deepEqual(await readdir(s.work), []);
  } finally {
    await s.close();
  }
});

test('Azure từ chối: báo lỗi có mã HTTP, không lộ thẻ truy cập hay mật khẩu, không báo xong', async () => {
  const s = await setup({ uploadStatus: 403 });
  try {
    await assert.rejects(s.run(), (err) => {
      assert.match(err.message, /403/);
      assert.doesNotMatch(err.stack, /the-tam|mat-khau/);
      return true;
    });
    assert.equal(s.calls.filter((c) => c.url === '/ping').length, 0);
  } finally {
    await s.close();
  }
});

test('Neon: đổi host pooled sang host trực tiếp cho pg_dump, giữ nguyên host khác', () => {
  assert.equal(new URL(directDatabaseUrl('postgres://u:p@ep-a-pooler.vung.neon.tech/db?sslmode=require')).hostname, 'ep-a.vung.neon.tech');
  assert.equal(new URL(directDatabaseUrl('postgres://u:p@may.local/db')).hostname, 'may.local');
});

test('chạy qua liên kết như /opt/becutit/current vẫn nhận lệnh (thiếu cấu hình thì thoát mã 2, không im lặng)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lienket-'));
  try {
    await symlink(fileURLToPath(new URL('../dist', import.meta.url)), join(dir, 'current'));
    const r = spawnSync(process.execPath, [join(dir, 'current', 'scripts', 'backup-azure.js')], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /BACKUP_AZURE_CONTAINER_URL/);
  } finally {
    await rm(dir, { recursive: true });
  }
});
