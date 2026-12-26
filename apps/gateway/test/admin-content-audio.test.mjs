import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { BUNDLED, setContentSource } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';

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

test('thu/tải, quyền duyệt và phát hành âm thanh theo văn bản; quay lại giữ tệp cũ', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'content-audio-'));
  const ctx = await makeAdminApp({ BLOB_DIR: dir });
  try {
    const db = await ctx.db();
    const bundle = structuredClone(BUNDLED);
    const unit = bundle.course.units.find((unit) => unit.id === 'u1');
    const words = bundle.words.filter((word) => word.reviewed !== false).slice(0, 2);
    for (const word of words) word.vi = 'cá';
    unit.lessons[0].exercises.push(...words.map((word) => ({ type: 'listen', word: word.id })));
    await seedFromBundled(db, { bundle, now: new Date() });
    async function staff(name, role) {
      await registerUser(ctx, name);
      await grant(ctx, name, role);
      return bearer((await enrollFully(ctx, name)).accessToken);
    }
    const author = await staff('bien.tap', 'reviewer');
    const owner = await staff('chu.app', 'owner');
    const support = await staff('ho.tro', 'support');
    const call = (headers, method, path, payload) =>
      ctx.app.inject({ method, url: '/admin/v1/content' + path, headers, payload });
    const upload = (data, origin = 'upload') => {
      const boundary = 'cutit-audio-test';
      const field = (key, value) => '--' + boundary + '\r\nContent-Disposition: form-data; name="' + key + '"\r\n\r\n' + value + '\r\n';
      const payload = Buffer.concat([
        Buffer.from(field('text', 'cá'.normalize('NFD')) + field('dialect', 'north') + field('origin', origin)
          + '--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="test.wav"\r\nContent-Type: audio/wav\r\n\r\n'),
        data, Buffer.from('\r\n--' + boundary + '--\r\n'),
      ]);
      return call({ ...author, 'content-type': 'multipart/form-data; boundary=' + boundary }, 'POST', '/audio', payload);
    };
    const query = '/audio?text=' + encodeURIComponent('cá'.normalize('NFD')) + '&dialect=north';
    assert.equal((await call(support, 'GET', query)).statusCode, 403);
    assert.equal((await upload(Buffer.from('ID3'))).statusCode, 415);
    const tooLong = await upload(wav(20));
    assert.equal(tooLong.statusCode, 422);
    assert.equal(tooLong.json().error, 'too_long');
    const retiredId = '00000000-0000-4000-8000-000000000001';
    for (const [method, url, payload] of [
      ['POST', '/v1/station/jobs/claim'],
      ['POST', `/v1/station/jobs/${retiredId}/result`],
      ['GET', '/admin/v1/content/stations'],
      ['POST', '/admin/v1/content/stations', { name: 'test' }],
      ['POST', `/admin/v1/content/stations/${retiredId}/revoke`],
      ['POST', '/admin/v1/content/audio/queue', { texts: ['cá'], dialect: 'north' }],
    ]) {
      const response = await ctx.app.inject({ method, url, headers: owner, payload });
      assert.equal(response.statusCode, 404, `${method} ${url}: ${response.body}`);
    }
    assert.deepEqual(await db.select().from(schema.contentJobs), []);

    const retiredActions = ['content.station_create', 'content.station_revoke', 'content.audio_queue'];
    await db.insert(schema.adminAuditLog).values(retiredActions.map((action) => ({
      actorKind: 'user', action, targetType: action === 'content.audio_queue' ? 'content_job' : 'tts_station', targetId: retiredId,
    })));
    const auditResponse = await ctx.app.inject({ url: '/admin/v1/audit', headers: owner });
    assert.equal(auditResponse.statusCode, 200, auditResponse.body);
    for (const action of retiredActions) {
      assert.ok(auditResponse.json().items.some((row) => row.action === action), action);
    }

    const path = '/audio/packs/u1-north.json';
    const approve = (actor, id) => call(actor, 'POST', '/audio/' + id + '/approve');
    const publish = async () => {
      const response = await call(owner, 'POST', '/release');
      assert.equal(response.statusCode, 200, response.body);
      return response.json().version;
    };
    const getPack = async () => {
      const response = await ctx.app.inject({ url: path });
      assert.equal(response.statusCode, 200, response.body);
      return response.json().items;
    };

    const first = await upload(wav(1));
    assert.equal(first.statusCode, 201, first.body);
    const a = first.json();
    assert.equal(a.status, 'in_review');
    assert.equal(a.text, 'cá');
    assert.equal((await approve(author, a.id)).statusCode, 403);
    assert.equal((await approve(owner, a.id)).statusCode, 200);
    const version = await publish();
    assert.deepEqual(Object.entries(await getPack()).filter(([text]) => text === 'cá'), [['cá', a.key]]);

    const second = await upload(wav(1, 42), 'record');
    assert.equal(second.statusCode, 201, second.body);
    const b = second.json();
    assert.equal(b.origin, 'record');
    assert.notEqual(a.key, b.key);
    assert.equal((await approve(owner, b.id)).statusCode, 200);
    assert.equal(await publish(), version + 1);
    assert.equal((await getPack())['cá'], b.key);
    const rejected = (await upload(wav(1, 99))).json();
    assert.equal((await call(owner, 'POST', '/audio/' + rejected.id + '/reject', { reason: 'Đọc lại' })).statusCode, 200);
    const list = (await call(owner, 'GET', query)).json().items;
    assert.equal(list.find((row) => row.id === a.id).status, 'superseded');
    assert.equal(list.find((row) => row.id === b.id).status, 'approved');
    assert.equal(list.find((row) => row.id === rejected.id).rejectReason, 'Đọc lại');
    const rollback = await call(owner, 'POST', '/releases/' + version + '/rollback');
    assert.equal(rollback.statusCode, 200, rollback.body);
    assert.equal((await getPack())['cá'], a.key);
    // Chỉ tệp thuộc bản phát hành mới nhất (v1 sau quay lại) mới tải công khai được.
    assert.equal((await ctx.app.inject({ url: '/audio/' + a.key + '.wav' })).statusCode, 200);
    assert.equal((await ctx.app.inject({ url: '/audio/' + b.key + '.wav' })).statusCode, 404);
    assert.equal((await ctx.app.inject({ url: '/audio/' + rejected.key + '.wav' })).statusCode, 404);
    const audits = await db.select().from(schema.adminAuditLog);
    for (const action of ['content.audio_upload', 'content.audio_approve', 'content.audio_reject']) {
      assert.ok(audits.some((row) => row.action === action), action);
    }
  } finally {
    await ctx.close();
    await rm(dir, { recursive: true, force: true });
    setContentSource(BUNDLED);
  }
});
