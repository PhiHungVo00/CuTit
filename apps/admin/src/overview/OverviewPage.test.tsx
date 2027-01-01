import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n.js';
import { OverviewPage } from './OverviewPage.js';
import { allowedWorkCards, badgeCounts, useWorkSummary } from './useWorkSummary.js';

function Harness({ client, roles, onNavigate }: {
  client: AdminClient;
  roles: Parameters<typeof useWorkSummary>[1];
  onNavigate: Parameters<typeof OverviewPage>[0]['onNavigate'];
}) {
  const summary = useWorkSummary(client, roles, true);
  return <OverviewPage summary={summary} onNavigate={onNavigate} />;
}

describe('OverviewPage & useWorkSummary', () => {
  it('hỗ trợ chỉ gọi API góp ý, không gọi API của vai trò khác', async () => {
    expect(allowedWorkCards(['support'])).toEqual(['feedback']);
    const client = {
      queue: vi.fn().mockResolvedValue({ items: [], nextCursor: null, pendingCount: 4 }),
      chatQueue: vi.fn(),
      contentItems: vi.fn(),
      contentAudioQueue: vi.fn(),
      contentReleasePreview: vi.fn(),
      contentJobs: vi.fn(),
      healthProbe: vi.fn(),
    } as unknown as AdminClient;
    const onNavigate = vi.fn();

    render(<I18nProvider initial="vi"><Harness client={client} roles={['support']} onNavigate={onNavigate} /></I18nProvider>);
    const card = await screen.findByRole('button', { name: 'Mở Góp ý đang mở' });
    expect(await within(card).findByText('4')).toBeTruthy();
    expect(client.queue).toHaveBeenCalledWith({ limit: 1 });
    expect(client.chatQueue).not.toHaveBeenCalled();
    expect(client.contentItems).not.toHaveBeenCalled();
    expect(client.contentAudioQueue).not.toHaveBeenCalled();
    expect(client.contentReleasePreview).not.toHaveBeenCalled();
    expect(client.contentJobs).not.toHaveBeenCalled();
    expect(client.healthProbe).not.toHaveBeenCalled();

    fireEvent.click(card);
    expect(onNavigate).toHaveBeenCalledWith({ section: 'can-xu-ly', tab: 'gop-y' });
  });

  it('lỗi một thẻ không làm hỏng các thẻ khác và thử lại được riêng thẻ lỗi', async () => {
    const client = {
      queue: vi.fn().mockResolvedValue({ items: [], nextCursor: null, pendingCount: 2 }),
      chatQueue: vi.fn()
        .mockRejectedValueOnce(new AdminRequestError('offline', 'network'))
        .mockResolvedValueOnce({ items: [], nextCursor: null, pendingCount: 5 }),
      contentItems: vi.fn().mockResolvedValue({ items: [], total: 3 }),
      contentAudioQueue: vi.fn().mockResolvedValue({ items: [{ id: '1' }], nextOffset: 20 }),
      contentReleasePreview: vi.fn().mockResolvedValue({ changedUnits: [{ id: 'u1', label: 'U1' }], added: [], deprecated: [], excluded: [], errors: [], sharedChanged: false }),
      contentJobs: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      healthProbe: vi.fn().mockResolvedValue({ gateway: 'healthy', database: 'healthy', timestamp: '2026-12-25T10:00:00.000Z' }),
    } as unknown as AdminClient;

    render(<I18nProvider initial="vi"><Harness client={client} roles={['owner']} onNavigate={vi.fn()} /></I18nProvider>);
    expect(await screen.findByText('Ổn định')).toBeTruthy();
    expect(within(screen.getByRole('button', { name: 'Mở Góp ý đang mở' })).getByText('2')).toBeTruthy();
    expect(within(screen.getByRole('button', { name: 'Mở Tiếng đọc chờ nghe' })).getByText('1+')).toBeTruthy();

    const failedCard = await screen.findByRole('group', { name: 'Báo cáo vi phạm đang mở' });
    expect(within(failedCard).getByText('Không tải được mục này.')).toBeTruthy();
    fireEvent.click(within(failedCard).getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => expect(within(screen.getByRole('button', { name: 'Mở Báo cáo vi phạm đang mở' })).getByText('5')).toBeTruthy());
  });

  it('tính số đếm đỏ trên menu từ dữ liệu đã tải', () => {
    const map = badgeCounts({
      feedback: { status: 'ok', count: 3 },
      reports: { status: 'ok', count: 1 },
      contentReview: { status: 'ok', count: 2 },
      audioReview: { status: 'ok', count: 4, plus: true },
      readyToRelease: { status: 'ok', count: 0 },
      failedJobs: { status: 'ok', count: 2 },
    });
    expect(map.sections['can-xu-ly']).toEqual({ count: 4, plus: false });
    expect(map.tabs['gop-y']).toEqual({ count: 3, plus: false });
    expect(map.tabs['bao-cao']).toEqual({ count: 1, plus: false });
    expect(map.sections['bai-hoc']).toEqual({ count: 6, plus: true });
    expect(map.tabs['duyet']).toEqual({ count: 6, plus: true });
    expect(map.tabs['phat-hanh']).toBeUndefined();
    expect(map.sections['he-thong']).toEqual({ count: 2, plus: false });
    expect(map.tabs['lich-su']).toEqual({ count: 2, plus: false });
  });
});
