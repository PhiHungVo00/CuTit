import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import type { AdminMetrics } from '@vietlearning/contracts/api';
import { I18nProvider, useI18n } from '../i18n.js';
import { MetricsPage } from './MetricsPage.js';

afterEach(cleanup);

const sample = (over: Partial<AdminMetrics> = {}): AdminMetrics => ({
  generatedAt: '2026-12-25T10:00:00.000Z',
  users: { total: 42, guests: 10, new7d: 6, locked: 2, pendingDeletion: 1, activeToday: 18, active7d: 30 },
  ai: [
    { capability: 'llm', today: 120, last7d: 850 },
    { capability: 'stt', today: 15, last7d: 90 },
    { capability: 'tts', today: 20, last7d: 110 },
    { capability: 'vision', today: 3, last7d: 14 },
    { capability: 'live', today: 60, last7d: 300 },
    { capability: 'mail', today: 4, last7d: 19 },
    { capability: 'custom_cap', today: 2, last7d: 7 }
  ],
  social: { friendships: 25, messages7d: 140, calls7d: 8, relaySeconds7d: 320, openChatReports: 3, activeRestrictions: 1 },
  openFeedback: 5,
  pushDevices: 21,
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
    expect(ai.getByText('Nhận diện giọng nói (STT)')).toBeTruthy();
    expect(ai.getByText('Đọc văn bản (TTS)')).toBeTruthy();
    expect(ai.getByText('Nhận diện hình ảnh')).toBeTruthy();
    expect(ai.getByText('Cuộc gọi AI (giây)')).toBeTruthy();
    expect(ai.getByText('Email đã gửi')).toBeTruthy();
    expect(ai.getByText('custom_cap')).toBeTruthy();
    expect(ai.getByText('850')).toBeTruthy();

    const social = within(screen.getByRole('region', { name: 'Bạn bè và chat' }));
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
