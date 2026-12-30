/**
 * Diễn tập cục bộ PostgreSQL 16, không nhận URL/đường dẫn của người vận hành.
 * Sau khi build Gateway, xem docs/van-hanh/BACKUP.md. Không chạy như dịch vụ.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { encodeWav } from '@vietlearning/audio-dsp';

// Không đọc giá trị cấu hình thật, không nhận cả URL localhost từ ngoài.
// Từ chối trước khi tạo thư mục, khởi động Postgres hoặc nạp Gateway.
const externalConfig = [
  'DATABASE_URL', 'DATABASE_URL_UNPOOLED', 'BACKUP_DATABASE_URL', 'RESTORE_DATABASE_URL', 'TEST_DATABASE_URL',
  'PGHOST', 'PGHOSTADDR', 'PGPORT', 'PGUSER', 'PGDATABASE', 'PGPASSWORD', 'PGPASSFILE', 'PGSERVICE', 'PGSERVICEFILE',
  'PGOPTIONS', 'PGDATA', 'PG_DUMP', 'PG_RESTORE', 'BACKUP_DIR', 'BLOB_DIR', 'BLOB_PROVIDER', 'TTS_AUDIO_DIR', 'MEDIA_DIR',
  'DOTENV_CONFIG_PATH', 'DOTENV_KEY', 'BECUTIT_ENV_FILE'
];
if (process.argv.length !== 2 || process.env.NODE_ENV === 'production' || externalConfig.some(k => Object.hasOwn(process.env, k))) {
  console.error('Dừng diễn tập: cần môi trường trống và không nhận tham số. Xem BACKUP.md.');
  process.exit(2);
}
const gateway = fileURLToPath(new URL('../', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const secret = () => randomBytes(24).toString('hex');
const port = randomInt(50000, 64000);
const password = secret();
const address = 'postgresql://qa:' + password + '@127.0.0.1:' + port + '/';
const admin = address + 'postgres', source = address + 'qa_source', target = address + 'qa_recovery';
function local(url) {
  if (![admin, source, target].includes(url) || new URL(url).hostname !== '127.0.0.1') throw Error('Sai đích diễn tập.');
  return url;
}
const work = mkdtempSync(join(tmpdir(), 'cutit-restore-'));
const data = join(work, 'pg'), pass = join(work, 'pw');
const backup = join(work, 'backup'), copy = join(work, 'copy');
const objects = join(work, 'objects'), restored = join(work, 'restored');
const env = { PATH: process.env.PATH, HOME: work, LANG: 'C', TZ: 'UTC', NODE_ENV: 'test',
  DOTENV_CONFIG_PATH: join(work, 'empty.env'), BECUTIT_ENV_FILE: join(work, 'empty.env') };
const jwt = secret();
const at = new Date().toISOString(), day = at.slice(0, 10);
const events = [
  { type: 'xp.add', source: 'lesson', amount: 18, day, lessonId: 'u1l1' },
  { type: 'lesson.progress', lessonId: 'u1l1', status: 'completed', score: 75 },
  { type: 'activity.set', day, seconds: 240 },
  { type: 'srs.upsert', card: { itemRef: 'd:5', front: 'thìa', back: 'muỗng', source: 'dialect', ease: 250,
    intervalDays: 1, repetitions: 1, dueAt: at } }
].map(event => ({ ...event, at, clientEventId: randomUUID() }));
const wav = Buffer.from(encodeWav(new Float32Array(1600))); // 100 ms im lặng, không dùng giọng
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><circle r="1"/></svg>');
const audioKey = sha(wav), imageKey = sha(svg);

function run(command, args, extra = {}, expectedError) {
  const r = spawnSync(command, args, { cwd: gateway, env: { ...env, ...extra }, encoding: 'utf8', timeout: 60_000 });
  if (r.error) throw r.error;
  const output = (r.stdout + r.stderr).replaceAll(password, '[redacted]');
  if (expectedError) {
    assert.equal(r.status, 1, 'Lệnh phải bị từ chối: ' + expectedError);
    assert.ok(expectedError.test(output), 'Không đúng lý do từ chối dự kiến.');
  } else {
    assert.equal(r.status, 0, 'Lỗi bước ' + command + ' (không in đầu ra của tiến trình con).');
  }
  return output;
}

function files(dir) {
  const pairs = [];
  for (const name of readdirSync(dir, { recursive: true }).sort()) {
    const path = join(dir, name);
    if (statSync(path).isFile()) pairs.push([name, sha(readFileSync(path))]);
  }
  return pairs;
}

async function database(url, action) {
  const sql = postgres(local(url), { max: 1, onnotice: () => {} });
  try {
    const [info] = await sql`select current_setting('data_directory') as dir, host(inet_server_addr()) as ip`;
    assert.equal(info.ip, '127.0.0.1');
    assert.equal(info.dir, data);
    return await action(sql);
  } finally { await sql.end(); }
}

// Chỉ dùng cho cơ sở dữ liệu giả rất nhỏ. Không xuất hàng, token hoặc băm từng người vào báo cáo.
const snapshot = url => database(url, async sql => {
  const tables = await sql`select schemaname, tablename from pg_tables
    where schemaname in ('public', 'drizzle') order by schemaname, tablename`;
  const result = {};
  for (const { schemaname, tablename } of tables) {
    const rows = await sql`select to_jsonb(t)::text as row from ${sql(schemaname)}.${sql(tablename)} as t order by 1`;
    result[tablename] = { n: rows.length, digest: sha(JSON.stringify(rows.map(r => r.row))) };
  }
  return result;
});

async function exercise() {
  await database(admin, async sql => {
    await sql`create database qa_source`;
    await sql`create database qa_recovery`;
  });
  const { createDbProvider, schema } = await import('../dist/db/client.js');
  const { publish } = await import('../dist/services/content/publish.js');
  const { allocateId } = await import('../dist/services/content/repo.js');
  const { seedFromBundled } = await import('../dist/services/content/seed.js');
  const { FsBlobStore } = await import('../dist/services/blob/fsBlobStore.js');
  const { FileAudioStore } = await import('../dist/services/tts/audioStore.js');
  const { makeApp, guest } = await import('../test/helpers.mjs');
  const build = async (url, dir, seed) => {
    const db = createDbProvider({ DATABASE_URL: local(url), PGLITE_DIR: 'memory://' });
    const blob = new FsBlobStore(dir);
    try {
      if (seed) {
        const audio = new FileAudioStore(join(work, 'sample'));
        await audio.write(audioKey, wav);
        await audio.writeJson('packs/u1-north.json', { version: 1, pack: 'u1', dialect: 'north', model: 'qa', voice: 'silence', items: { 'xin chào': audioKey } });
        const conn = await db.get();
        const now = new Date();
        const seeded = await seedFromBundled(conn, { now, blob, audioDir: audio.dir });
        assert.equal(seeded.skipped, false);
        assert.equal(seeded.audio, 1);
        const imageFile = imageKey + '.svg';
        await blob.put('content/media/' + imageFile, Readable.from(svg), { contentType: 'image/svg+xml', maxBytes: svg.length });
        const imageId = await allocateId(conn, 'media');
        await conn.insert(schema.contentEntries).values({
          id: imageId,
          kind: 'media',
          rev: 1,
          status: 'approved',
          origin: 'seed',
          doc: {
            id: imageId,
            kind: 'image',
            source: 'other',
            altVi: 'Hình mẫu diễn tập',
            altEn: 'Restore smoke sample',
            file: imageFile,
            reviewed: true
          },
          editedAt: now,
          reviewedAt: now
        });
        const result = await publish(conn, blob, { actorUserId: null, now });
        if (!result.ok) throw new Error('Phát hành bản đầu bị chặn: ' + JSON.stringify('errors' in result ? result.errors.slice(0, 5) : result));
        assert.equal(result.version, 1);
      }
      const app = await makeApp({ JWT_SECRET: jwt, BLOB_DIR: dir, TTS_AUDIO_DIR: join(work, 'empty-tts'), MEDIA_DIR: join(work, 'empty-media') },
        { db, blob, llm: null, tts: null, stt: null, push: { provider: null } });
      await app.contentReady;
      return app;
    } catch (e) { await db.close(); throw e; }
  };
  const request = async (app, url, payload, headers, status = 200) => {
    const result = await app.inject({ method: payload ? 'POST' : 'GET', url, payload, headers });
    assert.equal(result.statusCode, status, url + ' trả ' + result.statusCode);
    return result;
  };
  const sync = async (app, headers, events) => (await request(app, '/v1/sync', { events }, headers)).json();
  const app = await build(source, objects, true);
  let token, baseline;
  try {
    const learner = await guest(app);
    token = learner.body.refreshToken;
    const first = await sync(app, learner.headers, events);
    assert.equal(first.accepted.length, events.length);
    assert.equal(first.snapshot.xp.total, 18);
    baseline = first.snapshot;
  } finally { await app.close(); }

  // Đóng Gateway trước khi chụp để DB và kho tệp cùng mốc, không có luồng ghi nền.
  const before = await snapshot(source);
  assert.equal(before.users.n, 1);
  assert.equal(before.content_audio.n, 1);
  assert.equal(before.content_releases.n, 1);
  const script = (name, args, to, fail) => run(process.execPath, ['--import', 'tsx', 'scripts/' + name + '.ts', ...args],
    { DATABASE_URL: local(source), BACKUP_DIR: backup, ...(to && { RESTORE_DATABASE_URL: local(to) }) }, fail);
  script('backup-db', []);
  const name = readdirSync(backup).find(n => /^becutit-\d{8}T\d{6}Z\.dump$/.test(n));
  assert.ok(name);
  const original = files(objects);
  const copyNew = (from, to) => {
    assert.ok(!existsSync(to), 'Không ghi đè thư mục có sẵn.');
    cpSync(from, to, { recursive: true, force: false, errorOnExist: true });
  };
  copyNew(objects, join(backup, 'objects'));
  copyNew(backup, copy);
  const file = join(copy, name);
  const checksum = readFileSync(file + '.sha256', 'utf8').trim();
  const verify = bytes => assert.equal(sha(bytes) + '  ' + name, checksum);
  verify(readFileSync(file));
  const damaged = readFileSync(file);
  damaged[0] ^= 1;
  assert.throws(() => verify(damaged), assert.AssertionError);
  assert.deepEqual(files(join(copy, 'objects')), original);
  const restore = (to, failure) => script('restore-test', ['--file', file], to, failure);
  restore(source, /trỏ vào DB chính/);
  assert.deepEqual(await snapshot(source), before);
  const report = restore(target);
  const match = report.match(/ĐẠT: khôi phục [\d.]+ s, \d+ migration/);
  assert.ok(match);
  assert.deepEqual(await snapshot(target), before);
  restore(target, /pg_restore thoát với mã/);
  assert.deepEqual(await snapshot(target), before);
  console.log(name, statSync(file).size, 'bytes;', match[0], '; bảng khớp:', Object.keys(before).length);

  const recovered = await build(target, restored, false);
  try {
    assert.equal((await request(recovered, '/healthz')).json().status, 'healthy');
    const audio = '/audio/' + audioKey + '.wav';
    await request(recovered, audio, undefined, undefined, 404); // DB và healthz tốt chưa có nghĩa là đủ tệp
    console.log('DB khớp và /healthz trả 200; âm thanh vẫn trả 404 trước khi khôi phục tệp.');
    copyNew(join(copy, 'objects'), restored);
    assert.deepEqual(files(restored), original);
    const manifest = (await request(recovered, '/v1/content/manifest')).json();
    assert.equal(manifest.version, 1);
    const packs = [manifest.shared, ...Object.values(manifest.units)];
    for (const pack of packs) {
      assert.equal(sha((await request(recovered, '/v1/content/packs/' + pack.hash + '.json')).rawPayload), pack.hash);
    }
    assert.equal(sha((await request(recovered, audio)).rawPayload), audioKey);
    assert.equal((await request(recovered, '/audio/packs/u1-north.json')).json().items['xin chào'], audioKey);
    assert.equal(sha((await request(recovered, '/media/' + imageKey + '.svg')).rawPayload), imageKey);
    await request(recovered, '/v1/sync', { events: [] }, undefined, 401);
    const refresh = (await request(recovered, '/v1/auth/refresh', { refreshToken: token })).json();
    const headers = { authorization: 'Bearer ' + refresh.accessToken };
    const replay = await sync(recovered, headers, events);
    assert.equal(replay.accepted.length, 0);
    assert.deepEqual(new Set(replay.duplicates), new Set(events.map(e => e.clientEventId)));
    // Không kết xuất snapshot có thể chứa thông tin phiên vào log lỗi.
    assert.equal(sha(JSON.stringify(replay.snapshot)), sha(JSON.stringify(baseline)));
    assert.equal(replay.snapshot.activity[day], 240);
    assert.equal(replay.snapshot.lessons[0].bestScore, 75);
    assert.equal(replay.snapshot.srs[0].repetitions, 1);
    const pending = [{ type: 'xp.add', source: 'review', day, at, clientEventId: randomUUID(), amount: 1 }];
    assert.equal((await sync(recovered, headers, pending)).snapshot.xp.total, 19);
    assert.equal((await sync(recovered, headers, pending)).snapshot.xp.total, 19);
    console.log('Khớp', original.length, 'tệp,', packs.length, 'gói, WAV và SVG; phiên, bài, thời gian, SRS và XP 18 → 19 → 19 đạt.');
  } finally { await recovered.close(); }
}

const old = process.cwd();
try {
  process.chdir(work);
  writeFileSync(env.DOTENV_CONFIG_PATH, '', { flag: 'wx', mode: 0o600 });
  process.env.BECUTIT_ENV_FILE = env.BECUTIT_ENV_FILE;
  process.env.DOTENV_CONFIG_PATH = env.DOTENV_CONFIG_PATH;
  for (const tool of ['initdb', 'pg_ctl', 'pg_dump', 'pg_restore']) {
    const version = run(tool, ['--version']).trim();
    assert.match(version, /\(PostgreSQL\) 16\./);
    console.log(version);
  }
  writeFileSync(pass, password + '\n', { mode: 0o600 });
  run('initdb', ['-D', data, '--no-locale', '--encoding=UTF8', '-U', 'qa', '--auth-local=reject', '--auth-host=scram-sha-256', '--pwfile=' + pass]);
  run('pg_ctl', ['-D', data, '-l', join(work, 'pg.log'), '-o',
    "-h 127.0.0.1 -p " + port + " -c unix_socket_directories='' -c shared_buffers=16MB -c max_connections=20", '-w', 'start']);
  await exercise();
} finally {
  process.chdir(old);
  if (existsSync(join(data, 'postmaster.pid'))) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
  rmSync(work, { recursive: true, force: true });
  assert.equal(existsSync(work), false);
}
