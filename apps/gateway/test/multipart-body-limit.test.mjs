import assert from 'node:assert/strict';
import { request } from 'node:http';
import { test } from 'node:test';
import { guest, makeApp } from './helpers.mjs';

const boundary = 'test-body-limit';
const contentType = `multipart/form-data; boundary=${boundary}`;

function post(port, path, headers, write) {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port, method: 'POST', path, agent: false,
      headers: { ...headers, 'content-type': contentType }
    }, async (res) => {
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
    req.on('error', reject);
    req.setTimeout(2500, () => req.destroy(new Error('Hết thời gian chờ phản hồi HTTP')));
    write(req);
  });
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
  const app = await makeApp({ DILIGENCE_ENABLED: 'true' });
  t.after(() => app.close());
  const { headers } = await guest(app);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address();
  const path = '/v1/diligence/tone';
  const result = await post(port, path, { ...headers, 'transfer-encoding': 'chunked' }, req => {
    req.write(`--${boundary}\r\nContent-Disposition: form-data; name="ticket"\r\n\r\n`);
    req.write(Buffer.alloc(52_000, 'a'));
    req.write(Buffer.alloc(52_000, 'b'));
  });
  assert.equal(result.status, 413);
  assert.equal(result.body.error, 'FST_REQ_FILE_TOO_LARGE');
});
