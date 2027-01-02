import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AdminClient } from '@vietlearning/api-client/admin';
import { ChatReportPage } from './ChatReportPage.js';
import { I18nProvider } from '../i18n.js';

const ID = '11111111-1111-4111-8111-111111111111';
const ATT = '22222222-2222-4222-8222-222222222222';
const NOW = '2026-12-02T01:00:00.000Z';

const detail = (over: Record<string, unknown> = {}) => ({
  id: ID, reason: 'harassment', note: null, status: 'reviewing', action: null, createdAt: NOW, resolvedAt: null,
  reporterIdShort: 'aaaaaaaa', reportedUserIdShort: 'bbbbbbbb', reportedRestricted: false, conversationKind: 'dm',
  snapshot: [
    { seq: 1, senderIdShort: 'aaaaaaaa', target: false, fromReported: false, kind: 'text', body: 'chào', createdAt: NOW, deleted: false, attachment: null },
    { seq: 2, senderIdShort: 'bbbbbbbb', target: true, fromReported: true, kind: 'text', body: '<b>xấu</b>', createdAt: NOW, deleted: false, attachment: null },
    { seq: 3, senderIdShort: 'bbbbbbbb', target: false, fromReported: true, kind: 'image', body: null, createdAt: NOW, deleted: false, attachment: { id: ATT, media: 'image', contentType: 'image/png', durationMs: null, purged: false } }
  ],
  ...over
});

function fakeClient() {
  const chatResolve = vi.fn(async (_id: string, body: { action: string }) => detail({ status: 'actioned', action: body.action, resolvedAt: NOW }));
  const chatFileUrl = vi.fn(async () => ({ url: 'http://localhost:4000/admin/v1/blob?k=x', expiresAt: NOW }));
  const client = {
    chatQueue: async () => ({ items: [{ type: 'chat_report', id: ID, reason: 'harassment', status: 'open', reportedUserIdShort: 'bbbbbbbb', messageCount: 3, fileCount: 1, createdAt: NOW }], nextCursor: null, pendingCount: 1 }),
    chatReport: async () => detail(),
    chatResolve,
    chatFileUrl
  } as unknown as AdminClient;
  return { client, chatResolve, chatFileUrl };
}

const open = async (client: AdminClient) => {
  render(<I18nProvider initial="vi"><ChatReportPage client={client} roles={['owner']} /></I18nProvider>);
  fireEvent.click(await screen.findByText('Quấy rối'));
  await screen.findByText('Chi tiết báo cáo');
};

describe('ChatReportPage', () => {
  it('chỉ xóa tin đích sau khi xác nhận và tiếp tục hiển thị bản chụp', async () => {
    const { client } = fakeClient();
    client.chatReport = async () => detail({ canDeleteMessage: true }) as Awaited<ReturnType<AdminClient['chatReport']>>;
    client.chatDeleteReportedMessage = vi.fn(async () => ({ deleted: true }));
    await open(client);
    fireEvent.click(screen.getByRole('button', { name: 'Xóa tin bị báo cáo' }));
    const confirmDialog = screen.getByRole('dialog', { name: 'Xóa tin nhắn bị báo cáo?' });
    expect(confirmDialog.textContent).toContain('Bản chụp trong báo cáo');
    expect(client.chatDeleteReportedMessage).not.toHaveBeenCalled();
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Hủy' }));
    expect(screen.queryByRole('dialog', { name: 'Xóa tin nhắn bị báo cáo?' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa tin bị báo cáo' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Xóa tin nhắn bị báo cáo?' })).getByRole('button', { name: 'Xóa tin bị báo cáo' }));
    await screen.findByText('Tin đã được xóa khỏi cuộc trò chuyện.');
    expect(client.chatDeleteReportedMessage).toHaveBeenCalledWith(ID);
    expect(screen.getByText('<b>xấu</b>')).toBeTruthy();
  });

  it('hiện snapshot dạng văn bản thuần (không dựng HTML), tệp chỉ xin URL khi bấm Xem', async () => {
    const { client, chatFileUrl } = fakeClient();
    await open(client);
    expect(screen.getByText('<b>xấu</b>')).toBeTruthy();
    expect(document.querySelector('b')).toBeNull();
    expect(chatFileUrl).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(/^Xem /));
    await waitFor(() => expect(chatFileUrl).toHaveBeenCalledWith(ID, ATT));
    expect(await screen.findByRole('img')).toBeTruthy();
  });

  it('Khóa chat phải qua bước xác nhận nêu rõ thời hạn rồi mới gửi', async () => {
    const { client, chatResolve } = fakeClient();
    await open(client);
    fireEvent.click(screen.getByText('Khóa chat…'));
    expect(screen.getByRole('alertdialog').textContent).toContain('7 ngày');
    expect(chatResolve).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Xác nhận khóa'));
    await waitFor(() => expect(chatResolve).toHaveBeenCalledTimes(1));
    const [, body] = chatResolve.mock.calls[0] as unknown as [string, { action: string; until?: string }];
    expect(body.action).toBe('restrict');
    expect(typeof body.until).toBe('string');
    expect(await screen.findByText(/Báo cáo đã đóng/)).toBeTruthy();
  });

  it('Bỏ qua gửi dismiss không có thời hạn', async () => {
    const { client, chatResolve } = fakeClient();
    await open(client);
    fireEvent.click(screen.getByText('Bỏ qua', { selector: 'button' }));
    await waitFor(() => expect(chatResolve).toHaveBeenCalledWith(ID, { action: 'dismiss' }));
  });

  it('hiện thông tin đối tượng cho báo cáo hồ sơ/nhóm và khóa cảnh báo/khóa chat khi không có tài khoản cụ thể', async () => {
    const chatQueue = vi.fn(async () => ({
      items: [{
        type: 'chat_report' as const,
        id: ID,
        targetType: 'group' as const,
        targetField: null,
        reason: 'harassment' as const,
        status: 'open' as const,
        reportedUserIdShort: null,
        messageCount: 0,
        fileCount: 0,
        createdAt: NOW
      }],
      nextCursor: null,
      pendingCount: 1
    }));
    const chatReport = vi.fn(async () => detail({
      targetType: 'group',
      reportedUserIdShort: null,
      conversationKind: 'group',
      snapshot: [],
      targetInfo: { kind: 'group', title: '<script>x</script>', memberCount: 5 }
    }));
    const client = { chatQueue, chatReport, chatResolve: vi.fn(), chatFileUrl: vi.fn() } as unknown as AdminClient;
    render(<I18nProvider initial="vi"><ChatReportPage client={client} roles={['owner']} /></I18nProvider>);
    fireEvent.change(screen.getByLabelText('Loại đối tượng'), { target: { value: 'group' } });
    await waitFor(() => expect(chatQueue).toHaveBeenCalledWith({ status: undefined, targetType: 'group', cursor: undefined }));
    fireEvent.click(await screen.findByText('Quấy rối'));
    expect(await screen.findByText('<script>x</script>')).toBeTruthy();
    expect(document.querySelector('script')).toBeNull();
    expect((screen.getByRole('button', { name: 'Cảnh báo' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Khóa chat…' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Bỏ qua' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
