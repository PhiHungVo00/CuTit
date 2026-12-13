import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { BUNDLED, getCourse, setContentSource, speakableTexts } from '@vietlearning/content';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';
import { assertStationRate } from '../dist/services/content/stations.js';

function wav(seconds, sample = 0) {
  const size = seconds * 48_000;
  const data = Buffer.alloc(44 + size);
  data.write('RIFF', 0);
  data.writeUInt32LE(data.length - 8, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(24_000, 24);
  data.writeUInt32LE(48_000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(size, 40);
  data.writeInt16LE(sample, 44);
  return data;
}

function resultMultipart(data, wer = '0', needsHuman = 'false') {
  const boundary = 'cutit-station-test';
  const field = (key, value) => '--' + boundary + '\r\nContent-Disposition: form-data; name="' + key + '"\r\n\r\n' + value + '\r\n';
  const payload = Buffer.concat([
    Buffer.from(field('wer', wer) + field('needsHuman', needsHuman)
      + '--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="result.wav"\r\nContent-Type: audio/wav\r\n\r\n'),
    data, Buffer.from('\r\n--' + boundary + '--\r\n'),
  ]);
  return { payload, headers: { 'content-type': 'multipart/form-data; boundary=' + boundary } };
}

test('mã trạm: cấp một lần, claim không trùng, kết quả vào hàng chờ duyệt, thu hồi thì khóa', async () => {
  setContentSource(BUNDLED);
  const dir = await mkdtemp(join(tmpdir(), 'tts-station-'));
  const ctx = await makeAdminApp({ BLOB_DIR: dir });
  try {
    const db = await ctx.db();
    async function staff(name, role) {
      await registerUser(ctx, name);
      await grant(ctx, name, role);
      return bearer((await enrollFully(ctx, name)).accessToken);
    }
    const owner = await staff('chu.app', 'owner');
    const editor = await staff('bien.tap', 'editor');
    const admin = (headers, method, path, payload) =>
      ctx.app.inject({ method, url: '/admin/v1/content' + path, headers, payload });
    const station = (token, method, path, payload) =>
      ctx.app.inject({ method, url: '/v1/station' + path, headers: { authorization: `Bearer ${token}` }, payload });

    // Chỉ owner cấp được mã trạm; editor bị chặn ở cả tạo, xem và thu hồi.
    assert.equal((await admin(editor, 'POST', '/stations', { name: 'Máy A' })).statusCode, 403);
    assert.equal((await admin(editor, 'GET', '/stations')).statusCode, 403);

    const created = await admin(owner, 'POST', '/stations', { name: 'Máy A' });
    assert.equal(created.statusCode, 201, created.body);
    const stationA = created.json();
    assert.match(stationA.token, /^bct_st_[A-Za-z0-9_-]{43}$/);
    const second = await admin(owner, 'POST', '/stations', { name: 'Máy B' });
    assert.equal(second.statusCode, 201, second.body);
    const stationB = second.json();

    // DB chỉ lưu băm sha256 của mã, không có mã gốc ở bất kỳ cột nào.
    const rows = await db.select().from(schema.ttsStations);
    assert.equal(rows.length, 2);
    assert.ok(!JSON.stringify(rows).includes(stationA.token));
    assert.ok(!JSON.stringify(rows).includes(stationB.token));
    const rowA = rows.find((row) => row.id === stationA.id);
    assert.equal(rowA.tokenHash, createHash('sha256').update(stationA.token).digest('hex'));

    // Danh sách không lộ mã gốc; có lần cuối hoạt động và trạng thái thu hồi.
    const listRes = await admin(owner, 'GET', '/stations');
    assert.equal(listRes.statusCode, 200);
    assert.ok(!listRes.body.includes(stationA.token));
    assert.equal(listRes.json().items.find((item) => item.id === stationA.id).lastUsedAt, null);

    // Mã trạm không dùng được vào API quản trị.
    assert.equal((await admin({ authorization: `Bearer ${stationA.token}` }, 'GET', '/items')).statusCode, 401);
    // Mã sai -> 401.
    assert.equal((await station('bct_st_' + 'x'.repeat(43), 'POST', '/jobs/claim')).statusCode, 401);

    // Đưa hai văn bản vào hàng chờ (giống AudioPanel/Task 12 vẫn làm).
    ctx.advance(1_000);
    const queued = await admin(editor, 'POST', '/audio/queue', { texts: ['cá', 'con mèo'], dialect: 'north' });
    assert.equal(queued.statusCode, 201, queued.body);
    const jobId = queued.json().id;

    // Hai lần claim song song: không trùng cùng một văn bản.
    const [claim1, claim2] = await Promise.all([
      station(stationA.token, 'POST', '/jobs/claim'),
      station(stationA.token, 'POST', '/jobs/claim'),
    ]);
    assert.equal(claim1.statusCode, 200, claim1.body);
    assert.equal(claim2.statusCode, 200, claim2.body);
    const claimed = [claim1.json().job, claim2.json().job].filter(Boolean);
    assert.equal(claimed.length, 1);
    assert.equal(new Set(claimed.map((job) => job.text)).size, claimed.length);
    assert.equal(claimed[0].id, jobId);
    assert.equal(claimed[0].text, 'cá');
    assert.equal(claimed[0].dialect, 'north');

    // Trạm khác không nộp được kết quả cho việc trạm này đang giữ.
    const wrong = resultMultipart(wav(1));
    assert.equal((await ctx.app.inject({
      method: 'POST', url: `/v1/station/jobs/${jobId}/result`,
      headers: { authorization: `Bearer ${stationB.token}`, ...wrong.headers }, payload: wrong.payload,
    })).statusCode, 403);

    // WAV không hợp lệ bị từ chối, việc vẫn còn giữ để nộp lại.
    const bad = resultMultipart(Buffer.from('ID3xxxx'));
    assert.equal((await ctx.app.inject({
      method: 'POST', url: `/v1/station/jobs/${jobId}/result`,
      headers: { authorization: `Bearer ${stationA.token}`, ...bad.headers }, payload: bad.payload,
    })).statusCode, 415);

    // Kết quả hợp lệ: bản ghi chờ duyệt, tiếng đơn luôn needsHuman dù trạm gửi false.
    const good = resultMultipart(wav(1), '0', 'false');
    const submitted = await ctx.app.inject({
      method: 'POST', url: `/v1/station/jobs/${jobId}/result`,
      headers: { authorization: `Bearer ${stationA.token}`, ...good.headers }, payload: good.payload,
    });
    assert.equal(submitted.statusCode, 201, submitted.body);
    assert.equal(submitted.json().needsHuman, true);
    let [audio] = await db.select().from(schema.contentAudio).where(eq(schema.contentAudio.text, 'cá'));
    assert.deepEqual([audio.status, audio.origin, audio.needsHuman], ['in_review', 'worker', true]);
    // Việc còn một văn bản nữa nên chưa ready.
    let [job] = await db.select().from(schema.contentJobs).where(eq(schema.contentJobs.id, jobId));
    assert.equal(job.status, 'queued');

    // Lần hoạt động được ghi lại.
    const afterUse = (await admin(owner, 'GET', '/stations')).json().items.find((item) => item.id === stationA.id);
    assert.ok(afterUse.lastUsedAt);

    // Claim văn bản còn lại và nộp: miền central luôn needsHuman (kể cả khi trạm gửi false).
    const claim3 = await station(stationA.token, 'POST', '/jobs/claim');
    assert.equal(claim3.json().job.text, 'con mèo');
    const good2 = resultMultipart(wav(1, 7), '0.5', 'false');
    const submitted2 = await ctx.app.inject({
      method: 'POST', url: `/v1/station/jobs/${jobId}/result`,
      headers: { authorization: `Bearer ${stationA.token}`, ...good2.headers }, payload: good2.payload,
    });
    assert.equal(submitted2.statusCode, 201, submitted2.body);
    assert.equal(submitted2.json().needsHuman, false);
    [job] = await db.select().from(schema.contentJobs).where(eq(schema.contentJobs.id, jobId));
    assert.equal(job.status, 'ready');
    [audio] = await db.select().from(schema.contentAudio).where(eq(schema.contentAudio.text, 'con mèo'));
    assert.deepEqual([audio.status, audio.origin, audio.needsHuman], ['in_review', 'worker', false]);
    assert.equal((await station(stationA.token, 'POST', '/jobs/claim')).json().job, null);

    // Miền Trung: việc mới luôn gắn needsHuman ở bản ghi.
    ctx.advance(1_000);
    assert.equal((await admin(editor, 'POST', '/audio/queue', { texts: ['con mèo'], dialect: 'central' })).statusCode, 201);
    const centralClaim = await station(stationA.token, 'POST', '/jobs/claim');
    assert.equal(centralClaim.json().job.dialect, 'central');
    const centralJobId = centralClaim.json().job.id;
    const centralResult = resultMultipart(wav(1, 9), '0', 'false');
    const centralSubmitted = await ctx.app.inject({
      method: 'POST', url: `/v1/station/jobs/${centralJobId}/result`,
      headers: { authorization: `Bearer ${stationA.token}`, ...centralResult.headers }, payload: centralResult.payload,
    });
    assert.equal(centralSubmitted.statusCode, 201, centralSubmitted.body);
    assert.equal(centralSubmitted.json().needsHuman, true);

    // Nhập môn: văn bản chỉ thuộc unit intro bị từ chối với miền khác Bắc khi đưa vào hàng chờ.
    const units = getCourse().units;
    const introTexts = units.filter((unit) => unit.group === 'intro').flatMap((unit) => speakableTexts(unit.id, 'north'));
    const otherTexts = units.filter((unit) => unit.group !== 'intro').flatMap((unit) => speakableTexts(unit.id, 'north'));
    const introOnly = introTexts.find((text) => !otherTexts.includes(text));
    assert.ok(introOnly, 'cần một văn bản chỉ thuộc Nhập môn để kiểm');
    const introCentral = await admin(editor, 'POST', '/audio/queue', { texts: [introOnly], dialect: 'central' });
    assert.equal(introCentral.statusCode, 422, introCentral.body);
    assert.equal(introCentral.json().error, 'intro_dialect');
    assert.equal((await admin(editor, 'POST', '/audio/queue', { texts: [introOnly], dialect: 'north' })).statusCode, 201);

    // Thu hồi: hết claim được, danh sách hiện đã thu hồi; thu hồi lần nữa vẫn rõ ràng.
    assert.equal((await admin(owner, 'POST', `/stations/${stationA.id}/revoke`)).statusCode, 200);
    assert.equal((await station(stationA.token, 'POST', '/jobs/claim')).statusCode, 401);
    const revoked = (await admin(owner, 'GET', '/stations')).json().items.find((item) => item.id === stationA.id);
    assert.ok(revoked.revokedAt);

    const audits = (await db.select().from(schema.adminAuditLog)).map((row) => row.action);
    assert.ok(audits.includes('content.station_create'));
    assert.ok(audits.includes('content.station_revoke'));
    assert.ok(!(await db.select().from(schema.adminAuditLog)).some((row) => JSON.stringify(row.meta).includes(stationA.token)));
  } finally {
    await ctx.close();
    await rm(dir, { recursive: true, force: true });
    setContentSource(BUNDLED);
  }
});

test('giới hạn trạm 120 lượt/phút, tính riêng theo từng trạm', () => {
  const now = new Date('2026-12-13T00:00:00.000Z');
  for (let i = 0; i < 120; i += 1) assertStationRate('tram-rate-test', now);
  assert.throws(
    () => assertStationRate('tram-rate-test', now),
    (err) => err instanceof Error && err.statusCode === 429,
  );
  // Trạm khác không bị ảnh hưởng; sang phút mới thì lại được gửi.
  assert.doesNotThrow(() => assertStationRate('tram-khac', now));
  assert.doesNotThrow(() => assertStationRate('tram-rate-test', new Date(now.getTime() + 60_000)));
});
