import test from 'node:test';
import assert from 'node:assert/strict';
import { EventThrottle, errorKey, safeEvent, scrubPath, scrubText } from '../dist/monitoring/index.js';

const SECRETS = [
  ['email', 'Không gửi được tới hoc.vien+1@gmail.com', 'hoc.vien'],
  ['IPv4', 'connect ECONNREFUSED 113.161.20.5:5432', '113.161'],
  ['IPv6', 'peer 2001:ee0:4f3a:1c20:9d2e:1:2:3 closed', '4f3a'],
  ['IPv6 rút gọn', 'peer fe80:0:0:1::1 closed', 'fe80'],
  ['JWT', 'jwt eyJhbGciOiJI.eyJzdWIiOiIx.SflKxwRJSMeKKF2QT4 hỏng', 'eyJ'],
  ['Bearer', 'header Bearer abc.def', 'abc.def'],
  ['UUID', 'user 3f2504e0-4f89-11d3-9a0c-0305e82c3301 not found', '3f2504e0'],
  ['token dài', 'token fcm_dG9rZW4tdGhhdC1pcy1sb25n123 bị từ chối', 'dG9rZW4'],
  ['điện thoại', 'gọi 0912 345 678 lỗi', '345'],
  ['chữ trong ngoặc kép', 'invalid input syntax for type uuid: "chào em nhé"', 'chào'],
  ['ngoặc kép chưa đóng', 'Unexpected token, "tin nhắn riêng bị cắt', 'riêng'],
  ['ngoặc đơn', "Unexpected token 'b', 'bí mật của tôi' is not valid JSON", 'bí mật'],
  ['ngoặc cong', 'Không đọc “nhà em ở quận 5”', 'quận'],
  ['backtick', 'bad `mật khẩu` here', 'mật khẩu'],
  ['chuỗi nối DB', 'cannot connect postgresql://becutit:pa55@ep-x.neon.tech/db', 'pa55'],
  ['query trên URL', 'Failed https://api.becutit.me/v1/blob?sig=abc123&u=2', 'sig'],
  ['tài khoản trên URL', 'Failed https://ten:matkhau@x.vn/a', 'matkhau'],
  ['tham số Drizzle', 'Failed query: insert into users values ($1)\nparams: Lan,0912', 'Lan'],
  ['JSON của Zod', '[{"received":"tôi là Lan"}]', 'Lan']
];
for (const [name, text, leak] of SECRETS) {
  test(`scrubText che ${name}`, () => assert.ok(!scrubText(text).includes(leak), scrubText(text)));
}

test('scrubText giữ phần cần để tìm lỗi', () => {
  assert.equal(scrubText("Cannot read properties of undefined (reading 'items')"), "Cannot read properties of undefined (reading 'items')");
  assert.equal(scrubText('null value in column "user_id" of relation "ai_usage" violates not-null constraint'), 'null value in column "user_id" of relation "ai_usage" violates not-null constraint');
  assert.equal(scrubText('Failed to fetch https://app.becutit.me/assets/ChatRoute-abc1234.js'), 'Failed to fetch https://app.becutit.me/assets/ChatRoute-abc1234.js');
  assert.equal(scrubText('"StatusBar" plugin is not implemented on android'), '"StatusBar" plugin is not implemented on android');
  assert.equal(scrubText('kỳ 2026-12-23'), 'kỳ 2026-12-23');
  assert.ok(!scrubText('sinh 2008-12-23').includes('2008'));
  assert.equal(scrubText('Hạn mức Neon đã dùng 82%'), 'Hạn mức Neon đã dùng 82%');
});

test('scrubText chạy nhanh với chuỗi rất dài', () => {
  const t0 = performance.now();
  for (const s of ['a'.repeat(200_000), "'".repeat(200_000), '1-'.repeat(100_000), 'a@'.repeat(100_000), 'a:'.repeat(100_000)]) scrubText(s);
  assert.ok(performance.now() - t0 < 1000);
});

test('scrubPath bỏ query và mã định danh', () => {
  assert.equal(scrubPath('/v1/chat/3f2504e0-4f89-11d3-9a0c-0305e82c3301/x?q=lan#a'), '/v1/chat/:id/x');
  assert.equal(scrubPath('/bai-hoc/l1'), '/bai-hoc/l1');
});

test('safeEvent chỉ giữ trường cho phép', () => {
  const out = safeEvent({
    event_id: 'e1', level: 'error', message: 'thư tới lan@x.vn',
    user: { id: 'U-BIMAT', ip_address: '1.2.3.4' },
    request: { url: 'https://x/BIMAT', headers: { cookie: 'BIMAT' }, data: 'BIMAT' },
    breadcrumbs: [{ message: 'BIMAT' }], extra: { a: 'BIMAT' }, contexts: { x: 'BIMAT' }, server_name: 'BIMAT',
    tags: { source: 'gateway', la: 'BIMAT', where: 'POST /v1/chat' },
    exception: { values: [{ type: 'TypeError', value: 'x "BIMAT"', mechanism: { data: 'BIMAT' }, stacktrace: { frames: [{ filename: '/home/BIMAT/CuTit/apps/gateway/dist/app.js', function: 'f', lineno: 3, vars: { p: 'BIMAT' }, context_line: 'BIMAT', pre_context: ['BIMAT'] }] } }] }
  });
  const json = JSON.stringify(out);
  assert.ok(!/BIMAT|lan@|1\.2\.3/.test(json), json);
  assert.deepEqual(out.tags, { source: 'gateway', where: 'POST /v1/chat' });
  assert.deepEqual(out.exception.values[0].stacktrace.frames[0], { filename: 'apps/gateway/dist/app.js', function: 'f', lineno: 3 });
});

test('EventThrottle: cùng lỗi một lần mỗi khoảng, có trần ngày', () => {
  let t = 0;
  const th = new EventThrottle(1000, 3, () => t);
  assert.deepEqual([th.allow('a'), th.allow('a'), th.allow('b')], [true, false, true]);
  t = 1500;
  assert.equal(th.allow('a'), true);
  assert.equal(th.allow('c'), false); // hết trần ngày
  t = 25 * 3600_000;
  assert.equal(th.allow('c'), true);
});

test('errorKey không chứa dữ liệu và phân biệt được lỗi khác nhau', () => {
  assert.notEqual(errorKey(new TypeError('a')), errorKey(new RangeError('a')));
  assert.ok(!errorKey(new Error('hỏng "tên Lan"')).includes('Lan'));
});
