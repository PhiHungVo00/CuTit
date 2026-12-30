import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createAdminClient } from '@vietlearning/api-client/admin';
import { App } from './App.js';
import { I18nProvider } from './i18n.js';
import type { SessionHandle } from './session.js';
// Nạp trước mô-đun để thời gian biên dịch của Vite không nằm trong lúc chờ kiểm tra giao diện.
import './content/ContentListPage.js';
import './metrics/MetricsPage.js';
import './settings/SettingsPage.js';
import './jobs/JobsPage.js';
import './staff/StaffPage.js';
import './content/PrivateEventsWorkspace.js';

const ID = '11111111-1111-4111-8111-111111111111';
const FILE_IMG = '22222222-2222-4222-8222-222222222222';
const FILE_VID = '33333333-3333-4333-8333-333333333333';
const TICKET = 't'.repeat(40);
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const queueItem = (over: Record<string, unknown> = {}) => ({
  type: 'feedback', id: ID, kind: 'bug', excerpt: 'App bị đứng khi mở màn phát âm', status: 'received', appVersion: '1.2.0',
  route: '/speech', fileCount: 2, createdAt: '2026-11-26T01:00:00.000Z', accountPendingDeletion: false, ...over
});
const detail = (over: Record<string, unknown> = {}) => ({
  id: ID, kind: 'bug', body: 'Nội dung <img src=x onerror=alert(1)> thử', status: 'received', createdAt: '2026-11-26T01:00:00.000Z', events: [],
  context: { appVersion: '1.2.0', build: '1002000', platform: 'android', osVersion: 'Android 15', locale: 'vi', route: '/speech', recentRoutes: ['/learn'] },
  userIdShort: 'abcd1234', accountPendingDeletion: false, doneAt: null,
  files: [
    { id: FILE_IMG, media: 'image', contentType: 'image/png', bytes: 1000, durationMs: null, purged: false },
    { id: FILE_VID, media: 'video', contentType: 'video/mp4', bytes: 5000, durationMs: 4000, purged: false }
  ], ...over
});

interface Gw {
  calls: Array<{ method: string; path: string; body?: unknown; auth?: string }>;
  roles: string[];
  loginNext: 'totp' | 'enroll';
  refreshOk: boolean;
  failProtected: number; // số lần trả 401 cho request có phiên
  queue: (query: URLSearchParams) => unknown;
  fileCount: number;
  down?: boolean; // mất Gateway: fetch ném lỗi mạng
  manageEvents?: boolean;
}

function gateway(over: Partial<Gw> = {}) {
  const g: Gw = { calls: [], roles: ['owner'], loginNext: 'totp', refreshOk: true, failProtected: 0, queue: () => ({ items: [queueItem()], nextCursor: null, pendingCount: 3 }), fileCount: 0, ...over };
  let cur = detail();
  let eventTitle = 'Buổi học thử';
  const event = () => ({
    id: ID, title: eventTitle, mine: true, state: 'draft', version: 1,
    startsAt: new Date(Date.now() + 3_600_000).toISOString(),
    endsAt: new Date(Date.now() + 7_200_000).toISOString(),
    questions: Array.from({ length: 5 }, () => ({ prompt: 'Từ', options: ['a', 'b', 'c', 'd'], correct: 0 }))
  });
  const fn = async (url: string, init: RequestInit) => {
    if (g.down) throw new TypeError('Failed to fetch');
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    const auth = (init.headers as Record<string, string>).Authorization;
    g.calls.push({ method: init.method!, path: u.pathname + u.search, body, auth });
    const p = u.pathname;
    if (p === '/admin/v1/auth/login') return json(200, { ticket: TICKET, next: g.loginNext });
    if (p === '/admin/v1/auth/totp') return body.code === '000000' ? json(401, { error: 'totp_invalid' }) : json(200, { accessToken: 'acc', expiresIn: 600 });
    if (p === '/admin/v1/auth/totp/enroll') return json(200, { otpauthUrl: 'otpauth://totp/BeCuTit:chu?secret=JBSWY3DPEHPK3PXP', secret: 'JBSWY3DPEHPK3PXP' });
    if (p === '/admin/v1/auth/totp/confirm') return json(200, { accessToken: 'acc', expiresIn: 600, backupCodes: Array.from({ length: 10 }, (_, i) => `abcd${i}-wxyz${i}`) });
    if (p === '/admin/v1/auth/refresh') return g.refreshOk ? json(200, { accessToken: 'acc', expiresIn: 600 }) : json(401, { error: 'session_expired' });
    if (p === '/admin/v1/auth/logout') return new Response(null, { status: 204 });
    if (g.failProtected > 0) {
      g.failProtected--;
      return json(401, { error: 'invalid_token' });
    }
    if (p === '/admin/v1/session') return json(200, { userIdShort: 'abcd1234', roles: g.roles });
    if (p === '/admin/v1/content/items') return json(200, { items: [], total: 0 });
    if (p === '/admin/v1/staff') return json(200, { items: [] });
    if (g.manageEvents) {
      if (p === '/admin/v1/private-events') return json(200, { version: 1, events: [event()] });
      if (p === '/admin/v1/private-events/management') {
        return json(200, { version: 1, events: [{ ...event(), participation: { registered: 0, completed: 0 }, rejectionReason: null }] });
      }
      if (p === `/admin/v1/private-events/${ID}` && init.method === 'PUT') {
        eventTitle = body.title;
        return json(200, event());
      }
    }
    if (p === '/admin/v1/queue') return json(200, g.queue(u.searchParams));
    if (p === `/admin/v1/feedback/${ID}`) return json(200, cur);
    if (p === `/admin/v1/feedback/${ID}/status`) {
      cur = detail({ status: body.status, events: [{ at: '2026-11-26T02:00:00.000Z', status: body.status, message: body.message ?? null }] });
      return json(200, cur);
    }
    if (p.endsWith('/url')) return json(200, { url: `http://gw.test/admin/v1/blob?k=${p.includes(FILE_IMG) ? 'img' : 'vid'}&n=${++g.fileCount}`, expiresAt: '2026-11-26T03:00:00.000Z' });
    if (p === '/admin/v1/metrics') {
      return json(200, {
        generatedAt: '2026-12-25T10:00:00.000Z',
        users: { total: 5, guests: 2, new7d: 1, locked: 0, pendingDeletion: 0, activeToday: 3, active7d: 4 },
        ai: [{ capability: 'llm', today: 10, last7d: 50 }],
        social: { friendships: 2, messages7d: 9, calls7d: 1, relaySeconds7d: 30, openChatReports: 0, activeRestrictions: 0 },
        openFeedback: 3,
        pushDevices: 4,
        storage: { feedbackFiles: 0, feedbackBytes: 0, chatFiles: 0, chatBytes: 0, audioAssets: 0, pendingBlobDeletions: 0 },
        content: {
          latestReleaseVersion: null,
          entries: { draft: 0, in_review: 0, approved: 0, rejected: 0, superseded: 0, deprecated: 0 },
          audio: { draft: 0, in_review: 0, approved: 0, rejected: 0, superseded: 0, needsHuman: 0 },
          jobs: { queued: 0, running: 0, ready: 0, failed: 0, accepted: 0 }
        },
        features: [{ key: 'chat', on: true }]
      });
    }
    if (p === '/admin/v1/settings') {
      const vals = {
        chat: true, liveCall: true, privateEvents: false, friendChallenges: true, diligence: true, push: false,
        tutor: true, stt: true, tts: false, vision: true, aiImport: false, privateEventSharing: false,
        GLOBAL_MAX_TURNS_PER_DAY: 1000, GLOBAL_MAX_LLM_TOKENS_PER_DAY: 500000, GLOBAL_MAX_STT_SECONDS_PER_DAY: 3600,
        GLOBAL_MAX_VISION_PER_DAY: 500, GLOBAL_MAX_LIVE_SECONDS_PER_DAY: 1800, LIVE_MAX_CALL_SECONDS: 300, LIVE_MAX_SECONDS_PER_DAY: 600
      };
      const channels = {
        web: { latestBuild: 0, latestVersion: '0.0.0', minBuild: 0, notes: null },
        play: { latestBuild: 0, latestVersion: '0.0.0', minBuild: 0, notes: null },
        apk: { latestBuild: 0, latestVersion: '0.0.0', minBuild: 0, notes: null }
      };
      return json(200, { ceilings: vals, effective: vals, overrides: {}, appVersions: { file: channels, effective: channels, overrides: {} } });
    }
    if (p === '/admin/v1/audit') return json(200, { items: [{ id: 1, at: '2026-11-26T01:00:00.000Z', actorKind: 'user', actorUserIdShort: 'abcd1234', action: 'auth.login', targetType: 'user', targetId: 'abcd1234', meta: {} }], nextCursor: null });
    if (p === '/admin/v1/jobs') return json(200, { items: [{ id: ID, kind: 'import', status: 'failed', format: 'csv', error: 'invalid_csv', createdByShort: 'abcd1234', createdAt: '2026-12-20T01:00:00.000Z', updatedAt: '2026-12-20T01:00:00.000Z' }], nextCursor: null });
    return json(404, { error: 'not_found' });
  };
  return { g, fn };
}

function setup(over: Partial<Gw> = {}) {
  const { g, fn } = gateway(over);
  const listeners = new Set<() => void>();
  const client = createAdminClient('http://gw.test', { fetch: fn as unknown as typeof fetch, onSessionExpired: () => listeners.forEach((f) => f()) });
  const handle: SessionHandle = { client, onExpired: (f) => (listeners.add(f), () => void listeners.delete(f)) };
  render(
    <I18nProvider initial="vi">
      <App handle={handle} />
    </I18nProvider>
  );
  return g;
}

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
it('chỉ chủ app thấy mục Nhân viên và tải danh sách khi mở', async () => {
  const owner = setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Nhân viên' }));
  expect(await screen.findByRole('button', { name: 'Thêm nhân viên' })).toBeTruthy();
  await waitFor(() => expect(owner.calls).toContainEqual(expect.objectContaining({
    method: 'GET', path: '/admin/v1/staff', auth: 'Bearer acc'
  })));
});

it('nhân viên hỗ trợ không thấy mục Nhân viên', async () => {
  const support = setup({ roles: ['support'] });
  await screen.findByRole('heading', { name: 'Góp ý bài học', level: 1 });
  expect(screen.queryByRole('button', { name: 'Nhân viên' })).toBeNull();
  expect(support.calls.some(({ path }) => path === '/admin/v1/staff')).toBe(false);
});

it('mở điều khiển sự kiện bên cạnh lịch và cập nhật lịch sau khi sửa bản nháp', async () => {
  const g = setup({ manageEvents: true });
  const menu = await screen.findByRole('navigation');
  const entry = within(menu).queryByRole('button', { name: 'Sự kiện nhóm' });
  if (import.meta.env.VITE_PRIVATE_EVENTS_ENABLED !== 'true') {
    expect(entry).toBeNull();
    return;
  }
  fireEvent.click(entry!);
  const controls = await screen.findByRole('region', { name: 'Quản lý sự kiện' });
  fireEvent.click(within(controls).getByRole('button', { name: 'Sửa bản nháp' }));
  fireEvent.change(within(controls).getByLabelText('Tên sự kiện'), { target: { value: 'Lịch đã sửa' } });
  fireEvent.click(within(controls).getByRole('button', { name: 'Lưu bản nháp' }));
  await waitFor(() => expect(g.calls).toContainEqual(expect.objectContaining({
    method: 'PUT', path: `/admin/v1/private-events/${ID}`, body: expect.objectContaining({ title: 'Lịch đã sửa' })
  })));
  await waitFor(() => expect(screen.getAllByText('Lịch đã sửa')).toHaveLength(2));
});
async function signIn() {
  await screen.findByRole('heading', { name: 'Đăng nhập quản trị' });
  type('Tên đăng nhập', 'chu');
  type('Mật khẩu', 'matkhau-manh-1');
  fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));
}

describe('mất Gateway', () => {
  it('màn lỗi kết nối có đúng một h1 và nút Thử lại', async () => {
    setup({ down: true });
    expect((await screen.findByRole('heading', { level: 1, name: 'Quản trị Bé Cu Tít' })).tagName).toBe('H1');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy();
  });
});

describe('đăng nhập', () => {
  it('mật khẩu → mã 6 số → hàng chờ (có số chưa xong); không ghi gì vào localStorage', async () => {
    const g = setup({ refreshOk: false });
    await signIn();
    await screen.findByRole('heading', { name: 'Nhập mã 6 số' });
    type('Mã 6 số', '123456');
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    await screen.findByRole('heading', { name: 'Góp ý chờ xử lý' });
    expect(await screen.findByText('3 chưa xong')).toBeTruthy();
    expect(g.calls.find((c) => c.path === '/admin/v1/auth/totp')?.body).toEqual({ ticket: TICKET, code: '123456' });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('mã sai: báo lỗi, ở lại màn mã', async () => {
    setup({ refreshOk: false });
    await signIn();
    await screen.findByRole('heading', { name: 'Nhập mã 6 số' });
    type('Mã 6 số', '000000');
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Mã không đúng/);
  });

  it('lần đầu: mã mời → QR + chuỗi bí mật → xác nhận → 10 mã dự phòng, phải bấm "Tôi đã lưu" mới vào', async () => {
    setup({ refreshOk: false, loginNext: 'enroll' });
    await signIn();
    await screen.findByRole('heading', { name: 'Đăng ký mã 6 số lần đầu' });
    type('Mã mời', 'abcde-fghij-klmno');
    fireEvent.click(screen.getByRole('button', { name: 'Tạo mã QR' }));
    await screen.findByRole('heading', { name: 'Quét mã QR' });
    expect(screen.getByRole('img', { name: /Mã QR/ })).toBeTruthy();
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeTruthy();
    type('Mã 6 số', '654321');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await screen.findByRole('heading', { name: 'Chép 10 mã dự phòng' });
    expect(within(screen.getByRole('list', { name: 'Chép 10 mã dự phòng' })).getAllByRole('listitem')).toHaveLength(10);
    expect(screen.queryByRole('heading', { name: 'Góp ý chờ xử lý' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tôi đã lưu' }));
    await screen.findByRole('heading', { name: 'Góp ý chờ xử lý' });
  });

  it('tải lại trang: khôi phục phiên bằng cookie, không hỏi lại mật khẩu/mã', async () => {
    const g = setup();
    await screen.findByRole('heading', { name: 'Góp ý chờ xử lý' });
    expect(g.calls[0]!.path).toBe('/admin/v1/auth/refresh');
    expect(screen.queryByLabelText('Mật khẩu')).toBeNull();
  });

  it('mất mạng khi đăng nhập: báo lỗi dễ hiểu', async () => {
    const client = createAdminClient('http://gw.test', { fetch: (async (u: string) => (u.endsWith('/refresh') ? json(401, {}) : Promise.reject(new TypeError('x')))) as unknown as typeof fetch });
    render(<I18nProvider initial="vi"><App handle={{ client, onExpired: () => () => undefined }} /></I18nProvider>);
    await signIn();
    expect((await screen.findByRole('alert')).textContent).toMatch(/Không kết nối được máy chủ/);
  });
});

describe('hàng chờ và chi tiết', () => {
  it('bộ lọc đổi query; chọn dòng → chi tiết hiện ảnh (img) và video (controls) bằng URL ký; nội dung HTML chỉ là chữ', async () => {
    const g = setup();
    await screen.findByText('App bị đứng khi mở màn phát âm');
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'done' } });
    await waitFor(() => expect(g.calls.some((c) => c.path.includes('/queue') && c.path.includes('status=done'))).toBe(true));
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: '' } });
    fireEvent.click(await screen.findByRole('button', { name: /App bị đứng/ }));
    const img = (await screen.findByRole('img', { name: 'Ảnh đính kèm 1' })) as HTMLImageElement;
    expect(img.src).toMatch(/^http:\/\/gw\.test\/admin\/v1\/blob\?k=img/);
    const video = await screen.findByLabelText('Video đính kèm 2');
    expect(video.tagName).toBe('VIDEO');
    expect(video.hasAttribute('controls')).toBe(true);
    // nội dung người dùng chứa thẻ HTML: phải hiện thành chữ, không tạo phần tử
    expect(screen.getByText(/Nội dung <img src=x onerror=alert\(1\)> thử/)).toBeTruthy();
    expect(document.querySelectorAll('img[src="x"]').length).toBe(0);
    expect(document.querySelector('iframe, object, embed')).toBeNull();
  });

  it('URL ký hết hạn / ảnh lỗi: hiện nút "Tải lại tệp" và xin URL mới', async () => {
    const g = setup();
    fireEvent.click(await screen.findByRole('button', { name: /App bị đứng/ }));
    const img = await screen.findByRole('img', { name: 'Ảnh đính kèm 1' });
    fireEvent.error(img);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Tải lại tệp' }))[0]!);
    await waitFor(() => expect(g.calls.filter((c) => c.path.includes(`/files/${FILE_IMG}/url`)).length).toBe(2));
    expect(await screen.findByRole('img', { name: 'Ảnh đính kèm 1' })).toBeTruthy();
  });

  it('đổi ngôn ngữ KHÔNG tải lại hàng chờ/chi tiết và không xin lại URL tệp (mỗi lần xin ghi nhật ký)', async () => {
    const g = setup();
    fireEvent.click(await screen.findByRole('button', { name: /App bị đứng/ }));
    await screen.findByRole('img', { name: 'Ảnh đính kèm 1' });
    const before = g.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    await screen.findByRole('heading', { name: 'Feedback detail' });
    await new Promise((r) => setTimeout(r, 50));
    expect(g.calls.length).toBe(before);
  });

  it('lưu trạng thái + lời nhắn: gửi đúng body, danh sách cập nhật', async () => {
    const g = setup();
    fireEvent.click(await screen.findByRole('button', { name: /App bị đứng/ }));
    await screen.findByRole('heading', { name: 'Chi tiết góp ý' });
    fireEvent.change(screen.getByLabelText('Trạng thái mới'), { target: { value: 'done' } });
    fireEvent.change(screen.getByLabelText(/Lời nhắn cho người gửi/), { target: { value: '  Đã sửa ở bản 1.2.1  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi' }));
    await screen.findByText('Đã lưu.');
    expect(g.calls.find((c) => c.path.endsWith('/status'))?.body).toEqual({ status: 'done', message: 'Đã sửa ở bản 1.2.1' });
    const row = screen.getByRole('button', { name: /App bị đứng/ });
    expect(within(row).getByText('Đã xong')).toBeTruthy();
  });

  it('lời nhắn tối đa 1000 ký tự (ô nhập chặn ở maxlength)', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /App bị đứng/ }));
    const ta = (await screen.findByLabelText(/Lời nhắn cho người gửi/)) as HTMLTextAreaElement;
    expect(ta.maxLength).toBe(1000);
  });

  it.each([
    { roles: ['editor'], release: false },
    { roles: ['reviewer'], release: true },
  ])('mở thẳng Nội dung cho $roles, không gọi hàng chờ của chủ app', async ({ roles, release }) => {
    const g = setup({ roles });
    await screen.findByRole('heading', { level: 1, name: 'Kho nội dung' });
    await waitFor(() => expect(g.calls.some((c) => c.path.startsWith('/admin/v1/content/items'))).toBe(true));
    expect(g.calls.some((c) => c.path.startsWith('/admin/v1/queue'))).toBe(false);
    const nav = within(screen.getByRole('navigation'));
    expect(nav.queryByRole('button', { name: /Góp ý bài học|Báo cáo chat|Nhật ký/ })).toBeNull();
    expect(nav.queryAllByRole('button', { name: 'Phát hành nội dung' })).toHaveLength(release ? 1 : 0);
    expect(nav.queryAllByRole('button', { name: 'Chờ duyệt' })).toHaveLength(release ? 1 : 0);
  });

  it('chỉ có quyền hỗ trợ: vào thẳng Góp ý, thấy đúng mục được phép, không gọi chat_report, audit hay content', async () => {
    const g = setup({ roles: ['support'] });
    await screen.findByRole('heading', { level: 1, name: 'Góp ý bài học' });
    expect(await screen.findByText('3 chưa xong')).toBeTruthy();
    await waitFor(() => expect(g.calls.some((c) => c.path.includes('/admin/v1/queue') && c.path.includes('type=feedback'))).toBe(true));
    expect(g.calls.some((c) => c.path.includes('chat_report') || c.path.startsWith('/admin/v1/audit') || c.path.startsWith('/admin/v1/content'))).toBe(false);
    const nav = within(screen.getByRole('navigation'));
    expect(nav.getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Góp ý bài học', 'Tài khoản']);
    expect(nav.queryByRole('button', { name: /Báo cáo chat|Nhật ký|Kho nội dung|Chủ đề|Nhập\/xuất|Phát hành|Chờ duyệt/ })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /App bị đứng/ }));
    await screen.findByRole('img', { name: 'Ảnh đính kèm 1' });
    expect(screen.queryByText(/chỉ được xem/i)).toBeNull();
    expect(screen.getByRole('button', { name: 'Lưu và gửi' })).toBeTruthy();
  });

  it('support kiêm editor mở Góp ý trước, không thấy Báo cáo chat hay Nhật ký và vẫn mở được Kho nội dung', async () => {
    const g = setup({ roles: ['support', 'editor'] });
    await screen.findByRole('heading', { level: 1, name: 'Góp ý bài học' });
    await waitFor(() => expect(g.calls.some((c) => c.path.includes('/admin/v1/queue') && c.path.includes('type=feedback'))).toBe(true));
    expect(g.calls.some((c) => c.path.includes('chat_report') || c.path.startsWith('/admin/v1/audit'))).toBe(false);
    const nav = within(screen.getByRole('navigation'));
    expect(nav.getByRole('button', { name: 'Góp ý bài học' })).toBeTruthy();
    expect(nav.getByRole('button', { name: 'Kho nội dung' })).toBeTruthy();
    expect(nav.queryByRole('button', { name: /Báo cáo chat|Nhật ký|Phát hành nội dung|Chờ duyệt/ })).toBeNull();
    fireEvent.click(nav.getByRole('button', { name: 'Kho nội dung' }));
    await screen.findByRole('heading', { level: 1, name: 'Kho nội dung' });
    await waitFor(() => expect(g.calls.some((c) => c.path.startsWith('/admin/v1/content/items'))).toBe(true));
  });

  it('không có vai trò nào: nêu lý do, đổi ngôn ngữ và đăng xuất, không tải dữ liệu', async () => {
    const { g, fn } = gateway({ roles: [] });
    const listeners = new Set<() => void>();
    const rawClient = createAdminClient('http://gw.test', { fetch: fn as unknown as typeof fetch, onSessionExpired: () => listeners.forEach((f) => f()) });
    // AdminSessionInfoSchema đòi tối thiểu 1 vai trò; bỏ qua bước parse /session ở đây để giữ độ phủ nhánh phòng vệ noWorkspace
    const client = {
      ...rawClient,
      session: async () => {
        await fn('http://gw.test/admin/v1/session', { method: 'GET', headers: {} });
        return { userIdShort: 'abcd1234', roles: [] };
      },
    };
    render(
      <I18nProvider initial="vi">
        <App handle={{ client, onExpired: (f) => (listeners.add(f), () => void listeners.delete(f)) }} />
      </I18nProvider>
    );
    await screen.findByText(/chưa được phân quyền vào mục nào/i);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(g.calls.map((c) => c.path)).toEqual(['/admin/v1/auth/refresh', '/admin/v1/session']);
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByText(/does not have access to any sections/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tiếng Việt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    await screen.findByRole('heading', { name: 'Đăng nhập quản trị' });
  });

  it('chủ app kiêm vai trò khác vẫn vào Góp ý và quản lý báo cáo', async () => {
    setup({ roles: ['support', 'owner'] });
    await screen.findByRole('heading', { level: 1, name: 'Góp ý bài học' });
    expect(screen.getByRole('button', { name: 'Báo cáo chat' })).toBeTruthy();
    expect(await screen.findByText('3 chưa xong')).toBeTruthy();
  });

  it('mỗi mục điều hướng quản trị có một hình khác nhau, nhãn vẫn dành cho trình đọc màn hình', async () => {
    setup();
    const menu = await screen.findByRole('navigation');
    const buttons = within(menu).getAllByRole('button');
    const eventsEnabled = import.meta.env.VITE_PRIVATE_EVENTS_ENABLED === 'true';
    expect(buttons).toHaveLength(eventsEnabled ? 16 : 15);
    expect(within(menu).queryAllByRole('button', { name: 'Sự kiện nhóm' })).toHaveLength(eventsEnabled ? 1 : 0);
    const opsGroup = within(menu).getByRole('group', { name: 'Vận hành' });
    expect(within(opsGroup).getAllByRole('button').slice(0, 2).map((b) => b.textContent?.trim())).toEqual(['Số liệu', 'Bật/tắt và giới hạn']);
    const shapes = buttons.map((button) => {
      const svg = button.querySelector('svg');
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(button.textContent?.trim()).not.toBe('');
      return svg?.innerHTML;
    });
    expect(new Set(shapes).size).toBe(buttons.length);
  });

  it('owner thấy và mở được trang Số liệu, trang mặc định vẫn là hàng chờ góp ý', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Góp ý chờ xử lý' });
    fireEvent.click(await screen.findByRole('button', { name: 'Số liệu' }));
    await screen.findByRole('heading', { name: 'Số liệu vận hành', level: 2 });
    expect(await screen.findByText('Hội thoại AI (token)')).toBeTruthy();
  });

  it('owner thấy và mở được trang Bật/tắt và giới hạn', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Góp ý chờ xử lý' });
    fireEvent.click(await screen.findByRole('button', { name: 'Bật/tắt và giới hạn' }));
    await screen.findByRole('heading', { name: 'Bật/tắt và giới hạn', level: 2 });
    expect(await screen.findByRole('switch', { name: 'Trò chuyện' })).toBeTruthy();
  });

  it('owner thấy nhật ký quản trị', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Nhật ký quản trị' }));
    await screen.findByRole('heading', { name: 'Nhật ký quản trị', level: 2 });
    expect(await screen.findByText('Phiên đăng nhập mới', { selector: 'h3' })).toBeTruthy();
  });

  it('owner thấy và mở được trang Việc nền', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Việc nền' }));
    await screen.findByRole('heading', { name: 'Danh sách việc nền', level: 2 });
    expect(await screen.findByText('invalid_csv')).toBeTruthy();
  });

  it('server trả dữ liệu sai schema: không hiển thị, báo lỗi', async () => {
    setup({ queue: () => ({ items: 'hỏng' }) });
    expect((await screen.findByRole('alert')).textContent).toMatch(/không đúng dạng/);
  });
});

describe('hết hạn phiên', () => {
  it('401 hai lần liên tiếp giữa chừng → về màn đăng nhập kèm thông báo', async () => {
    // lần đầu vào hàng chờ ổn; sau đó mọi request có phiên bị 401 và refresh cũng hỏng
    const g = setup();
    fireEvent.click(await screen.findByRole('button', { name: /App bị đứng/ }));
    await screen.findByRole('heading', { name: 'Chi tiết góp ý' });
    g.failProtected = 99;
    g.refreshOk = false;
    fireEvent.change(screen.getByLabelText('Trạng thái mới'), { target: { value: 'done' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi' }));
    await screen.findByRole('heading', { name: 'Đăng nhập quản trị' });
    expect(screen.getByRole('status').textContent).toMatch(/Phiên đã hết hạn/);
  });

  it('đăng xuất: gọi /logout và về màn đăng nhập', async () => {
    const g = setup();
    await screen.findByRole('heading', { name: 'Góp ý chờ xử lý' });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    await screen.findByRole('heading', { name: 'Đăng nhập quản trị' });
    expect(g.calls.some((c) => c.path === '/admin/v1/auth/logout')).toBe(true);
  });

  it('còn thay đổi chưa lưu ở SettingsPage: hỏi khi chuyển menu và đăng xuất; giữ chữ khi hết hạn phiên', async () => {
    const g = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Bật/tắt và giới hạn' }));
    const chatSwitch = (await screen.findByRole('switch', { name: 'Trò chuyện' })) as HTMLInputElement;
    fireEvent.click(chatSwitch);
    expect(chatSwitch.checked).toBe(false);

    // Chuyển menu -> hỏi -> Ở lại
    fireEvent.click(screen.getByRole('button', { name: 'Số liệu' }));
    expect(screen.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ở lại' }));
    expect(screen.getByRole('heading', { name: 'Bật/tắt và giới hạn', level: 2 })).toBeTruthy();
    expect(chatSwitch.checked).toBe(false);

    // Hết hạn phiên khi đang có thay đổi -> mở lớp đăng nhập đè lên trên, giữ cây trình soạn
    g.failProtected = 99;
    g.refreshOk = false;
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    const reauthDialog = await screen.findByRole('dialog', { name: 'Đăng nhập quản trị' });
    expect(within(reauthDialog).getByRole('status').textContent).toMatch(/vẫn được giữ nguyên/);
    expect(document.querySelector('.ops-main')?.hasAttribute('inert')).toBe(true);
    expect(document.querySelector('.ops-rail')?.hasAttribute('inert')).toBe(true);
    expect(chatSwitch.isConnected && !chatSwitch.checked).toBe(true);

    // Đăng nhập lại thành công -> đóng lớp đè, vẫn giữ nguyên trạng thái đang sửa
    g.failProtected = 0;
    g.refreshOk = true;
    fireEvent.change(within(reauthDialog).getByLabelText('Tên đăng nhập'), { target: { value: 'chu' } });
    fireEvent.change(within(reauthDialog).getByLabelText('Mật khẩu'), { target: { value: 'matkhau-manh-1' } });
    fireEvent.click(within(reauthDialog).getByRole('button', { name: 'Tiếp tục' }));
    const totpInput = await within(reauthDialog).findByLabelText('Mã 6 số');
    fireEvent.change(totpInput, { target: { value: '123456' } });
    fireEvent.click(within(reauthDialog).getByRole('button', { name: 'Đăng nhập' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((screen.getByRole('switch', { name: 'Trò chuyện' }) as HTMLInputElement).checked).toBe(false);

    // Đăng xuất -> hỏi -> Bỏ thay đổi
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    expect(screen.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ thay đổi' }));
    await screen.findByRole('heading', { name: 'Đăng nhập quản trị' });
    expect(g.calls.some((c) => c.path === '/admin/v1/auth/logout')).toBe(true);
  });

  it('nút Menu trên màn hẹp mở và tự gấp lại khi chọn mục', async () => {
    setup();
    const toggle = await screen.findByRole('button', { name: 'Menu' });
    const drawer = document.getElementById('ops-rail-drawer')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(drawer.classList.contains('is-open')).toBe(false);

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(drawer.classList.contains('is-open')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Số liệu' }));
    await screen.findByRole('heading', { name: 'Số liệu vận hành', level: 2 });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(drawer.classList.contains('is-open')).toBe(false);
  });
});
