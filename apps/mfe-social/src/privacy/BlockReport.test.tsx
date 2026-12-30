import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SocialClient } from '../client/types';
import { ReportForm } from './BlockReport';

afterEach(cleanup);

function makeClient(report = vi.fn(async () => ({ id: '00000000-0000-4000-8000-000000000001' }))) {
  return { rest: { report } } as unknown as SocialClient;
}

describe('ReportForm', () => {
  it('gửi báo cáo hồ sơ với lựa chọn ảnh/tên/handle', async () => {
    const report = vi.fn(async () => ({ id: '00000000-0000-4000-8000-000000000001' }));
    render(
      <ReportForm
        client={makeClient(report)}
        target={{ type: 'profile', reportedUserId: '11111111-1111-4111-8111-111111111111', name: 'Bình' }}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByLabelText('Tên bạn bè'));
    fireEvent.click(screen.getByLabelText('Quấy rối, xúc phạm'));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo cáo' }));
    await waitFor(() =>
      expect(report).toHaveBeenCalledWith({
        targetType: 'profile',
        reportedUserId: '11111111-1111-4111-8111-111111111111',
        targetField: 'handle',
        reason: 'harassment'
      })
    );
    expect(await screen.findByText(/Cảm ơn bạn/)).toBeTruthy();
  });

  it('báo lỗi nhẹ khi Gateway cũ trả 404 hoặc 400 cho loại báo cáo mới', async () => {
    const report = vi.fn(async () => {
      throw Object.assign(new Error('not found'), { status: 404 });
    });
    render(
      <ReportForm
        client={makeClient(report)}
        target={{ type: 'call', callId: '22222222-2222-4222-8222-222222222222', name: 'Cuộc gọi' }}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByLabelText('Làm phiền, quảng cáo'));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo cáo' }));
    expect(await screen.findByText(/Máy chủ chưa hỗ trợ loại báo cáo này/)).toBeTruthy();
  });

  it('gửi báo cáo nhóm chat', async () => {
    const report = vi.fn(async () => ({ id: '00000000-0000-4000-8000-000000000001' }));
    render(
      <ReportForm
        client={makeClient(report)}
        target={{ type: 'group', conversationId: '33333333-3333-4333-8333-333333333333', name: 'Nhóm A' }}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByLabelText('Lừa đảo'));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo cáo' }));
    await waitFor(() =>
      expect(report).toHaveBeenCalledWith({
        targetType: 'group',
        conversationId: '33333333-3333-4333-8333-333333333333',
        reason: 'scam'
      })
    );
  });
});
