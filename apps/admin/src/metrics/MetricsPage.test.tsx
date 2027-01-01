import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import { AdminFeatureKeySchema, type AdminMetrics } from '@vietlearning/contracts/api';
import { I18nProvider, useI18n } from '../i18n.js';
import { MetricsPage } from './MetricsPage.js';

afterEach(cleanup);

const sample = (over: Partial<AdminMetrics> = {}): AdminMetrics => ({
  generatedAt: '2026-12-25T10:00:00.000Z',
  users: { total: 42, guests: 10, new7d: 6, locked: 2, pendingDeletion: 1, activeToday: 18, active7d: 30 },
  ai: [
    { capability: 'llm', today: 120, last7d: 850, dailyLimit: 1000, todayPct: 12 },
    { capability: 'stt', today: 15, last7d: 90, dailyLimit: 18, todayPct: 83.3 },
    { capability: 'tts', today: 20, last7d: 110, dailyLimit: null, todayPct: null },
    { capability: 'vision', today: 3, last7d: 14, dailyLimit: 3, todayPct: 100 },
    { capability: 'live', today: 60, last7d: 300, dailyLimit: 600, todayPct: 10 },
    { capability: 'mail', today: 4, last7d: 19, dailyLimit: null, todayPct: null },
    { capability: 'custom_cap', today: 2, last7d: 7, dailyLimit: null, todayPct: null }
  ],
  social: { friendships: 25, activeChatGroups: 9, chatBlocks: 14, messages7d: 140, calls7d: 8, relaySeconds7d: 320, openChatReports: 3, activeRestrictions: 1 },
  openFeedback: 5,
  pushDevices: 21,
  storage: {
    feedbackFiles: 4,
    feedbackBytes: 2048,
    chatFiles: 7,
    chatBytes: 2 * 1024 * 1024,
    audioAssets: 12,
    pendingBlobDeletions: 1
  },
  content: {
    latestReleaseVersion: 5,
    entries: { draft: 3, in_review: 2, approved: 40, rejected: 1, superseded: 9, deprecated: 4 },
    audio: { draft: 0, in_review: 5, approved: 30, rejected: 2, superseded: 1, needsHuman: 3 },
    jobs: { queued: 1, running: 0, ready: 2, failed: 1, accepted: 6 }
  },
  features: [
    { key: 'chat', on: true },
    { key: 'liveCall', on: false },
    { key: 'privateEvents', on: true },
    { key: 'friendChallenges', on: false },
    { key: 'diligence', on: true }
  ],
  ...over
});

function Toggle() {
  const { toggle } = useI18n();
  return <button type="button" onClick={toggle}>đổi</button>;
}

const renderPage = (metrics: ReturnType<typeof vi.fn>) => {
  const client = { metrics } as unknown as AdminClient;
  render(
    <I18nProvider initial="vi">
      <Toggle />
      <MetricsPage client={client} />
    </I18nProvider>
  );
  return client;
};

describe('MetricsPage', () => {
  it.each(['db_unavailable', 'not_found', 'offline'] as const)('kiểm sức khỏe riêng khi API số liệu gặp lỗi, health: %s', async (mode) => {
    const client = {
      metrics: vi.fn().mockRejectedValue(new AdminRequestError('server', 'unavailable', 500)),
      healthProbe: mode === 'db_unavailable'
        ? vi.fn().mockResolvedValue({ gateway: 'healthy', database: 'db_unavailable', timestamp: sample().generatedAt })
        : mode === 'not_found'
          ? vi.fn().mockRejectedValue(new AdminRequestError('not-found', 'missing', 404))
          : vi.fn().mockRejectedValue(new AdminRequestError('offline', 'network'))
    } as unknown as AdminClient;
    render(<I18nProvider initial="vi"><MetricsPage client={client} /></I18nProvider>);
    const health = within(await screen.findByRole('region', { name: 'Sức khỏe dịch vụ' }));
    if (mode === 'db_unavailable') {
      expect(await health.findByText('Hoạt động')).toBeTruthy();
      expect(health.getByText('Cơ sở dữ liệu không phản hồi')).toBeTruthy();
    } else if (mode === 'not_found') {
      expect(await health.findAllByText('Máy chủ chưa hỗ trợ.')).toHaveLength(2);
    } else {
      expect(await health.findAllByText('Chưa đo được')).toHaveLength(2);
    }
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('bảng app đang dùng: tên app, phiên bản, số phiên; máy chủ cũ không gửi thì không hiện', async () => {
    const appClients30d = [
      { channel: 'apk', build: 1000078, sessions: 1200 },
      { channel: 'rn', build: 2000001, sessions: 3 },
      { channel: 'unknown', build: null, sessions: 9 }
    ] satisfies AdminMetrics['appClients30d'];
    renderPage(vi.fn().mockResolvedValue(sample({ appClients30d })));
    const box = within(await screen.findByRole('region', { name: 'Người học đang dùng app nào' }));
    const rows = box.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent));
    expect(rows[0]!.slice(1)).toEqual(['1.0.78', '1000078', '1.200']);
    expect(rows[1]).toEqual(['App React Native', '2.0.1', '2000001', '3']);
    expect(rows[2]).toEqual(['Chưa rõ', '—', '—', '9']);
    expect(box.getByText(/phiên có từ trước/)).toBeTruthy();
    cleanup();
    renderPage(vi.fn().mockResolvedValue(sample({ appClients30d: [] })));
    expect(await screen.findByText('Chưa có phiên nào trong 30 ngày qua.')).toBeTruthy();
    cleanup();
    renderPage(vi.fn().mockResolvedValue(sample()));
    await screen.findByRole('region', { name: 'Dung lượng lưu trữ' });
    expect(screen.queryByRole('region', { name: 'Người học đang dùng app nào' })).toBeNull();
  });

  it('mọi công tắc đều có tên đọc được, không lộ khóa kỹ thuật', async () => {
    renderPage(vi.fn().mockResolvedValue(sample({ features: AdminFeatureKeySchema.options.map((key) => ({ key, on: true })) })));
    await screen.findByText('Video trong cuộc gọi Cu Tít');
    expect(screen.getByText('Cho đăng ký tài khoản mật khẩu mới')).toBeTruthy();
    for (const key of AdminFeatureKeySchema.options) expect(screen.queryByText(key)).toBeNull();
  });

  it('hiện trạng thái đang tải rồi hiển thị đủ các nhóm số liệu và nhãn năng lực', async () => {
    let resolve!: (value: AdminMetrics) => void;
    const metrics = vi.fn(() => new Promise<AdminMetrics>((r) => (resolve = r)));
    renderPage(metrics);

    expect(screen.getByRole('status').textContent).toContain('Đang tải');
    resolve(sample());

    await screen.findByRole('heading', { name: 'Số liệu vận hành' });

    const users = within(screen.getByRole('region', { name: 'Người dùng' }));
    expect(users.getByText('42')).toBeTruthy();
    expect(users.getByText('10')).toBeTruthy();
    expect(users.getByText('6')).toBeTruthy();
    expect(users.getByText('18')).toBeTruthy();
    expect(users.getByText('30')).toBeTruthy();
    expect(users.getByText('2')).toBeTruthy();
    expect(users.getByText('1')).toBeTruthy();

    const ai = within(screen.getByRole('region', { name: 'Lượt AI theo năng lực' }));
    expect(ai.getByText('Hội thoại AI (token)')).toBeTruthy();
    expect(ai.getByText('Nhận diện giọng nói')).toBeTruthy();
    expect(ai.getByText('Đọc văn bản')).toBeTruthy();
    expect(ai.getByText('Nhận diện hình ảnh')).toBeTruthy();
    expect(ai.getByText('Cuộc gọi AI (giây)')).toBeTruthy();
    expect(ai.getByText('Email đã gửi')).toBeTruthy();
    expect(ai.getByText('custom_cap')).toBeTruthy();
    expect(ai.getByText('850')).toBeTruthy();
    expect(ai.getByText('83,3%')).toBeTruthy();
    expect(ai.getByText('100%')).toBeTruthy();

    const storage = within(screen.getByRole('region', { name: 'Dung lượng lưu trữ' }));
    expect(storage.getByText('4 tệp · 2 KB')).toBeTruthy();
    expect(storage.getByText('7 tệp · 2 MB')).toBeTruthy();
    expect(storage.getByText('12')).toBeTruthy();
    expect(storage.getByText('1')).toBeTruthy();

    const content = within(screen.getByRole('region', { name: 'Nội dung theo trạng thái' }));
    expect(content.getByText('Bản 5')).toBeTruthy();
    expect(content.getByText('40')).toBeTruthy();
    expect(content.getByText('30')).toBeTruthy();
    expect(content.getByText(/Đang chờ: 1/)).toBeTruthy();

    const social = within(screen.getByRole('region', { name: 'Bạn bè và chat' }));
    expect(social.getByText('Nhóm chat đang hoạt động').nextElementSibling?.textContent).toBe('9');
    expect(social.getByText('Lượt chặn hiện tại').nextElementSibling?.textContent).toBe('14');
    expect(social.getByText('25')).toBeTruthy();
    expect(social.getByText('140')).toBeTruthy();
    expect(social.getByText('3')).toBeTruthy();
    expect(social.getByText('1')).toBeTruthy();

    const calls = within(screen.getByRole('region', { name: 'Cuộc gọi (7 ngày)' }));
    expect(calls.getByText('8')).toBeTruthy();
    expect(calls.getByText('320 giây')).toBeTruthy();

    const ops = within(screen.getByRole('region', { name: 'Góp ý và thông báo' }));
    expect(ops.getByText('5')).toBeTruthy();
    expect(ops.getByText('21')).toBeTruthy();

    const features = within(screen.getByRole('region', { name: 'Tính năng' }));
    expect(features.getByText('Trò chuyện')).toBeTruthy();
    expect(features.getAllByText('Đang bật')).toHaveLength(3);
    expect(features.getAllByText('Đang tắt')).toHaveLength(2);
  });

  it('hiện trạng thái trống cho AI và tính năng khi danh sách rỗng', async () => {
    const metrics = vi.fn(async () => sample({ ai: [], features: [] }));
    renderPage(metrics);
    expect(await screen.findByText('Chưa có lượt dùng AI nào trong 7 ngày qua.')).toBeTruthy();
    expect(screen.getByText('Chưa có cấu hình tính năng nào.')).toBeTruthy();
  });

  it('hiện thông báo lỗi thân thiện kèm nút Thử lại và tải lại thành công', async () => {
    const metrics = vi.fn()
      .mockRejectedValueOnce(new AdminRequestError('offline', 'network'))
      .mockResolvedValueOnce(sample());
    renderPage(metrics);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Không kết nối được máy chủ');
    fireEvent.click(within(alert).getByRole('button', { name: 'Thử lại' }));

    await waitFor(() => expect(metrics).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('region', { name: 'Người dùng' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('nút Làm mới gọi lại API; đổi ngôn ngữ không gọi lại API', async () => {
    const metrics = vi.fn(async () => sample());
    renderPage(metrics);

    await screen.findByRole('region', { name: 'Người dùng' });
    expect(metrics).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'đổi' }));
    await screen.findByRole('region', { name: 'Users' });
    expect(screen.getByText('AI chat (tokens)')).toBeTruthy();
    expect(screen.getByText('custom_cap')).toBeTruthy();
    expect(metrics).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(metrics).toHaveBeenCalledTimes(2));
  });
});
