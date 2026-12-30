import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { configureGateway, request, streamEvents, GatewayRequestError, describeGatewayError } from '../dist/index.js';

const Schema = z.object({ answer: z.string() });
const realFetch = globalThis.fetch;
const mockFetch = (impl) => {
  globalThis.fetch = impl;
};
test.afterEach(() => {
  globalThis.fetch = realFetch;
});

configureGateway({ baseUrl: 'http://gw.test/', getToken: () => 'tok', timeoutMs: 200 });

test('request: gửi Bearer token + JSON, kiểm tra phản hồi theo contract', async () => {
  let seen;
  mockFetch(async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ answer: 'Khoanh tay chào' }), { status: 200 });
  });
  const data = await request('/v1/culture/ask', { body: { question: 'Chào thế nào?' }, schema: Schema });
  assert.equal(data.answer, 'Khoanh tay chào');
  assert.equal(seen.url, 'http://gw.test/v1/culture/ask');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers.Authorization, 'Bearer tok');
  assert.equal(seen.init.headers['Content-Type'], 'application/json');
});

test('request: phản hồi lệch contract => lỗi kind "contract" (không đưa dữ liệu sai lên UI)', async () => {
  mockFetch(async () => new Response(JSON.stringify({ answer: 42 }), { status: 200 }));
  await assert.rejects(request('/x', { schema: Schema }), (e) => e instanceof GatewayRequestError && e.kind === 'contract');
});

test('request: chuẩn hóa lỗi HTTP theo mã', async () => {
  for (const [status, kind] of [
    [401, 'unauthorized'],
    [429, 'quota'],
    [503, 'unavailable'],
    [400, 'invalid-request'],
    [500, 'server']
  ]) {
    mockFetch(async () => new Response(JSON.stringify({ error: 'x' }), { status }));
    await assert.rejects(request('/x', { schema: Schema }), (e) => e.kind === kind && e.status === status && e.code === 'x');
  }
});

test('request: mất mạng => "offline"; quá giờ => "timeout"; có câu thông báo tiếng Việt', async () => {
  mockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });
  await assert.rejects(request('/x', { schema: Schema }), (e) => e.kind === 'offline');

  mockFetch((_u, init) => new Promise((_r, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))));
  await assert.rejects(request('/x', { schema: Schema }), (e) => e.kind === 'timeout');

  assert.match(describeGatewayError(new GatewayRequestError('quota', '')), /hết lượt/);
});

test('streamEvents: đọc SSE bị cắt giữa chừng, kiểm tra từng sự kiện', async () => {
  const Event = z.discriminatedUnion('type', [
    z.object({ type: z.literal('token'), text: z.string() }),
    z.object({ type: z.literal('done') })
  ]);
  const chunks = ['data: {"type":"tok', 'en","text":"Chào "}\n\n', 'data: {"type":"token","text":"bạn"}\n\ndata: {"type":"done"}\n\n'];
  mockFetch(async () => new Response(new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch));
      c.close();
    }
  }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
  const events = [];
  await streamEvents('/v1/chat/turn', {}, Event, (e) => events.push(e));
  assert.deepEqual(events.map((e) => e.type), ['token', 'token', 'done']);
  assert.equal(events.filter((e) => e.type === 'token').map((e) => e.text).join(''), 'Chào bạn');
});

test('429: hết hạn mức ngày (quota_exceeded) khác với gửi quá nhanh (rate-limit); giữ resetAt để báo giờ', async () => {
  mockFetch(async () => new Response(JSON.stringify({ error: 'quota_exceeded', capability: 'turn', resetAt: '2026-11-19T00:00:00.000Z' }), { status: 429 }));
  const day = await request('/x', { schema: Schema }).catch((e) => e);
  assert.equal(day.code, 'quota_exceeded');
  assert.deepEqual(day.details, { error: 'quota_exceeded', capability: 'turn', resetAt: '2026-11-19T00:00:00.000Z' });
  assert.match(describeGatewayError(day, 'vi'), /hết lượt/);
  assert.match(describeGatewayError(day, 'en'), /today/);

  mockFetch(async () => new Response(JSON.stringify({ error: 'FST_ERR_RATE_LIMIT', statusCode: 429 }), { status: 429 }));
  const fast = await request('/x', { schema: Schema }).catch((e) => e);
  assert.equal(fast.kind, 'quota');
  assert.doesNotMatch(describeGatewayError(fast, 'vi'), /hết lượt|ngày mai/);
  assert.match(describeGatewayError(fast, 'vi'), /nhanh/);
  assert.match(describeGatewayError(fast, 'en'), /too fast/i);
});

test('llm_busy (503) và trần toàn cục (429 scope=global) có câu riêng, không lẫn với "hết lượt hôm nay"', async () => {
  mockFetch(async () => new Response(JSON.stringify({ error: 'llm_busy', retryAfterSec: 30 }), { status: 503 }));
  const busy = await request('/x', { schema: Schema }).catch((e) => e);
  assert.equal(busy.code, 'llm_busy');
  assert.match(describeGatewayError(busy, 'vi'), /bận/);
  assert.doesNotMatch(describeGatewayError(busy, 'vi'), /hết lượt/);
  assert.match(describeGatewayError(busy, 'en'), /busy/i);

  mockFetch(async () => new Response(JSON.stringify({ error: 'quota_exceeded', capability: 'turn', resetAt: '2026-11-19T17:00:00.000Z', scope: 'global' }), { status: 429 }));
  const global = await request('/x', { schema: Schema }).catch((e) => e);
  assert.match(describeGatewayError(global, 'vi'), /rất nhiều bạn/);
  assert.doesNotMatch(describeGatewayError(global, 'vi'), /Bạn đã dùng hết/);
});

test('422 (llm_rejected / llm_blocked: nhà cung cấp từ chối dữ liệu gửi lên) => invalid-request, không phải lỗi máy chủ', async () => {
  mockFetch(async () => new Response(JSON.stringify({ error: 'llm_rejected' }), { status: 422 }));
  const err = await request('/x', { schema: Schema }).catch((e) => e);
  assert.equal(err.kind, 'invalid-request');
  assert.match(describeGatewayError(err, 'vi'), /chưa hợp lệ/);
});

test('summarizeChat: POST /v1/chat/summarize, phản hồi kiểm theo contract (summary ≤ 600)', async () => {
  let seen;
  mockFetch(async (url, init) => {
    seen = { url, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ summary: 'Mai, xưng cháu.' }), { status: 200 });
  });
  const { summarizeChat } = await import('../dist/index.js');
  const r = await summarizeChat({ sessionId: '7d444840-9dc0-11d1-b245-5ffdce74fad2', history: [{ role: 'user', text: 'chào' }], explanationLanguage: 'vi' });
  assert.equal(r.summary, 'Mai, xưng cháu.');
  assert.equal(seen.url, 'http://gw.test/v1/chat/summarize');
  mockFetch(async () => new Response(JSON.stringify({ summary: 'x'.repeat(601) }), { status: 200 }));
  await assert.rejects(summarizeChat({ sessionId: '7d444840-9dc0-11d1-b245-5ffdce74fad2', history: [{ role: 'user', text: 'a' }], explanationLanguage: 'vi' }), (e) => e.kind === 'contract');
});

test('SSE explicit owner token stays bound over a 401 retry (the default token is never used)', async () => {
  const Event = z.object({ type: z.literal('done') });
  const headers = [], bodies = [], rejected = [];
  mockFetch(async (_url, init) => {
    headers.push(init.headers.Authorization);
    bodies.push(JSON.parse(init.body));
    return headers.length === 1
      ? new Response('{"error":"unauthorized"}',{status:401})
      : new Response('data: {"type":"done"}\n\n',{status:200});
  });
  const seen=[];
  await streamEvents('/v1/chat/turn',{userText:'synthetic own context'},Event,e=>seen.push(e),undefined,async token=>{
    rejected.push(token);
    return token ? 'synthetic-owner-fresh' : 'synthetic-owner-initial';
  });
  assert.deepEqual(headers,['Bearer synthetic-owner-initial','Bearer synthetic-owner-fresh']);
  assert.deepEqual(rejected,[undefined,'synthetic-owner-initial']);
  assert.deepEqual(bodies,[{userText:'synthetic own context'},{userText:'synthetic own context'}]);
  assert.deepEqual(seen,[{type:'done'}]);
});

test('SSE aborted after headers cancels the reader and delivers no later frame', async () => {
  const Event=z.object({type:z.enum(['token','done'])});
  const controller=new AbortController();
  let cancelled=false;
  const payload=new TextEncoder().encode('data: {"type":"token"}\n\ndata: {"type":"done"}\n\n');
  mockFetch(async()=>new Response(new ReadableStream({
    start(stream){stream.enqueue(payload);},
    cancel(){cancelled=true;}
  }),{status:200}));
  const events=[];
  await assert.rejects(streamEvents('/v1/chat/turn',{},Event,event=>{
    events.push(event.type);controller.abort();
  },controller.signal,async()=> 'synthetic-owner'),e=>e.name==='AbortError');
  assert.deepEqual(events,['token']);
  assert.equal(cancelled,true);
});
