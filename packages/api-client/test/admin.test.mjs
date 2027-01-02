import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdminClient, AdminRequestError } from '../dist/admin.js';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const UUID = '11111111-1111-4111-8111-111111111111';
const SESSION = { accessToken: 'acc-1', expiresIn: 600 };
const QUEUE = { items: [], nextCursor: null, pendingCount: 0 };

test('quản trị nhóm và xóa tin chỉ dùng đường dẫn của báo cáo', async () => {
  const page = { items: [{ id: UUID, title: 'Nhóm nói tiếng Việt', memberCount: 4 }], nextCursor: null };
  const m = mock(json(200, SESSION), json(200, page), new Response(null, { status: 204 }), new Response(null, { status: 204 }), json(200, { deleted: true }));
  const client = createAdminClient('http://gw.test', { fetch: m.fn });
  assert.deepEqual(await client.chatGroups({ cursor: UUID, limit: 2 }), page);
  await client.chatRenameGroup(UUID, { title: ' Tên mới ' });
  await client.chatDeleteGroup(UUID);
  assert.deepEqual(await client.chatDeleteReportedMessage(UUID), { deleted: true });
  assert.equal(m.calls[1].url, `http://gw.test/admin/v1/chat/groups?cursor=${UUID}&limit=2`);
  assert.equal(m.calls[2].init.method, 'PATCH');
  assert.deepEqual(JSON.parse(m.calls[2].init.body), { title: 'Tên mới' });
  assert.equal(m.calls[3].init.method, 'DELETE');
  assert.equal(m.calls[4].url, `http://gw.test/admin/v1/chat/reports/${UUID}/message`);
  assert.equal(m.calls[4].init.method, 'DELETE');
  assert.equal(m.calls[4].init.body, undefined);
});

test('tạo người học và xóa có TOTP qua phiên quản trị', async () => {
  const created = { id: UUID, backupCode: 'AAAA-BBBB-CCCC-DDDD' };
  const m = mock(json(200, SESSION), json(201, created), new Response(null, { status: 204 }));
  const client = createAdminClient('http://gw.test', { fetch: m.fn });
  assert.deepEqual(await client.createUser('nguoi.hoc', 'test-password'), created);
  assert.equal(await client.deleteUser(UUID, '012345'), undefined);
  assert.equal(m.calls[1].url, 'http://gw.test/admin/v1/users');
  assert.equal(m.calls[1].init.method, 'POST');
  assert.deepEqual(JSON.parse(m.calls[1].init.body), { username: 'nguoi.hoc', password: 'test-password' });
  assert.equal(m.calls[2].url, `http://gw.test/admin/v1/users/${UUID}`);
  assert.equal(m.calls[2].init.method, 'DELETE');
  assert.equal(m.calls[2].init.headers.Authorization, 'Bearer acc-1');
  assert.deepEqual(JSON.parse(m.calls[2].init.body), { code: '012345' });
});

/** fetch giả: nhận danh sách phản hồi theo thứ tự, ghi lại mọi lời gọi */
function mock(...responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const r = responses.shift();
    if (!r) throw new Error('hết phản hồi giả');
    if (r instanceof Error) throw r;
    return r instanceof Response ? r : r(url, init);
  };
  return { fn, calls };
}

test('healthProbe: gọi có xác thực, refresh khi 401 và phân biệt DB hỏng với mất kết nối', async () => {
  const ts = '2026-12-27T10:00:00.000Z';
  const dbDown = { gateway: 'healthy', database: 'db_unavailable', timestamp: ts };
  const m = mock(
    json(200, SESSION),
    json(401, { error: 'invalid_token' }),
    json(200, { accessToken: 'acc-2', expiresIn: 600 }),
    json(200, dbDown),
    new TypeError('fetch failed'),
    json(403, { error: 'forbidden' })
  );
  const client = createAdminClient('http://gw.test', { fetch: m.fn });
  assert.deepEqual(await client.healthProbe(), dbDown);
  assert.equal(m.calls[1].url, 'http://gw.test/admin/v1/metrics/health');
  assert.equal(m.calls[1].init.headers.Authorization, 'Bearer acc-1');
  assert.equal(m.calls[2].url, 'http://gw.test/admin/v1/auth/refresh');
  assert.equal(m.calls[3].init.headers.Authorization, 'Bearer acc-2');
  await assert.rejects(client.healthProbe(), (e) => e instanceof AdminRequestError && e.kind === 'offline');
  await assert.rejects(client.healthProbe(), (e) => e instanceof AdminRequestError && e.kind === 'forbidden' && e.status === 403);
  assert.equal(client.hasAccess(), true);
});

test('nhân viên, số liệu và quản lý sự kiện đi qua phiên quản trị', async () => {
  const update = { title: 'Lịch mới', startsAt: '2026-12-26T01:00:00Z', endsAt: '2026-12-26T02:00:00Z' };
  const event = { ...update, id: UUID, mine: true, state: 'draft', version: 1,
    questions: Array.from({ length: 5 }, () => ({ prompt: 'Từ', options: ['a', 'b', 'c', 'd'], correct: 0 })) };
  const m = mock(json(200, SESSION), json(200, { items: [] }), json(404, { error: 'not_found' }),
    json(200, { version: 1, events: [] }), json(200, event), json(200, event));
  const client = createAdminClient('http://gw.test', { fetch: m.fn });
  assert.deepEqual(await client.staff.list(), { items: [] });
  await assert.rejects(client.stats(), { status: 404 });
  assert.deepEqual(await client.managedPrivateEvents(), { version: 1, events: [] });
  assert.deepEqual(await client.updatePrivateEventDraft(UUID, update), event);
  assert.deepEqual(await client.rejectPrivateEvent(UUID, { reason: 'Sửa lịch' }), event);
  assert.deepEqual(m.calls.slice(1).map(({ url, init }) => [new URL(url).pathname, init.method, init.headers.Authorization]), [
    ['/admin/v1/staff', 'GET', 'Bearer acc-1'],
    ['/admin/v1/stats', 'GET', 'Bearer acc-1'],
    ['/admin/v1/private-events/management', 'GET', 'Bearer acc-1'],
    [`/admin/v1/private-events/${UUID}`, 'PUT', 'Bearer acc-1'],
    [`/admin/v1/private-events/${UUID}/reject`, 'POST', 'Bearer acc-1']
  ]);
});

test('client soạn nội dung người học dùng chung phiên và route soạn bài', async () => {
  const hash = 'a'.repeat(64);
  const current = {
    id: 'cc-1', kind: 'culture_card', rev: 1, status: 'draft', origin: 'manual', hash,
    doc: { title: 'Thẻ mới' }, editedByShort: null, editedAt: '2026-12-25T00:00:00.000Z',
    reviewedByShort: null, reviewedAt: null, rejectReason: null, deprecated: false,
  };
  const detail = { current, approved: null, revisions: [current] };
  const m = mock(json(200, SESSION), json(200, { items: [], total: 0 }), json(200, detail), json(200, detail));
  const client = createAdminClient('http://gw.test', { fetch: m.fn });
  await client.restore();
  await client.learnerContent.list({ kind: 'culture_card' });
  const body = { kind: 'culture_card', doc: { title: 'Thẻ mới' } };
  assert.deepEqual(await client.learnerContent.create(body), detail);
  await client.learnerContent.transition('cc-1', 'submit', { baseHash: hash });
  assert.equal(m.calls[1].url, 'http://gw.test/admin/v1/content/items?kind=culture_card');
  assert.deepEqual(JSON.parse(m.calls[2].init.body), body);
  assert.equal(m.calls[3].url, 'http://gw.test/admin/v1/content/items/cc-1/submit');
  assert.deepEqual(JSON.parse(m.calls[3].init.body), { baseHash: hash });
  assert.equal(m.calls[3].init.headers.Authorization, 'Bearer acc-1');
});

test('tải mẫu CSV có Bearer và giữ nguyên dữ liệu nhị phân sau khi làm mới phiên', async () => {
  const file = Buffer.from('\uFEFFvi,en\r\ncà,eggplant\r\n');
  const m = mock(json(200, SESSION), json(401, {}), json(200, { ...SESSION, accessToken: 'acc-2' }),
    new Response(file, { headers: { 'content-type': 'text/csv; charset=utf-8' } }));
  const client = createAdminClient('http://gw.test', { fetch: m.fn });
  const result = await client.contentImportTemplate('word', 'csv');
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), file);
  assert.equal(m.calls[1].url, 'http://gw.test/admin/v1/content/import/template/word.csv');
  assert.equal(m.calls[3].init.headers.Authorization, 'Bearer acc-2');
});

test('đăng nhập: cookie đi kèm (credentials include), không Bearer, access chỉ trong bộ nhớ', async () => {
  const m = mock(json(200, { ticket: 't'.repeat(40), next: 'totp' }), json(200, SESSION), json(200, QUEUE));
  const c = createAdminClient('http://gw.test/', { fetch: m.fn });
  const r = await c.login('chu', 'matkhau');
  assert.equal(r.next, 'totp');
  assert.equal(m.calls[0].url, 'http://gw.test/admin/v1/auth/login');
  assert.equal(m.calls[0].init.credentials, 'include');
  assert.equal(m.calls[0].init.headers.Authorization, undefined);
  assert.equal(c.hasAccess(), false);
  await c.totp('t'.repeat(40), { code: '123456' });
  assert.equal(c.hasAccess(), true);
  assert.deepEqual(JSON.parse(m.calls[1].init.body), { ticket: 't'.repeat(40), code: '123456' });
  await c.queue({ status: 'received', limit: 10 });
  assert.equal(m.calls[2].init.headers.Authorization, 'Bearer acc-1');
  assert.equal(m.calls[2].url, 'http://gw.test/admin/v1/queue?type=feedback&status=received&limit=10');
});

test('restore: khởi động lại client gọi refresh bằng cookie, không hỏi lại mã', async () => {
  const m = mock(json(200, SESSION), json(200, { userIdShort: 'abcd1234', roles: ['owner'] }));
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  assert.equal(await c.restore(), true);
  assert.equal(m.calls[0].url, 'http://gw.test/admin/v1/auth/refresh');
  assert.equal(m.calls[0].init.credentials, 'include');
  const s = await c.session();
  assert.deepEqual(s.roles, ['owner']);
});

test('restore: bỏ mọi dấu gạch chéo cuối URL mà không đổi phần đường dẫn bên trong', async () => {
  for (const [base, root] of [
    ['http://gw.test', 'http://gw.test'],
    ['http://gw.test/', 'http://gw.test'],
    ['http://gw.test///', 'http://gw.test'],
    ['https://gw.test/inner//path////', 'https://gw.test/inner//path'],
    ['', ''],
    ['////', ''],
  ]) {
    const m = mock(json(200, SESSION));
    const c = createAdminClient(base, { fetch: m.fn });
    assert.equal(await c.restore(), true);
    assert.equal(m.calls[0].url, `${root}/admin/v1/auth/refresh`);
    assert.equal(m.calls[0].init.credentials, 'include');
  }
});

test('tải tranh chỉ gửi tệp và hai mô tả, nhận ngay bản đã duyệt', async () => {
  const at = '2026-12-13T00:00:00.000Z';
  const alt = { altVi: 'Con bò', altEn: 'A cow' };
  const current = {
    id: 'm42', kind: 'media', rev: 1, status: 'approved', origin: 'manual', hash: 'b'.repeat(64),
    doc: { id: 'm42', kind: 'image', reviewed: true, ...alt },
    editedByShort: 'editor01', editedAt: at, reviewedByShort: 'editor01', reviewedAt: at,
    rejectReason: null, deprecated: false,
  };
  const response = { current, approved: current, revisions: [current] };
  const m = mock(json(200, SESSION), json(200, response));
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  await c.restore();
  const image = new File(['png'], 'cow.png', { type: 'image/png' });
  assert.deepEqual(await c.contentUploadImage(image, alt), response);
  assert.equal(m.calls[1].url, 'http://gw.test/admin/v1/content/media/upload');
  assert.deepEqual(Object.fromEntries(m.calls[1].init.body), { ...alt, file: image });
});

test('restore: không có cookie (401) => false, không ném', async () => {
  const m = mock(json(401, { error: 'session_expired' }));
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  assert.equal(await c.restore(), false);
});

test('401 giữa chừng: refresh đúng một lần rồi gửi lại đúng một lần', async () => {
  const m = mock(json(200, SESSION), json(401, { error: 'invalid_token' }), json(200, { accessToken: 'acc-2', expiresIn: 600 }), json(200, QUEUE));
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  await c.restore();
  const q = await c.queue();
  assert.equal(q.pendingCount, 0);
  assert.equal(m.calls.length, 4);
  assert.equal(m.calls[3].init.headers.Authorization, 'Bearer acc-2');
});

test('401 hai lần liên tiếp: session-expired + onSessionExpired, access bị xóa', async () => {
  let expired = 0;
  const m = mock(json(200, SESSION), json(401, { error: 'invalid_token' }), json(200, { accessToken: 'acc-2', expiresIn: 600 }), json(401, { error: 'invalid_token' }));
  const c = createAdminClient('http://gw.test', { fetch: m.fn, onSessionExpired: () => expired++ });
  await c.restore();
  await assert.rejects(c.queue(), (e) => e instanceof AdminRequestError && e.kind === 'session-expired');
  assert.equal(expired, 1);
  assert.equal(c.hasAccess(), false);
});

test('refresh hỏng (cookie hết hạn) => session-expired', async () => {
  let expired = 0;
  const m = mock(json(200, SESSION), json(401, { error: 'invalid_token' }), json(401, { error: 'session_expired' }));
  const c = createAdminClient('http://gw.test', { fetch: m.fn, onSessionExpired: () => expired++ });
  await c.restore();
  await assert.rejects(c.queue(), (e) => e.kind === 'session-expired');
  assert.equal(expired, 1);
});

test('nhiều request song song cùng lúc hết hạn: chỉ MỘT lần refresh', async () => {
  let refreshes = 0;
  const fn = async (url, init) => {
    if (url.endsWith('/auth/refresh')) {
      refreshes++;
      await new Promise((r) => setTimeout(r, 10));
      return json(200, { accessToken: `acc-${refreshes}`, expiresIn: 600 });
    }
    return init.headers.Authorization === 'Bearer acc-1' ? json(200, QUEUE) : json(401, { error: 'invalid_token' });
  };
  const c = createAdminClient('http://gw.test', { fetch: fn });
  await Promise.all([c.queue(), c.queue(), c.queue()]);
  assert.equal(refreshes, 1);
});

test('vai trò thấp: 403 => kind forbidden (không refresh, không đăng xuất)', async () => {
  const m = mock(json(200, SESSION), json(403, { error: 'forbidden' }));
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  await c.restore();
  await assert.rejects(c.audit(), (e) => e.kind === 'forbidden' && e.status === 403 && e.code === 'forbidden');
  assert.equal(c.hasAccess(), true);
});

test('lỗi mạng => offline; hết giờ => timeout', async () => {
  const c1 = createAdminClient('http://gw.test', { fetch: mock(new TypeError('fetch failed')).fn });
  await assert.rejects(c1.login('a', 'b'), (e) => e.kind === 'offline');
  const slow = (_u, init) => new Promise((_r, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('abort', 'AbortError'))));
  const c2 = createAdminClient('http://gw.test', { fetch: slow, timeoutMs: 20 });
  await assert.rejects(c2.login('a', 'b'), (e) => e.kind === 'timeout');
});

test('Tạo âm thanh: chờ hết 120 giây của nguồn chậm và lưu bản thu, không đổi timeout API khác', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const input = { text: 'Xin chào', dialect: 'north' };
  const audio = { ...input, id: UUID, key: 'a'.repeat(64), status: 'in_review', origin: 'worker',
    createdAt: '2026-12-14T00:00:00.000Z', needsHuman: false, canReview: false, rejectReason: null };
  const delayed = (ms, body) => (_url, init) => {
    t.mock.timers.tick(ms);
    init.signal.throwIfAborted();
    return json(200, body);
  };
  const m = mock(json(200, SESSION), delayed(125_000, audio), delayed(151_000, audio), delayed(16_000, QUEUE));
  const client = createAdminClient('http://gw.test', { fetch: m.fn });
  assert.deepEqual(await client.contentAudioSynthesize(input), audio);
  await assert.rejects(client.contentAudioSynthesize(input), (e) => e.kind === 'timeout');
  await assert.rejects(client.queue(), (e) => e.kind === 'timeout');
  assert.equal(m.calls.length, 4);
});

test('restore khi mất mạng: ném offline (không nhầm với "chưa đăng nhập")', async () => {
  const c = createAdminClient('http://gw.test', { fetch: mock(new TypeError('x')).fn });
  await assert.rejects(c.restore(), (e) => e.kind === 'offline');
});

test('phản hồi sai schema => contract (không đưa dữ liệu sai lên giao diện)', async () => {
  const m = mock(json(200, SESSION), json(200, { items: 'không phải mảng' }), json(200, 'không phải đối tượng'));
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  await c.restore();
  await assert.rejects(c.queue(), (e) => e.kind === 'contract');
  await assert.rejects(c.detail(UUID), (e) => e.kind === 'contract');
});

test('đăng nhập sai: 401 invalid_credentials; khóa: 429 rate_limited; chưa bật: 503 admin_disabled', async () => {
  const m = mock(json(401, { error: 'invalid_credentials' }), json(429, { error: 'rate_limited' }), json(503, { error: 'admin_disabled' }));
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  await assert.rejects(c.login('a', 'b'), (e) => e.kind === 'invalid-credentials' && e.code === 'invalid_credentials');
  await assert.rejects(c.login('a', 'b'), (e) => e.kind === 'rate-limited');
  await assert.rejects(c.login('a', 'b'), (e) => e.kind === 'disabled');
});

test('enroll → confirm: nhận 10 mã dự phòng và có access', async () => {
  const codes = Array.from({ length: 10 }, (_, i) => `abcd${i}-efgh${i}`);
  const m = mock(
    json(200, { otpauthUrl: 'otpauth://totp/x?secret=ABCDEFGH', secret: 'ABCDEFGH' }),
    json(200, { ...SESSION, backupCodes: codes })
  );
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  const e = await c.enroll('t'.repeat(40), 'aaaaa-bbbbb-ccccc');
  assert.equal(e.secret, 'ABCDEFGH');
  const r = await c.confirmTotp('t'.repeat(40), '654321');
  assert.equal(r.backupCodes.length, 10);
  assert.equal(c.hasAccess(), true);
});

test('setStatus: gửi đúng body; fileUrl: chỉ nhận http(s)', async () => {
  const detail = {
    id: UUID, kind: 'bug', body: 'x'.repeat(12), status: 'done', createdAt: '2026-11-26T00:00:00.000Z', events: [],
    context: { appVersion: '1.0.0', build: '1', platform: 'web', osVersion: 'x', locale: 'vi', route: '/', recentRoutes: [] },
    userIdShort: 'abcd1234', accountPendingDeletion: false, doneAt: null, files: []
  };
  const m = mock(json(200, SESSION), (u, i) => json(200, detail), json(200, { url: 'javascript:alert(1)', expiresAt: '2026-11-26T00:05:00.000Z' }), json(200, { url: 'http://gw.test/admin/v1/blob?k=a&exp=1&sig=b', expiresAt: '2026-11-26T00:05:00.000Z' }));
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  await c.restore();
  const d = await c.setStatus(UUID, { status: 'done', message: 'Cảm ơn bạn' });
  assert.equal(d.status, 'done');
  assert.equal(m.calls[1].url, `http://gw.test/admin/v1/feedback/${UUID}/status`);
  assert.deepEqual(JSON.parse(m.calls[1].init.body), { status: 'done', message: 'Cảm ơn bạn' });
  await assert.rejects(c.fileUrl(UUID, UUID), (e) => e.kind === 'contract');
  const ok = await c.fileUrl(UUID, UUID);
  assert.match(ok.url, /^http:\/\/gw\.test\//);
});

test('URL ký hết hạn: Gateway trả 403 => forbidden; tệp đã dọn 410 => gone', async () => {
  const m = mock(json(200, SESSION), json(410, { error: 'file_purged' }));
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  await c.restore();
  await assert.rejects(c.fileUrl(UUID, UUID), (e) => e.kind === 'gone');
});

test('đăng xuất: gọi /logout rồi xóa access dù mạng lỗi', async () => {
  const m = mock(json(200, SESSION), new TypeError('x'));
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  await c.restore();
  await assert.rejects(c.logout());
  assert.equal(c.hasAccess(), false);
});

const USER_ITEM = {
  id: UUID,
  kind: 'account',
  status: 'active',
  username: 'minh',
  handle: 'minh_vn',
  displayName: 'Minh',
  createdAt: '2026-12-01T00:00:00.000Z',
  lastActiveAt: '2026-12-20T00:00:00.000Z',
};
const USER_DETAIL = {
  ...USER_ITEM,
  deleteAt: null,
  lock: null,
  identities: [{ provider: 'password', display: 'minh', createdAt: '2026-12-01T00:00:00.000Z', lastUsedAt: null }],
  level: 2,
  activeSessions: 1,
  xp: 120,
  lessonsCompleted: 5,
  activeDays: 3,
  friends: 2,
  feedbackCount: 1,
  reportsAgainst: 0,
  chatRestricted: false,
};

test('users: gửi đúng đường dẫn + query và kiểm tra schema phản hồi', async () => {
  const m = mock(
    json(200, SESSION),
    json(200, { items: [USER_ITEM], nextCursor: 'cur-2' }),
    json(200, { items: [], nextCursor: null }),
    json(200, { items: 'sai-dang' })
  );
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  await c.restore();
  const r = await c.users({ q: 'tên', status: 'locked', kind: 'account', cursor: 'c1', limit: 15 });
  assert.equal(r.nextCursor, 'cur-2');
  assert.equal(r.items[0].id, UUID);
  assert.equal(m.calls[1].init.method, 'GET');
  assert.equal(m.calls[1].url, 'http://gw.test/admin/v1/users?q=t%C3%AAn&status=locked&kind=account&cursor=c1&limit=15');
  assert.equal(m.calls[1].init.headers.Authorization, 'Bearer acc-1');

  await c.users();
  assert.equal(m.calls[2].url, 'http://gw.test/admin/v1/users');
  await assert.rejects(c.users(), (e) => e instanceof AdminRequestError && e.kind === 'contract');
});

test('user: mã hóa id trên đường dẫn, kiểm tra schema và lỗi 404', async () => {
  const m = mock(json(200, SESSION), json(200, USER_DETAIL), json(404, { error: 'not_found' }));
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  await c.restore();
  const d = await c.user('u/1?a=b');
  assert.equal(d.username, 'minh');
  assert.equal(m.calls[1].init.method, 'GET');
  assert.equal(m.calls[1].url, 'http://gw.test/admin/v1/users/u%2F1%3Fa%3Db');
  await assert.rejects(c.user(UUID), (e) => e instanceof AdminRequestError && e.kind === 'not-found' && e.status === 404);
});

test('lockUser và unlockUser: đúng đường dẫn, thân và xử lý lỗi 403/404', async () => {
  const locked = { ...USER_DETAIL, status: 'locked', lock: { at: '2026-12-21T00:00:00.000Z', reason: 'Vi phạm quy tắc' } };
  const m = mock(
    json(200, SESSION),
    json(200, locked),
    json(200, USER_DETAIL),
    json(403, { error: 'forbidden' }),
    json(404, { error: 'not_found' })
  );
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  await c.restore();

  const rLock = await c.lockUser('u/1', 'Vi phạm quy tắc');
  assert.equal(rLock.status, 'locked');
  assert.equal(m.calls[1].init.method, 'POST');
  assert.equal(m.calls[1].url, 'http://gw.test/admin/v1/users/u%2F1/lock');
  assert.deepEqual(JSON.parse(m.calls[1].init.body), { reason: 'Vi phạm quy tắc' });

  const rUnlock = await c.unlockUser('u/1');
  assert.equal(rUnlock.status, 'active');
  assert.equal(m.calls[2].init.method, 'POST');
  assert.equal(m.calls[2].url, 'http://gw.test/admin/v1/users/u%2F1/unlock');
  assert.equal(m.calls[2].init.body, undefined);
  assert.equal(m.calls[2].init.headers['Content-Type'], undefined);

  await assert.rejects(c.lockUser(UUID, 'lý do'), (e) => e instanceof AdminRequestError && e.kind === 'forbidden' && e.status === 403);
  await assert.rejects(c.unlockUser(UUID), (e) => e instanceof AdminRequestError && e.kind === 'not-found' && e.status === 404);
});

test('audit: gửi bộ lọc actor và tương thích cả Gateway cũ lẫn mới (actorUsername/targetName tùy chọn)', async () => {
  const at = '2026-12-20T00:00:00.000Z';
  const oldRow = { id: 1, at, actorKind: 'cli', actorUserIdShort: null, action: 'account.create', targetType: 'admin_account', targetId: 'abcd1234', meta: {} };
  const newRow = {
    id: 2, at, actorKind: 'user', actorUserIdShort: '11111111', actorUsername: 'chu.app',
    action: 'user.lock', targetType: 'user', targetId: '22222222', targetName: 'lan.anh', meta: {}
  };
  const m = mock(
    json(200, SESSION),
    json(200, { items: [oldRow], nextCursor: null }),
    json(200, { items: [newRow], nextCursor: null })
  );
  const c = createAdminClient('http://gw.test', { fetch: m.fn });
  await c.restore();

  const oldRes = await c.audit({ action: 'account.create' });
  assert.equal(oldRes.items[0].actorUsername, undefined);
  assert.equal(oldRes.items[0].targetName, undefined);
  assert.equal(m.calls[1].url, 'http://gw.test/admin/v1/audit?action=account.create');

  const newRes = await c.audit({ actor: 'chu.app', action: 'user.lock' });
  assert.equal(newRes.items[0].actorUsername, 'chu.app');
  assert.equal(newRes.items[0].targetName, 'lan.anh');
  assert.equal(m.calls[2].url, 'http://gw.test/admin/v1/audit?action=user.lock&actor=chu.app');
});
