import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import type { AdminStats } from '@vietlearning/contracts/api/adminStats';
import { I18nProvider, useI18n } from '../i18n.js';
import { StatsSection } from './StatsSection.js';

const sample: AdminStats = {
  generatedAt: '2026-12-26T00:00:00Z',
  placement: { started: 42, completed: 12, levels: [1, 0, 0, 10, 0, 0], unknownLevel: 1 },
  diligence: { invited: 2, accepted: 3, completedRuns: 4 },
  challenges: { rounds: 8, completed: 4, expired: 3 },
  events: { registrations: 12, completed: 6, byState: { draft: 3, pending: 0, approved: 1, scheduled: 2, live: 4, finalized: 5, cancelled: 6 } },
  turn: { month: '2026-12', relaySeconds: 203, estimatedGb: 0.002, budgetGb: 8 },
  storage: {
    chat: { usedBytes: 1024 ** 2, limitBytes: 2 * 1024 ** 2 },
    feedback: { usedBytes: 0, limitBytes: 1024 ** 2 },
    content: { usedBytes: null, limitBytes: 1024 ** 2 }
  },
  sessions: { total: 5, unlinked: 2, password: 3, google: 1, email: 0 },
  challengePool: { releaseVersion: 3, eligibleWords: 12 },
  warnings: [{ metric: 'aiTurns', usedPct: 85, thresholdPct: 80 }]
};

function Toggle() {
  const { toggle } = useI18n();
  return <button type="button" onClick={toggle}>đổi</button>;
}

function view(stats: () => Promise<AdminStats>, refreshKey = 0) {
  const client = { stats } as AdminClient & { stats: typeof stats };
  return <I18nProvider initial="vi"><Toggle /><StatsSection client={client} refreshKey={refreshKey} /></I18nProvider>;
}

it('báo khi Gateway cũ trả 404', async () => {
  const stats = vi.fn().mockRejectedValue(new AdminRequestError('not-found', 'missing', 404));
  render(view(stats));
  expect((await screen.findByRole('alert')).textContent).toContain('Máy chủ chưa hỗ trợ.');
});

it('hiển thị nhóm số liệu, cảnh báo, số đo thiếu và đổi ngôn ngữ tại chỗ', async () => {
  const stats = vi.fn(async () => sample);
  const { rerender } = render(view(stats));
  const placement = await screen.findByRole('region', { name: 'Xếp lớp' });
  expect(within(placement).getByText('Dữ liệu còn lưu')).toBeTruthy();
  expect(within(placement).getByText('42')).toBeTruthy();
  expect(screen.getByText('Chưa đo được / 1 MiB')).toBeTruthy();
  expect(screen.getByText('85% đã dùng (mốc 80%)')).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Phiên đăng nhập còn hiệu lực' })).toBeTruthy();
  const events = within(screen.getByRole('region', { name: 'Sự kiện nhóm theo trạng thái' }));
  expect(events.getByText('Đang diễn ra').nextElementSibling?.textContent).toBe('4');
  expect(events.getByText('Chờ duyệt').nextElementSibling?.textContent).toBe('0');
  expect(within(screen.getByRole('region', { name: 'Nguồn từ thách đấu' })).getByText('12')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'đổi' }));
  expect(await screen.findByRole('heading', { name: 'Feature statistics' })).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Group events by status' })).toBeTruthy();
  expect(screen.getByText('Unavailable / 1 MiB')).toBeTruthy();
  expect(stats).toHaveBeenCalledOnce();
  rerender(view(stats, 1));
  await waitFor(() => expect(stats).toHaveBeenCalledTimes(2));
});

it('hiển thị lỗi mạng và tải lại được', async () => {
  const stats = vi.fn().mockRejectedValueOnce(new AdminRequestError('offline', 'network')).mockResolvedValueOnce(sample);
  render(view(stats));
  const alert = await screen.findByRole('alert');
  fireEvent.click(within(alert).getByRole('button', { name: 'Thử lại' }));
  expect(await screen.findByRole('region', { name: 'Xếp lớp' })).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});
