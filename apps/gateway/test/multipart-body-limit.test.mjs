import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBlobStore } from '../dist/services/blob/index.js';
import { schema } from '../dist/db/client.js';
import { guest, makeApp } from './helpers.mjs';
import { chatApp, openDm, person } from './chat-helpers.mjs';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';

const MB = 1024 * 1024;
const boundary = 'test-body-limit';
const contentType = `multipart/form-data; boundary=${boundary}`;

function listFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

function post(port, path, headers, write) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const req = request({
      host: '127.0.0.1', port, method: 'POST', path, agent: false,
      headers: { ...headers, 'content-type': contentType }
    }, async (res) => {
      settled = true;
      try {
        let body = '';
        for await (const chunk of res.setEncoding('utf8')) body += chunk;
        resolve({ status: res.statusCode, body: JSON.parse(body) });
      } catch (error) {
        reject(error);
      } finally {
        req.destroy();
      }
    });
    req.on('error', (err) => {
      if (!settled) reject(err);
    });
    req.setTimeout(5000, () => req.destroy(new Error('Hết thời gian chờ phản hồi HTTP')));
    write(req);
  });
}

function writeChunkedStream(req, prefix, chunkSize, maxChunks, chunkFill = 'a') {
  const chunk = Buffer.alloc(chunkSize, chunkFill);
  let sent = 0;
  let stopped = false;
  req.on('response', () => { stopped = true; });
  req.on('close', () => { stopped = true; });
  req.on('error', () => { stopped = true; });
  const pump = () => {
    while (!stopped && !req.destroyed && sent < maxChunks) {
      sent++;
      const ok = req.write(chunk);
      if (!ok) {
        req.once('drain', pump);
        return;
      }
    }
    if (!stopped && !req.destroyed) req.end();
  };
  req.write(prefix);
  pump();
}

test('multipart trả 413 từ độ dài khai báo trước khi nhận thân yêu cầu', async (t) => {
  const app = await makeApp({ AUDIO_BODY_LIMIT_MB: '1', DILIGENCE_ENABLED: 'true' }, {
    chatEligibility: async () => ({ ok: true })
  });
  t.after(() => app.close());
  const { headers } = await guest(app);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address();
  for (const [path, bytes, code] of [
    ['/v1/speech/transcribe', 2 ** 21, 'FST_REQ_FILE_TOO_LARGE'],
    ['/v1/speech/assess', 2 ** 21, 'FST_REQ_FILE_TOO_LARGE'],
    ['/v1/diligence/tone', 103_001, 'FST_REQ_FILE_TOO_LARGE'],
    ['/v1/chat/attachments', 4 * 2 ** 20, 'file_too_large'],
    ['/v1/feedback', 69 * 2 ** 20, 'file_too_large']
  ]) {
    await t.test(path, async () => {
      const result = await post(port, path, { ...headers, 'content-length': bytes }, req => req.flushHeaders());
      assert.equal(result.status, 413);
      assert.equal(result.body.error, code);
    });
  }
});

test('multipart chunked áp trần thân yêu cầu trên kết nối HTTP', async (t) => {
  const app = await makeApp({ AUDIO_BODY_LIMIT_MB: '1', DILIGENCE_ENABLED: 'true' });
  t.after(() => app.close());
  const { headers } = await guest(app);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address();
  const baseHeaders = { ...headers, 'transfer-encoding': 'chunked' };

  await t.test('/v1/diligence/tone', async () => {
    const result = await post(port, '/v1/diligence/tone', baseHeaders, req => {
      req.write(`--${boundary}\r\nContent-Disposition: form-data; name="ticket"\r\n\r\n`);
      req.write(Buffer.alloc(52_000, 'a'));
      req.write(Buffer.alloc(52_000, 'b'));
    });
    assert.equal(result.status, 413);
    assert.equal(result.body.error, 'FST_REQ_FILE_TOO_LARGE');
  });

  for (const path of ['/v1/speech/transcribe', '/v1/speech/assess']) {
    await t.test(path, async () => {
      const prefix = `--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\nRIFF`;
      const result = await post(port, path, baseHeaders, req => writeChunkedStream(req, prefix, 64 * 1024, 32));
      assert.equal(result.status, 413);
      assert.equal(result.body.error, 'FST_REQ_FILE_TOO_LARGE');
    });
  }
});

test('multipart chunked /v1/chat/attachments trả 413 và không để tệp dở', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mb-chat-'));
  const blob = createBlobStore({ BLOB_PROVIDER: 'fs', BLOB_DIR: dir });
  const ctx = await chatApp({ CHAT_BLOB_URL_SECRET: 'k'.repeat(40), CHAT_RATE_LIMIT_PER_MINUTE: '100' }, { blob });
  t.after(async () => {
    await ctx.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const a = await person(ctx, 'An');
  const b = await person(ctx, 'Bình');
  const cid = await openDm(ctx, a, b);
  await ctx.app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = ctx.app.server.address();
  const prefix = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="meta"\r\n\r\n${JSON.stringify({ cid })}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="v.ogg"\r\nContent-Type: audio/ogg\r\n\r\n`),
    Buffer.from('OggS\0\x02')
  ]);
  const result = await post(port, '/v1/chat/attachments', { ...a.headers, 'transfer-encoding': 'chunked' },
    req => writeChunkedStream(req, prefix, 64 * 1024, 70));
  assert.equal(result.status, 413);
  assert.equal(result.body.error, 'file_too_large');
  assert.deepEqual(listFiles(dir), []);
  assert.equal((await (await ctx.dbp.get()).select().from(schema.chatAttachments)).length, 0);
});

test('multipart chunked /v1/feedback trả 413 và không để tệp dở', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mb-fb-'));
  const app = await makeApp({ BLOB_DIR: dir, FEEDBACK_IP_PER_HOUR: '100' });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const { headers } = await guest(app);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address();
  const meta = {
    kind: 'bug',
    body: 'Kiem tra tran multipart',
    context: { appVersion: '1.0.0', build: '1', platform: 'web', osVersion: 'test', locale: 'vi', route: '/', recentRoutes: [] }
  };

  await t.test('luồng tệp vượt trần', async () => {
    const prefix = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="meta"\r\n\r\n${JSON.stringify(meta)}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="v.mp4"\r\nContent-Type: video/mp4\r\n\r\n`),
      Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.from([0, 0, 2, 0]), Buffer.from('isomiso2')
    ]);
    const result = await post(port, '/v1/feedback', { ...headers, 'transfer-encoding': 'chunked' },
      req => writeChunkedStream(req, prefix, 256 * 1024, 220));
    assert.equal(result.status, 413);
    assert.equal(result.body.error, 'file_too_large');
    assert.deepEqual(listFiles(dir), []);
  });

  await t.test('thân yêu cầu vượt trần', async () => {
    const result = await post(port, '/v1/feedback', { ...headers, 'transfer-encoding': 'chunked' },
      req => writeChunkedStream(req, Buffer.alloc(0), 256 * 1024, 280));
    assert.equal(result.status, 413);
    assert.equal(result.body.error, 'file_too_large');
    assert.deepEqual(listFiles(dir), []);
  });
});

test('multipart chunked các route admin nội dung trả 413 và không để tệp dở', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mb-admin-'));
  const ctx = await makeAdminApp({ BLOB_DIR: dir, ADMIN_API_RATE_LIMIT_PER_MINUTE: '100' });
  t.after(async () => {
    await ctx.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await registerUser(ctx, 'editor.limit');
  await grant(ctx, 'editor.limit', 'editor');
  const auth = bearer((await enrollFully(ctx, 'editor.limit')).accessToken);
  await ctx.app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = ctx.app.server.address();
  const baseHeaders = { ...auth, 'transfer-encoding': 'chunked' };

  await t.test('/admin/v1/content/media/upload', async () => {
    const prefix = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    ]);
    const result = await post(port, '/admin/v1/content/media/upload', baseHeaders,
      req => writeChunkedStream(req, prefix, 128 * 1024, 48));
    assert.equal(result.status, 413);
    assert.equal(result.body.error, 'image_too_large');
    assert.deepEqual(listFiles(dir), []);
  });

  await t.test('/admin/v1/content/audio', async () => {
    const prefix = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\nRIFF`);
    const result = await post(port, '/admin/v1/content/audio', baseHeaders,
      req => writeChunkedStream(req, prefix, 128 * 1024, 48));
    assert.equal(result.status, 413);
    assert.equal(result.body.error, 'file_too_large');
    assert.deepEqual(listFiles(dir), []);
  });

  await t.test('/admin/v1/content/import', async () => {
    const prefix = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="pack.zip"\r\nContent-Type: application/zip\r\n\r\nPK\x03\x04`);
    const result = await post(port, '/admin/v1/content/import', baseHeaders,
      req => writeChunkedStream(req, prefix, 512 * 1024, 210));
    assert.equal(result.status, 413);
    assert.equal(result.body.error, 'file_too_large');
    assert.deepEqual(listFiles(dir), []);
  });
});

function getConnections(server) {
  return new Promise((resolve, reject) => {
    server.getConnections((err, count) => (err ? reject(err) : resolve(count)));
  });
}

function encodeChunk(data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  return Buffer.concat([Buffer.from(`${buf.length.toString(16)}\r\n`), buf, Buffer.from('\r\n')]);
}

function parseHttpResponse(raw) {
  const sep = raw.indexOf('\r\n\r\n');
  if (sep === -1) return null;
  const head = raw.subarray(0, sep).toString('latin1');
  const [statusLine, ...headerLines] = head.split('\r\n');
  const status = Number(statusLine.split(' ')[1]);
  const headers = {};
  for (const line of headerLines) {
    const idx = line.indexOf(':');
    if (idx !== -1) headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
  }
  const bodyBuf = raw.subarray(sep + 4);
  const contentLength = Number(headers['content-length']);
  if (!Number.isFinite(contentLength) || bodyBuf.length < contentLength) return null;
  return { status, headers, body: bodyBuf.subarray(0, contentLength).toString('utf8') };
}

test('multipart chunked client half-open không gửi FIN vẫn bị server đóng hẳn sau 413', async (t) => {
  const app = await makeApp({ AUDIO_BODY_LIMIT_MB: '1', DILIGENCE_ENABLED: 'true' });
  t.after(() => app.close());
  const { headers } = await guest(app);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address();

  const requestHead = [
    'POST /v1/diligence/tone HTTP/1.1',
    `Host: 127.0.0.1:${port}`,
    `Authorization: ${headers.authorization}`,
    `Content-Type: ${contentType}`,
    'Transfer-Encoding: chunked',
    '',
    ''
  ].join('\r\n');
  const bodyPrefix = `--${boundary}\r\nContent-Disposition: form-data; name="ticket"\r\n\r\n`;
  const overLimitChunk = Buffer.concat([Buffer.from(bodyPrefix), Buffer.alloc(128 * 1024, 'a')]);

  const runHalfOpen = async (endChunkAfter413) => {
    const socket = connect({ host: '127.0.0.1', port, allowHalfOpen: true });
    let ended = false;
    try {
      await new Promise((resolve, reject) => {
        socket.once('connect', resolve);
        socket.once('error', reject);
      });
      socket.on('error', () => {});
      let received = Buffer.alloc(0);
      const response = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Hết thời gian chờ phản hồi 413')), 5000);
        const onData = (chunk) => {
          received = Buffer.concat([received, chunk]);
          const parsed = parseHttpResponse(received);
          if (parsed) {
            clearTimeout(timeout);
            socket.off('data', onData);
            socket.off('end', onEnd);
            resolve(parsed);
          }
        };
        const onEnd = () => {
          clearTimeout(timeout);
          reject(new Error(`Server đóng trước khi đọc đủ 413 (nhận ${received.length} byte)`));
        };
        socket.on('data', onData);
        socket.once('end', onEnd);
        socket.write(requestHead);
        socket.write(encodeChunk(overLimitChunk));
        if (!endChunkAfter413) socket.write('0\r\n\r\n');
      });

      assert.equal(response.status, 413);
      assert.equal(JSON.parse(response.body).error, 'FST_REQ_FILE_TOO_LARGE');

      if (endChunkAfter413 && !socket.destroyed && socket.writable) {
        socket.write('0\r\n\r\n');
      }
      // Không gọi socket.end(): giả lập client half-open không gửi FIN.
      const deadline = Date.now() + 3000;
      let connections = await getConnections(app.server);
      while (connections > 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        connections = await getConnections(app.server);
      }
      ended = true;
      assert.equal(connections, 0, `Server vẫn giữ ${connections} kết nối mở sau khi trả 413`);
    } finally {
      if (!ended || !socket.destroyed) socket.destroy();
      const deadline = Date.now() + 1000;
      while ((await getConnections(app.server)) > 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
  };

  await t.test('gửi chunk kết thúc ngay sau thân vượt trần', () => runHalfOpen(false));
  await t.test('gửi chunk kết thúc sau khi đã nhận 413', () => runHalfOpen(true));
});
