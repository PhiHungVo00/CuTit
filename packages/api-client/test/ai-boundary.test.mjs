import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { configureGateway, request, streamEvents, GatewayRequestError } from '../dist/index.js';

const schema = z.object({ ok: z.literal(true) });
const exercise = (path, body = {}, signal) => request(path, { body, schema, signal });
const turnedOff = (e) => e instanceof GatewayRequestError && e.code === 'external_ai_disabled';
const local = () => Response.json({ mode: 'local-v1' });

function drive(t, options = {}) {
  const { baseUrl = 'https://example.invalid', prove = local, postStatus } = options;
  const calls = [];
  configureGateway({ baseUrl, verifyAiBoundary: true, timeoutMs: 300, getToken: () => 'synthetic-test-session' });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url.replace(baseUrl, ''), init]);
    if (url.endsWith('/v1/app/ai-boundary')) return prove();
    if (postStatus) return new Response('', { status: postStatus });
    if (url.endsWith('/chat/turn') && init.headers.Accept === 'text/event-stream') {
      return new Response('data: {"ok":true}\n\n');
    }
    return Response.json({ ok: true });
  });
  return calls;
}

test('AI guarded transport: không POST ảnh/ghi âm/nhập vai bằng giọng, không gửi dữ liệu hay phiên trong thăm dò', async (t) => {
  const calls = drive(t);
  for (const path of ['/v1/vision/label', '/v1/speech/transcribe', '/v1/chat/summarize']) {
    await assert.rejects(exercise(path), turnedOff);
  }
  for (const body of [{ imageBase64: 'synthetic' }, { userAudioBase64: 'synthetic' }, { mode: 'call' }]) {
    await assert.rejects(streamEvents('/v1/chat/turn', body, schema, () => {}), turnedOff);
  }
  assert.equal(calls.length, 6);
  for (const [path, init] of calls) {
    assert.equal(path, '/v1/app/ai-boundary');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.equal(init.body, undefined);
    assert.equal(init.headers, undefined);
  }
});

test('cho giữ các bài học cục bộ và chat bạn bè độc lập, cấm chuyển hướng khi gửi dữ liệu', async (t) => {
  const calls = drive(t);
  await exercise('/v1/speech/assess');
  await exercise('/v1/culture/ask');
  await exercise('/v1/practice/explain');
  await streamEvents('/v1/chat/turn', { userText: 'xin chào', scenarioId: 'sc5' }, schema, () => {});
  await exercise('/v1/chat/conversations');
  assert.deepEqual(calls.filter(([p]) => !p.endsWith('/ai-boundary')).map(([p, init]) => [p, init.redirect]), [
    ['/v1/ai-local/speech/assess', 'error'], ['/v1/ai-local/culture/ask', 'error'], ['/v1/ai-local/practice/explain', 'error'],
    ['/v1/ai-local/chat/turn', 'error'], ['/v1/chat/conversations', undefined]
  ]);
});

test('không có bảo đảm từ Gateway cũ, ở xa giả chế độ thử, kết quả sai hoặc mất mạng thì không gửi', async (t) => {
  let next;
  const calls = drive(t, { prove: () => next() });
  for (const f of [
    () => Response.json({ mode: 'lab-v1' }),
    () => Response.json({ mode: 'unknown' }),
    () => new Response('', { status: 404 }),
    () => new Response('<html>old server</html>'),
    () => { throw new TypeError('offline'); }
  ]) {
    next = f;
    await assert.rejects(exercise('/v1/speech/assess'), turnedOff);
  }
  assert.ok(calls.every(([p, init]) => p.endsWith('/ai-boundary') && !init.body));
});

test('lab xác minh trên loopback vẫn dùng được để kiểm thử, thăm dò lại sau khi đổi trạng thái', async (t) => {
  let mode = 'lab-v1';
  const calls = drive(t, { baseUrl: 'http://localhost:4000', prove: () => Response.json({ mode }) });
  await exercise('/v1/vision/label');
  mode = 'local-v1';
  await assert.rejects(exercise('/v1/vision/label'), turnedOff);
  assert.deepEqual(calls.map(([p]) => p), ['/v1/app/ai-boundary', '/v1/vision/label', '/v1/app/ai-boundary']);
});

test('trong lúc đổi máy chủ, đường cục bộ 404 không gửi lại qua đường AI cũ', async (t) => {
  const calls = drive(t, { postStatus: 404 });
  await assert.rejects(exercise('/v1/speech/assess'), (error) => error.status === 404);
  assert.deepEqual(calls.map(([p]) => p), ['/v1/app/ai-boundary', '/v1/ai-local/speech/assess']);
});
