import { afterEach, expect, it, vi } from 'vitest';
import { createMemoryStore, createOutbox } from '@vietlearning/api-client/social';
import { chatAvailability } from './chatAvailability';

const me = (chatAvailable?: boolean) => ({
  chatAvailable,
  ineligible: null, handle: 'maian', suggestedHandle: null,
  settings: { showPushPreview: false, discoverable: false, showReadReceipts: false, showOnline: false }
});
afterEach(() => {
  vi.restoreAllMocks();
});

it('Gateway cũ không trả trường này: chạy bình thường, không ghi đè lệnh OFF mới hơn', async () => {
  let flag: boolean | undefined;
  const stop = vi.fn();
  const gate = chatAvailability(async () => me(flag), stop);
  await gate.read();
  expect(gate.allowed()).toBe(true);
  flag = false;
  await gate.read();
  expect(gate.allowed()).toBe(false);
  flag = undefined;
  expect((await gate.read()).chatAvailable).toBe(false);
  expect(stop).toHaveBeenCalledOnce();
  flag = true;
  await gate.read();
  expect(gate.allowed()).toBe(true);
});

it('gộp các truy vấn đồng thời; lỗi tạm thời không lặp dồn hoặc xóa lệnh dừng', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
  const fetch = vi.fn(async () => me(true)).mockResolvedValueOnce(me(false)).mockRejectedValueOnce(new Error('offline'));
  const gate = chatAvailability(fetch, vi.fn());
  await Promise.all([gate.read(), gate.read()]);
  expect(fetch).toHaveBeenCalledOnce();
  for (let i = 0; i < 5; ++i) await expect(gate.read()).rejects.toThrow('offline');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(gate.allowed()).toBe(false);
  clock.mockReturnValue(4100);
  await gate.read();
  expect(gate.allowed()).toBe(true);
});

it('đổi tài khoản: bỏ qua phản hồi cũ và không dùng nó để mở lại', async () => {
  let release!: (v: ReturnType<typeof me>) => void;
  const fetch = vi.fn(async () => me(false)).mockImplementationOnce(() => new Promise((r) => { release = r; }));
  const gate = chatAvailability(fetch, vi.fn());
  const old = gate.read();
  gate.reset();
  await gate.read();
  release(me(true));
  await expect(old).rejects.toMatchObject({ name: 'AbortError' });
  expect(gate.allowed()).toBe(false);
  fetch.mockResolvedValue(me(true));
  await gate.read();
});

it('tin gửi dở gặp OFF còn trong hàng đợi, ON không tự gửi lại, bấm thử lại giữ clientMsgId', async () => {
  let flag = true;
  const gate = chatAvailability(async () => me(flag), vi.fn());
  const cid = '11111111-1111-4111-8111-111111111111';
  const id = '22222222-2222-4222-8222-222222222222';
  const sent: string[] = [];
  const queue = createOutbox({
    store: createMemoryStore(),
    online: gate.allowed,
    rest: {
      uploadAttachment: vi.fn(),
      sendMessage: (_cid, req, signal) => gate.send(signal, async (s) => {
        sent.push(req.clientMsgId);
        if (sent.length === 1) await new Promise((_, reject) => s.addEventListener('abort', () => reject(s.reason)));
        return { id, seq: 1, createdAt: new Date().toISOString() };
      })
    }
  });
  await queue.enqueue({ cid, clientMsgId: id, kind: 'text', body: 'Tin chờ' });
  const flushed = queue.flush();
  await vi.waitFor(() => expect(sent).toEqual([id]));
  flag = false;
  await gate.read();
  await flushed;
  expect(queue.pending(cid)).toMatchObject([{ clientMsgId: id, body: 'Tin chờ', status: 'failed' }]);
  flag = true;
  await gate.read();
  await queue.flush();
  expect(sent).toEqual([id]);
  await queue.retry(id);
  expect(sent).toEqual([id, id]);
  expect(queue.pending(cid)).toEqual([]);
  queue.close();
});

it('nhắn lúc mất mạng: kiểm lại trước khi tải tệp, không tải khi OFF, chỉ gửi khi thử lại', async () => {
  let enabled = true;
  let network = false;
  const gate = chatAvailability(async () => me(enabled), vi.fn());
  const cid = '11111111-1111-4111-8111-111111111111';
  const id = '22222222-2222-4222-8222-222222222222';
  const upload = vi.fn(async () => ({ attachmentId: id }));
  const send = vi.fn(async () => ({ id, seq: 1, createdAt: new Date().toISOString() }));
  const queue = createOutbox({
    store: createMemoryStore(),
    online: () => network && gate.allowed(),
    rest: {
      uploadAttachment: (_cid, _blob, _media, signal) => gate.send(signal, upload),
      sendMessage: (_cid, _req, signal) => gate.send(signal, send)
    }
  });
  await queue.enqueue({ cid, clientMsgId: id, kind: 'image', blob: new Blob(['test']) });
  await queue.flush();
  expect(queue.pending(cid)[0]?.status).toBe('pending');
  enabled = false;
  network = true;
  await queue.flush();
  expect(queue.pending(cid)).toMatchObject([{ status: 'failed', clientMsgId: id, error: 'chat_unavailable' }]);
  enabled = true;
  await gate.read();
  await queue.flush();
  expect(upload).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  await queue.retry(id);
  expect(upload).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledOnce();
  queue.close();
});
