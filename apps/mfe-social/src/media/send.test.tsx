import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { ChatScreen } from '../chat/ConversationScreen';
import { conv, eligibleMe, fakeClient, ids, msg } from '../test/fakeClient';
import type { SocialRest } from '../client/types';

const photo = new Blob(['webp'], { type: 'image/webp' });
vi.mock('./prepareImage', () => ({
  prepareImageDetailed: async () => ({ blob: photo, width: 1280, height: 960 }),
  ImageError: class extends Error {}
}));
const voiceBlob = new Blob(['opus'], { type: 'audio/webm' });
vi.mock('./HoldToTalk', () => ({
  HoldToTalk: ({ onSend }: { onSend: (b: Blob, ms: number, w: number[]) => void }) => (
    <button type="button" onClick={() => onSend(voiceBlob, 3000, [5, 50])}>
      MIC
    </button>
  )
}));

const ATT = '99999999-9999-4999-8999-999999999999';
const ok = (over: Partial<SocialRest> = {}) =>
  fakeClient({
    me: async () => eligibleMe as never,
    listConversations: async () => ({ conversations: [conv({ id: ids.c1 })], nextCursor: null }),
    listMessages: async () => ({ messages: [], hasMore: false }),
    getAttachmentUrl: async () => ({ url: 'https://gw/b', expiresAt: new Date(Date.now() + 300000).toISOString() }),
    ...over
  });
const show = (f: ReturnType<typeof fakeClient>) =>
  render(
    <MemoryRouter initialEntries={[`/tin-nhan/${ids.c1}`]}>
      <Routes>
        <Route path="/tin-nhan/:id" element={<ChatScreen client={f.client} conversationId={ids.c1} />} />
      </Routes>
    </MemoryRouter>
  );
const pick = async (file: File) => {
  const input = (await screen.findByLabelText('Chọn ảnh')) as HTMLInputElement;
  await act(async () => void fireEvent.change(input, { target: { files: [file] } }));
};
const jpg = () => new File(['x'], 'a.jpg', { type: 'image/jpeg' });

afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
});

describe('Gửi ảnh / giọng nói trong cuộc trò chuyện', () => {
  it('chọn ảnh → tải lên (kèm cid, cỡ ảnh) → tin kind=image có attachmentId', async () => {
    const upload = vi.fn(async () => ({ attachmentId: ATT }));
    const send = vi.fn(async () => ({ id: ids.m(1), seq: 1, createdAt: '2026-11-26T09:00:00.000Z' }));
    show(ok({ uploadAttachment: upload, sendMessage: send }));
    await pick(jpg());
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledWith(ids.c1, photo, expect.objectContaining({ width: 1280, height: 960 }));
    expect(send).toHaveBeenCalledWith(ids.c1, expect.objectContaining({ kind: 'image', attachmentId: ATT, clientMsgId: expect.any(String) }));
    expect(await screen.findByRole('img', { name: 'Ảnh đã gửi' })).toBeTruthy();
  });

  it('giọng nói → tải lên kèm thời lượng + sóng âm → tin kind=voice', async () => {
    const upload = vi.fn(async () => ({ attachmentId: ATT }));
    const send = vi.fn(async () => ({ id: ids.m(1), seq: 1, createdAt: '2026-11-26T09:00:00.000Z' }));
    show(ok({ uploadAttachment: upload, sendMessage: send }));
    fireEvent.click(await screen.findByRole('button', { name: 'MIC' }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledWith(ids.c1, voiceBlob, { durationMs: 3000, waveform: [5, 50] });
    expect(send).toHaveBeenCalledWith(ids.c1, expect.objectContaining({ kind: 'voice', attachmentId: ATT }));
    expect(await screen.findByRole('button', { name: 'Phát tin thoại' })).toBeTruthy();
  });

  it('tải lên bị từ chối → giữ nguyên tệp, Gửi lại tải lên lại và không trùng tin', async () => {
    const upload = vi.fn().mockRejectedValueOnce({ status: 403, code: 'forbidden' }).mockResolvedValue({ attachmentId: ATT });
    const send = vi.fn(async () => ({ id: ids.m(1), seq: 1, createdAt: '2026-11-26T09:00:00.000Z' }));
    show(ok({ uploadAttachment: upload, sendMessage: send }));
    await pick(jpg());
    fireEvent.click(await screen.findByRole('button', { name: 'Gửi lại' }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1]![1]).toBe(photo); // cùng một tệp
    expect(screen.queryByRole('button', { name: 'Gửi lại' })).toBeNull();
  });

  it('tải lên xong nhưng gửi tin lỗi → Gửi lại dùng NGUYÊN attachmentId và clientMsgId (không tải lại)', async () => {
    const upload = vi.fn(async () => ({ attachmentId: ATT }));
    const send = vi
      .fn()
      .mockRejectedValueOnce({ status: 403, code: 'forbidden' })
      .mockResolvedValue({ id: ids.m(1), seq: 1, createdAt: '2026-11-26T09:00:00.000Z' });
    show(ok({ uploadAttachment: upload, sendMessage: send }));
    await pick(jpg());
    fireEvent.click(await screen.findByRole('button', { name: 'Gửi lại' }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(upload).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[1]![1]).toEqual(send.mock.calls[0]![1]);
  });

  it('hết dung lượng (storage_full) → báo rõ, tin chữ vẫn gửi được', async () => {
    const upload = vi.fn().mockRejectedValue({ status: 507, code: 'storage_full' });
    const send = vi.fn(async () => ({ id: ids.m(2), seq: 2, createdAt: '2026-11-26T09:00:00.000Z' }));
    show(ok({ uploadAttachment: upload, sendMessage: send, listMessages: async () => ({ messages: [msg(1)], hasMore: false }) }));
    await pick(jpg());
    expect((await screen.findByRole('alert')).textContent).toMatch(/đầy|dung lượng/i);
    fireEvent.change(screen.getByLabelText('Nhập tin nhắn…'), { target: { value: 'vẫn nhắn chữ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await waitFor(() => expect(send).toHaveBeenCalledWith(ids.c1, expect.objectContaining({ kind: 'text', body: 'vẫn nhắn chữ' })));
  });

  it('chọn tệp không phải ảnh → báo lỗi, không tải lên', async () => {
    const upload = vi.fn();
    show(ok({ uploadAttachment: upload }));
    await pick(new File(['x'], 'a.pdf', { type: 'application/pdf' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/ảnh/i);
    expect(upload).not.toHaveBeenCalled();
  });
});
