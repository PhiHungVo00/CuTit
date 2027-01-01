import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createAdminClient } from '@vietlearning/api-client/admin';
import { App } from './App.js';
import { I18nProvider } from './i18n.js';
import type { SessionHandle } from './session.js';
// Nạp trước mô-đun để thời gian biên dịch của Vite không nằm trong lúc chờ kiểm tra giao diện.
import './content/ContentListPage.js';
import './content/audio/AudioPage.js';
import './content/import/ImportPage.js';
import './content/UnitLessonPage.js';
import './content/PublishPage.js';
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
  failProtected: number;
  queue: (query: URLSearchParams) => unknown;
  fileCount: number;
  down?: boolean;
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
    if (p === '/admin/v1/content/items') return json(200, { items: [], total: u.searchParams.get('status') === 'in_review' ? 2 : 0 });
    if (p === '/admin/v1/content/audio-review') return json(200, { items: [], nextOffset: null });
    if (p === '/admin/v1/content/audio-coverage') return json(200, { units: [] });
    if (p === '/admin/v1/content/release/preview') return json(200, { changedUnits: [], added: [], deprecated: [], excluded: [], errors: [], sharedChanged: false });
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
    if (p === '/admin/v1/queue') {
      if (u.searchParams.get('type') === 'chat_report') return json(200, { items: [], nextCursor: null, pendingCount: 0 });
      return json(200, g.queue(u.searchParams));
    }
    if (p === `/admin/v1/feedback/${ID}`) return json(200, cur);
    if (p === `/admin/v1/feedback/${ID}/status`) {
      cur = detail({ status: body.status, events: [{ at: '2026-11-26T02:00:00.000Z', status: body.status, message: body.message ?? null }] });
      return json(200, cur);
    }
    if (p.endsWith('/url')) return json(200, { url: `http://gw.test/admin/v1/blob?k=${p.includes(FILE_IMG) ? 'img' : 'vid'}&n=${++g.fileCount}`, expiresAt: '2026-11-26T03:00:00.000Z' });
    if (p === '/admin/v1/metrics/health') return json(200, { gateway: 'healthy', database: 'healthy', timestamp: '2026-12-25T10:00:00.000Z' });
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

function setup(over: Partial<Gw> = {}, initialHash = '') {
  window.history.replaceState(null, '', initialHash ? `/${initialHash}` : '/');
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

const nav = () => within(document.getElementById('ops-nav')!);
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});

async function openFeedback() {
  fireEvent.click(await screen.findByRole('button', { name: /Cần xử lý/ }));
  await screen.findByRole('heading', { name: 'Góp ý chờ xử lý' });
}

it('chỉ chủ app thấy mục Hệ thống › Nhân viên và tải danh sách khi mở', async () => {
  const owner = setup();
  fireEvent.click(await screen.findByRole('button', { name: /Hệ thống/ }));
  fireEvent.click(await nav().findByRole('button', { name: 'Nhân viên' }));
  expect(await screen.findByRole('button', { name: 'Thêm nhân viên' })).toBeTruthy();
  await waitFor(() => expect(owner.calls).toContainEqual(expect.objectContaining({
    method: 'GET', path: '/admin/v1/staff', auth: 'Bearer acc'
  })));
});

it('nhân viên hỗ trợ không thấy mục Hệ thống hay Nhân viên', async () => {
  const support = setup({ roles: ['support'] });
  await screen.findByRole('heading', { name: 'Việc cần làm', level: 1 });
  expect(screen.queryByRole('button', { name: /Hệ thống/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Nhân viên' })).toBeNull();
  expect(support.calls.some(({ path }) => path === '/admin/v1/staff')).toBe(false);
});

it('mở điều khiển sự kiện bên cạnh lịch và cập nhật lịch sau khi sửa bản nháp', async () => {
  const g = setup({ manageEvents: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Người học' }));
  const entry = nav().queryByRole('button', { name: 'Sự kiện nhóm' });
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
  it('mật khẩu → mã 6 số → Tổng quan (có thẻ số và số đếm đỏ trên menu); không ghi gì vào localStorage', async () => {
    const g = setup({ refreshOk: false });
    await signIn();
    await screen.findByRole('heading', { name: 'Nhập mã 6 số' });
    type('Mã 6 số', '123456');
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    await screen.findByRole('heading', { name: 'Việc cần làm', level: 1 });
    expect(await within(screen.getByRole('button', { name: 'Mở Góp ý đang mở' })).findByText('3')).toBeTruthy();
    expect(await within(screen.getByRole('button', { name: /Cần xử lý/ })).findByText('3')).toBeTruthy();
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
    expect(screen.queryByRole('heading', { name: 'Việc cần làm', level: 1 })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tôi đã lưu' }));
    await screen.findByRole('heading', { name: 'Việc cần làm', level: 1 });
  });

  it('tải lại trang: khôi phục phiên bằng cookie, giữ đúng hash #can-xu-ly/gop-y', async () => {
    const g = setup({}, '#can-xu-ly/gop-y');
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
    await openFeedback();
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
    expect(screen.getByText(/Nội dung <img src=x onerror=alert\(1\)> thử/)).toBeTruthy();
    expect(document.querySelectorAll('img[src="x"]').length).toBe(0);
    expect(document.querySelector('iframe, object, embed')).toBeNull();
  });

  it('URL ký hết hạn / ảnh lỗi: hiện nút "Tải lại tệp" và xin URL mới', async () => {
    const g = setup();
    await openFeedback();
    fireEvent.click(await screen.findByRole('button', { name: /App bị đứng/ }));
    const img = await screen.findByRole('img', { name: 'Ảnh đính kèm 1' });
    fireEvent.error(img);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Tải lại tệp' }))[0]!);
    await waitFor(() => expect(g.calls.filter((c) => c.path.includes(`/files/${FILE_IMG}/url`)).length).toBe(2));
    expect(await screen.findByRole('img', { name: 'Ảnh đính kèm 1' })).toBeTruthy();
  });

  it('đổi ngôn ngữ KHÔNG tải lại hàng chờ/chi tiết và không xin lại URL tệp (mỗi lần xin ghi nhật ký)', async () => {
    const g = setup();
    await openFeedback();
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
    await openFeedback();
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
    await openFeedback();
    fireEvent.click(await screen.findByRole('button', { name: /App bị đứng/ }));
    const ta = (await screen.findByLabelText(/Lời nhắn cho người gửi/)) as HTMLTextAreaElement;
    expect(ta.maxLength).toBe(1000);
  });

  it.each([
    { roles: ['editor'], release: false },
    { roles: ['reviewer'], release: true },
  ])('cây menu đúng quyền cho $roles, không gọi hàng chờ góp ý/báo cáo của chủ app', async ({ roles, release }) => {
    const g = setup({ roles });
    await screen.findByRole('heading', { level: 1, name: 'Việc cần làm' });
    await waitFor(() => expect(g.calls.some((c) => c.path.startsWith('/admin/v1/content/items'))).toBe(true));
    expect(g.calls.some((c) => c.path.startsWith('/admin/v1/queue'))).toBe(false);
    expect(g.calls.some((c) => c.path.startsWith('/admin/v1/metrics'))).toBe(false);
    expect(g.calls.some((c) => c.path.startsWith('/admin/v1/jobs'))).toBe(false);

    expect(nav().queryByRole('button', { name: /Cần xử lý|Hệ thống/ })).toBeNull();
    fireEvent.click(nav().getByRole('button', { name: /Bài học/ }));
    expect(nav().queryAllByRole('button', { name: 'Phát hành' })).toHaveLength(release ? 1 : 0);
    expect(nav().queryAllByRole('button', { name: /Soạn/ })).toHaveLength(1);
    expect(nav().queryAllByRole('button', { name: /Duyệt/ })).toHaveLength(1);
  });

  it('chỉ có quyền hỗ trợ: mục 1 thẻ không hiện hàng thẻ, hash cấm tự về Việc cần làm, không gọi API cấm', async () => {
    const g = setup({ roles: ['support'] }, '#he-thong/nhan-vien');
    await screen.findByRole('heading', { level: 1, name: 'Việc cần làm' });
    expect(window.location.hash).toBe('#tong-quan/viec-can-lam');
    expect(await within(screen.getByRole('button', { name: 'Mở Góp ý đang mở' })).findByText('3')).toBeTruthy();
    expect(g.calls.some((c) => c.path.includes('chat_report') || c.path.startsWith('/admin/v1/audit') || c.path.startsWith('/admin/v1/content') || c.path.startsWith('/admin/v1/metrics'))).toBe(false);

    expect(nav().getAllByRole('button').map((b) => b.querySelector('.ops-nav-text')?.textContent?.trim())).toEqual([
      'Tổng quan', 'Cần xử lý', 'Người học',
    ]);
    expect(screen.queryByRole('navigation', { name: 'Các thẻ trong mục' })).toBeNull();

    fireEvent.click(nav().getByRole('button', { name: /Cần xử lý/ }));
    await screen.findByRole('heading', { level: 1, name: 'Góp ý' });
    expect(screen.queryByRole('navigation', { name: 'Các thẻ trong mục' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /App bị đứng/ }));
    await screen.findByRole('img', { name: 'Ảnh đính kèm 1' });
    expect(screen.queryByText(/chỉ được xem/i)).toBeNull();
    expect(screen.getByRole('button', { name: 'Lưu và gửi' })).toBeTruthy();
  });

  it('support kiêm editor thấy đúng Tổng quan, Bài học, Cần xử lý, Người học và mở được Kho học liệu', async () => {
    const g = setup({ roles: ['support', 'editor'] });
    await screen.findByRole('heading', { level: 1, name: 'Việc cần làm' });
    expect(nav().queryByRole('button', { name: /Hệ thống/ })).toBeNull();
    fireEvent.click(nav().getByRole('button', { name: /Cần xử lý/ }));
    await screen.findByRole('heading', { level: 1, name: 'Góp ý' });
    expect(nav().queryByRole('button', { name: /Báo cáo vi phạm/ })).toBeNull();

    fireEvent.click(nav().getByRole('button', { name: /Bài học/ }));
    expect(nav().queryByRole('button', { name: 'Phát hành' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Kho học liệu' }));
    expect(window.location.hash).toBe('#bai-hoc/soan/kho-hoc-lieu');
    await waitFor(() => expect(g.calls.some((c) => c.path.startsWith('/admin/v1/content/items'))).toBe(true));
  });

  it('không có vai trò nào: nêu lý do, đổi ngôn ngữ và đăng xuất, không tải dữ liệu', async () => {
    const { g, fn } = gateway({ roles: [] });
    const listeners = new Set<() => void>();
    const rawClient = createAdminClient('http://gw.test', { fetch: fn as unknown as typeof fetch, onSessionExpired: () => listeners.forEach((f) => f()) });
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
    expect(document.getElementById('ops-nav')).toBeNull();
    expect(g.calls.map((c) => c.path)).toEqual(['/admin/v1/auth/refresh', '/admin/v1/session']);
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByText(/does not have access to any sections/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tiếng Việt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    await screen.findByRole('heading', { name: 'Đăng nhập quản trị' });
  });

  it('chủ app kiêm vai trò khác vẫn mở được Cần xử lý › Báo cáo vi phạm', async () => {
    setup({ roles: ['support', 'owner'] });
    fireEvent.click(await screen.findByRole('button', { name: /Cần xử lý/ }));
    expect(nav().getByRole('button', { name: 'Báo cáo vi phạm' })).toBeTruthy();
    expect(await screen.findByText('3 chưa xong')).toBeTruthy();
  });

  it('menu chính có đúng 5 mục với biểu tượng riêng và giữ đúng cấu trúc Bài học › Soạn / Duyệt', async () => {
    setup();
    await screen.findByRole('heading', { level: 1, name: 'Việc cần làm' });
    const sectionButtons = nav().getAllByRole('button').filter((b) => b.classList.contains('ops-nav-sec-btn'));
    expect(sectionButtons.map((b) => b.querySelector('.ops-nav-text')?.textContent?.trim())).toEqual([
      'Tổng quan', 'Bài học', 'Cần xử lý', 'Người học', 'Hệ thống',
    ]);
    const shapes = sectionButtons.map((button) => button.querySelector('svg')?.innerHTML);
    expect(new Set(shapes).size).toBe(5);

    fireEvent.click(nav().getByRole('button', { name: /Bài học/ }));
    const subNav = within(screen.getByRole('navigation', { name: 'Chế độ xem trong trang' }));
    expect(subNav.getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
      'Lộ trình', 'Kho học liệu', 'Tiếng còn thiếu', 'Nhập & xuất',
    ]);
    fireEvent.click(nav().getByRole('button', { name: /Duyệt/ }));
    expect(window.location.hash).toBe('#bai-hoc/duyet/noi-dung');
    expect(within(screen.getByRole('navigation', { name: 'Chế độ xem trong trang' })).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
      'Nội dung', 'Tiếng đọc chờ nghe',
    ]);
    await waitFor(() => expect((screen.getByRole('combobox', { name: 'Trạng thái' }) as HTMLSelectElement).value).toBe('in_review'));
  });

  it('owner mở được Số liệu, Tính năng & giới hạn, Bảo trì & cập nhật, Nhật ký và Việc nền', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Việc cần làm', level: 1 });
    fireEvent.click(nav().getByRole('button', { name: 'Số liệu' }));
    await screen.findByRole('heading', { name: 'Số liệu vận hành', level: 2 });
    expect(await screen.findByText('Hội thoại AI (token)')).toBeTruthy();

    fireEvent.click(nav().getByRole('button', { name: /Hệ thống/ }));
    await screen.findByRole('heading', { name: 'Tính năng & giới hạn', level: 2 });
    expect(await screen.findByRole('tab', { name: 'AI' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Bạn bè & chat' }));
    expect(await screen.findByRole('switch', { name: 'Trò chuyện' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Dịch vụ đã cấu hình' })).toBeNull();

    fireEvent.click(nav().getByRole('button', { name: 'Bảo trì & cập nhật' }));
    await screen.findByRole('heading', { name: 'Bảo trì & cập nhật', level: 2 });
    expect(await screen.findByRole('region', { name: 'Dịch vụ đã cấu hình' })).toBeTruthy();

    fireEvent.click(nav().getByRole('button', { name: /Lịch sử/ }));
    await screen.findByRole('heading', { name: 'Nhật ký quản trị', level: 2 });
    expect(await screen.findByText('Phiên đăng nhập mới', { selector: 'h3' })).toBeTruthy();

    fireEvent.click(within(screen.getByRole('navigation', { name: 'Chế độ xem trong trang' })).getByRole('button', { name: 'Việc nền' }));
    await screen.findByRole('heading', { name: 'Danh sách việc nền', level: 2 });
    expect(await screen.findByText('invalid_csv')).toBeTruthy();
  });

  it('server trả dữ liệu sai schema ở Góp ý: không hiển thị, báo lỗi', async () => {
    setup({ queue: () => ({ items: 'hỏng' }) }, '#can-xu-ly/gop-y');
    expect((await screen.findByRole('alert')).textContent).toMatch(/không đúng dạng/);
  });
});

describe('hết hạn phiên', () => {
  it('401 hai lần liên tiếp giữa chừng → về màn đăng nhập kèm thông báo', async () => {
    const g = setup({}, '#can-xu-ly/gop-y');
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
    await screen.findByRole('heading', { name: 'Việc cần làm', level: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    await screen.findByRole('heading', { name: 'Đăng nhập quản trị' });
    expect(g.calls.some((c) => c.path === '/admin/v1/auth/logout')).toBe(true);
  });

  it('còn thay đổi chưa lưu ở SettingsPage: hỏi khi chuyển menu, đổi hash và đăng xuất; giữ chữ khi hết hạn phiên', async () => {
    const g = setup({}, '#he-thong/tinh-nang');
    fireEvent.click(await screen.findByRole('tab', { name: 'Bạn bè & chat' }));
    const chatSwitch = (await screen.findByRole('switch', { name: 'Trò chuyện' })) as HTMLInputElement;
    fireEvent.click(chatSwitch);
    expect(chatSwitch.checked).toBe(false);

    // Chuyển menu -> hỏi -> Ở lại
    fireEvent.click(nav().getByRole('button', { name: 'Bảo trì & cập nhật' }));
    expect(screen.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ở lại' }));
    expect(screen.getByRole('heading', { name: 'Tính năng & giới hạn', level: 2 })).toBeTruthy();
    expect(chatSwitch.checked).toBe(false);

    // Tự sửa hash / bấm Back -> hỏi -> Ở lại (URL quay lại trang đang sửa)
    act(() => {
      window.history.replaceState(null, '', '#tong-quan/viec-can-lam');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeTruthy();
    expect(window.location.hash).toBe('#he-thong/tinh-nang');
    fireEvent.click(screen.getByRole('button', { name: 'Ở lại' }));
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

    fireEvent.click(nav().getByRole('button', { name: 'Số liệu' }));
    await screen.findByRole('heading', { name: 'Số liệu vận hành', level: 2 });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(drawer.classList.contains('is-open')).toBe(false);
  });
});
