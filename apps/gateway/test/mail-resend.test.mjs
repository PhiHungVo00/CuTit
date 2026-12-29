import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { loadConfig } from '../dist/config.js';
import { createMailProvider } from '../dist/services/mail/MailProvider.js';
import { ResendMailProvider } from '../dist/services/mail/resend.js';

/** S1.4 — gửi thư qua Resend (HTTPS, tên miền becutit.me). Máy chủ giả trên máy, không gọi Resend thật. */

const KEY = 're_khoa_thu_nghiem_123';

async function fakeResend(handler) {
  const seen = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: JSON.parse(body) });
      handler(res);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    seen,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      return new Promise((r) => server.close(r));
    }
  };
}

test('gửi đúng người nhận, tiêu đề song ngữ và thân văn bản thuần', async () => {
  const s = await fakeResend((res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"1"}'));
  try {
    const mail = new ResendMailProvider({ apiKey: KEY, from: 'Bé Cu Tít <khong-tra-loi@becutit.me>' }, { baseUrl: s.url });
    assert.equal(mail.available(), true);
    await mail.send('hoc@vidu.vn', 'Mã xác minh', 'Code', 'Mã của bạn là 123456');
    assert.equal(s.seen.length, 1);
    const [r] = s.seen;
    assert.equal(`${r.method} ${r.url}`, 'POST /emails');
    assert.equal(r.headers.authorization, `Bearer ${KEY}`);
    assert.deepEqual(r.body, {
      from: 'Bé Cu Tít <khong-tra-loi@becutit.me>',
      to: ['hoc@vidu.vn'],
      subject: 'Mã xác minh / Code',
      text: 'Mã của bạn là 123456'
    });
  } finally {
    await s.close();
  }
});

test('Resend từ chối: ném lỗi có mã HTTP nhưng không lộ địa chỉ nhận, khóa hay nội dung thư', async () => {
  const s = await fakeResend((res) => res.writeHead(429).end(JSON.stringify({ message: `quota for hoc@vidu.vn ${KEY}` })));
  try {
    const mail = new ResendMailProvider({ apiKey: KEY, from: 'a@becutit.me' }, { baseUrl: s.url });
    await assert.rejects(mail.send('hoc@vidu.vn', 'a', 'b', '123456'), (err) => {
      assert.match(err.message, /429/);
      assert.doesNotMatch(`${err.stack}${JSON.stringify(err)}`, /hoc@vidu|re_khoa|123456/);
      return true;
    });
  } finally {
    await s.close();
  }
});

test('Resend treo: hết giờ thì ném lỗi, request không treo theo', async () => {
  const s = await fakeResend(() => {});
  try {
    const mail = new ResendMailProvider({ apiKey: KEY, from: 'a@becutit.me' }, { baseUrl: s.url, timeoutMs: 50 });
    await assert.rejects(mail.send('hoc@vidu.vn', 'a', 'b', 'c'));
  } finally {
    await s.close();
  }
});

test('MAIL_PROVIDER=resend: chọn đúng nhà cung cấp; thiếu khóa hoặc người gửi thì không khởi động', () => {
  const cfg = loadConfig({ NODE_ENV: 'test', MAIL_PROVIDER: 'resend', RESEND_API_KEY: KEY, MAIL_FROM: 'a@becutit.me' });
  assert.equal(createMailProvider(cfg).name, 'resend');
  assert.throws(() => loadConfig({ NODE_ENV: 'test', MAIL_PROVIDER: 'resend', MAIL_FROM: 'a@becutit.me' }), /RESEND_API_KEY/);
  assert.throws(() => loadConfig({ NODE_ENV: 'test', MAIL_PROVIDER: 'resend', RESEND_API_KEY: KEY }), /MAIL_FROM/);
});

test('trần thư mỗi ngày: Resend miễn phí 100 thư/ngày nên mặc định 90, Gmail giữ 450, đặt tay thì theo số đặt', () => {
  const resend = { NODE_ENV: 'test', MAIL_PROVIDER: 'resend', RESEND_API_KEY: KEY, MAIL_FROM: 'a@becutit.me' };
  assert.equal(loadConfig(resend).MAIL_DAILY_CAP, 90);
  assert.equal(loadConfig({ NODE_ENV: 'test' }).MAIL_DAILY_CAP, 450);
  assert.equal(loadConfig({ ...resend, MAIL_DAILY_CAP: '30' }).MAIL_DAILY_CAP, 30);
});
