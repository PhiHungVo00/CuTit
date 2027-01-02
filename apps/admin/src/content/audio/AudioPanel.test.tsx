import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ContentAudioEntry } from '@vietlearning/contracts/api';
import { AudioPanel } from './AudioPanel';

vi.mock('./encodeWav', () => ({ decodeWav: vi.fn(async () => new Blob(['wav'], { type: 'audio/wav' })) }));

const entry = (over: Partial<ContentAudioEntry> = {}): ContentAudioEntry => ({
  id: '11111111-1111-4111-8111-111111111111', text: 'cá', dialect: 'north',
  key: 'a'.repeat(64), status: 'in_review', origin: 'upload',
  createdAt: '2026-12-12T00:00:00.000Z', needsHuman: false, canReview: true, rejectReason: null, ...over,
});

function setup(items: ContentAudioEntry[], roles: Array<'editor' | 'reviewer' | 'support'> = ['reviewer']) {
  const api = {
    list: vi.fn(async () => ({ items })),
    upload: vi.fn(async (_input: { text: string; dialect: 'north' | 'central' | 'south'; origin: 'upload' | 'record' }, _wav: Blob) => entry({ id: '22222222-2222-4222-8222-222222222222' })),
    review: vi.fn(async (id: string, decision: 'approve' | 'reject') =>
      entry({ id, status: decision === 'approve' ? 'approved' : 'rejected', canReview: false })),
    delete: vi.fn(async () => ({ removed: true as const })),
    synthesize: vi.fn(async (input: { text: string; dialect: 'north' | 'central' | 'south' }) => entry({ id: '33333333-3333-4333-8333-333333333333', ...input, origin: 'worker', canReview: false })),
    preview: vi.fn(async () => new Blob(['wav'], { type: 'audio/wav' })),
  };
  render(<AudioPanel api={api} roles={roles} text="cá" />);
  return api;
}

it('liệt kê bản ghi theo miền, nghe được qua đường xem trước quản trị và duyệt/trả về bản chờ', async () => {
  const createObjectURL = vi.fn(() => 'blob:audio-preview');
  const revokeObjectURL = vi.fn();
  const prevCreate = URL.createObjectURL;
  const prevRevoke = URL.revokeObjectURL;
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
  try {
    const pending = entry();
    const approved = entry({ id: '44444444-4444-4444-8444-444444444444', status: 'approved', canReview: false });
    const api = setup([pending, approved]);
    expect(await screen.findByText('Chờ duyệt')).toBeTruthy();
    expect(api.list).toHaveBeenCalledWith({ text: 'cá', dialect: 'north' });
    const players = screen.getAllByLabelText('Nghe bản ghi');
    expect(players).toHaveLength(2);
    await waitFor(() => expect(api.preview).toHaveBeenCalledWith('a'.repeat(64)));
    await waitFor(() => expect(players[0]).toHaveProperty('src', 'blob:audio-preview'));

    fireEvent.change(screen.getByLabelText('Miền'), { target: { value: 'south' } });
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith({ text: 'cá', dialect: 'south' }));

    const approveButtons = await screen.findAllByRole('button', { name: 'Duyệt' });
    fireEvent.click(approveButtons[0]!);
    await waitFor(() => expect(api.review).toHaveBeenCalledWith(pending.id, 'approve', undefined));

    fireEvent.click(await screen.findByRole('button', { name: 'Trả về' }));
    const reason = await screen.findByLabelText('Lý do trả về');
    fireEvent.change(reason, { target: { value: 'Đọc lại cho rõ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận trả về' }));
    await waitFor(() => expect(api.review).toHaveBeenCalledWith(pending.id, 'reject', { reason: 'Đọc lại cho rõ' }));
  } finally {
    URL.createObjectURL = prevCreate;
    URL.revokeObjectURL = prevRevoke;
  }
});

it('rỗng thì hiện lời mời thu/tải, editor không thấy nút duyệt', async () => {
  const api = setup([], ['editor']);
  expect(await screen.findByText('Chưa có bản ghi cho chữ này.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Duyệt' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Tạo âm thanh' }));
  await waitFor(() => expect(api.synthesize).toHaveBeenCalledWith({ text: 'cá', dialect: 'north' }));
  expect(await screen.findByText('Đã tạo âm thanh. Hãy nghe thử; bản này cần người khác duyệt trước khi phát hành.')).toBeTruthy();
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  expect(screen.getByLabelText('Tải tệp âm thanh lên')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Thu âm' })).toBeTruthy();
});

it('tải tệp lên: giải mã ở trình duyệt rồi gửi WAV kèm văn bản và miền', async () => {
  const api = setup([]);
  await screen.findByText('Chưa có bản ghi cho chữ này.');
  const input = screen.getByLabelText('Tải tệp âm thanh lên');
  fireEvent.change(input, { target: { files: [new File(['mp3'], 'ca.mp3', { type: 'audio/mpeg' })] } });
  await waitFor(() => expect(api.upload).toHaveBeenCalledTimes(1));
  const [payload, wav] = api.upload.mock.calls[0]!;
  expect(payload).toEqual({ text: 'cá', dialect: 'north', origin: 'upload' });
  expect(wav).toBeInstanceOf(Blob);
});

it('lỗi dịch vụ đọc không trả lời: báo rõ cách bật VieNeu trên máy hoặc thu âm/tải tệp, vẫn còn nút tải tệp', async () => {
  const api = setup([], ['editor']);
  await screen.findByText('Chưa có bản ghi cho chữ này.');
  const { AdminRequestError } = await import('@vietlearning/api-client/admin');
  api.synthesize.mockRejectedValueOnce(new AdminRequestError('server', 'tts_unavailable', 502, 'tts_unavailable'));
  fireEvent.click(screen.getByRole('button', { name: 'Tạo âm thanh' }));
  expect(await screen.findByText(/VieNeu/)).toBeTruthy();
  expect(screen.getByLabelText('Tải tệp âm thanh lên')).toBeTruthy();
});

it('máy chủ chưa bật tạo âm thanh thì báo rõ, vẫn còn đường tải tệp', async () => {
  const api = setup([], ['editor']);
  await screen.findByText('Chưa có bản ghi cho chữ này.');
  const { AdminRequestError } = await import('@vietlearning/api-client/admin');
  api.synthesize.mockRejectedValueOnce(new AdminRequestError('disabled', 'tts_disabled', 503, 'tts_disabled'));
  fireEvent.click(screen.getByRole('button', { name: 'Tạo âm thanh' }));
  expect(await screen.findByText('Máy chủ chưa bật tính năng tạo âm thanh. Bạn vẫn có thể thu âm hoặc tải tệp lên.')).toBeTruthy();
  expect(screen.getByLabelText('Tải tệp âm thanh lên')).toBeTruthy();
});

it('reviewer xóa bản tiếng chưa duyệt ngoài audio_map qua hộp xác nhận; xử lý lỗi in_use', async () => {
  const deletable = entry({ id: '55555555-5555-4555-8555-555555555555', status: 'rejected', canReview: false, canDelete: true });
  const inMap = entry({ id: '66666666-6666-4666-8666-666666666666', status: 'in_review', canReview: false, canDelete: false });
  const api = setup([deletable, inMap], ['reviewer']);
  await screen.findByText('Đã trả về');
  const buttons = screen.getAllByRole('button', { name: 'Xóa' });
  expect(buttons).toHaveLength(1);
  fireEvent.click(buttons[0]);
  const dialog = screen.getByRole('dialog', { name: 'Xóa bản ghi âm thanh này?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
  expect(api.delete).not.toHaveBeenCalled();

  fireEvent.click(buttons[0]);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xóa bản ghi âm thanh' }));
  await waitFor(() => expect(api.delete).toHaveBeenCalledWith(deletable.id));
  expect(await screen.findByText('Đã xóa bản ghi âm thanh.')).toBeTruthy();
});
