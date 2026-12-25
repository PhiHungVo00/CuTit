import { describe, expect, it, vi } from 'vitest';
import { checkStatus } from './statusCheck';

const res = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const gateway = (server: Response | Error, db: Response | Error) =>
  vi.fn(async (url: string | URL | Request) => {
    const r = String(url).endsWith('/healthz/db') ? db : server;
    if (r instanceof Error) throw r;
    return r.clone();
  }) as unknown as typeof fetch;

describe('checkStatus', () => {
  it('cả hai trả lời tốt', async () => {
    const f = gateway(res(200, { status: 'ok' }), res(200, { status: 'healthy' }));
    expect(await checkStatus('https://gw.test', f)).toEqual({ server: 'up', db: 'up' });
  });

  it('cơ sở dữ liệu hỏng: máy chủ vẫn chạy', async () => {
    const f = gateway(res(200), res(503, { status: 'db_unavailable' }));
    expect(await checkStatus('https://gw.test', f)).toEqual({ server: 'up', db: 'down' });
  });

  it('máy chủ bản cũ chưa có /healthz/db (404) => chưa rõ, không báo lỗi giả', async () => {
    expect(await checkStatus('https://gw.test', gateway(res(200), res(404)))).toEqual({ server: 'up', db: 'unknown' });
  });

  it('không gọi được máy chủ => máy chủ lỗi, dữ liệu chưa rõ', async () => {
    const f = gateway(new TypeError('x'), new TypeError('x'));
    expect(await checkStatus('https://gw.test', f)).toEqual({ server: 'down', db: 'unknown' });
  });

  it('máy chủ trả 502 => lỗi; 404 => chưa rõ', async () => {
    expect((await checkStatus('https://gw.test', gateway(res(502), res(502)))).server).toBe('down');
    expect((await checkStatus('https://gw.test', gateway(res(404), res(404)))).server).toBe('unknown');
  });
});
