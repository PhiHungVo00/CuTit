import { afterEach, expect, it, vi } from 'vitest';
import { captureCallHint, clearCallHint, takeCallHint } from './callHint';
import { createCallActionHandler } from './pushSync';

const owner = async () => 'mai';
const callId = '6b17527d-b36a-4547-ba5f-28fe6605ed74';
const conversationId = '13c0f956-249a-4b67-9b07-5b3bba364325';

afterEach(() => {
  clearCallHint();
  vi.useRealTimers();
});

it('Android Answer không thêm tên hay mã hội thoại vào URL, đúng người và mã cuộc gọi chỉ lấy được một lần', async () => {
  const navigate = vi.fn();
  const consentId = 'a17ced69-fc02-4423-a1bc-8b97784caac1';
  const grant = () => ({ owner: 'mai', signal: new AbortController().signal, valid: async () => true });
  const act = createCallActionHandler({ grant, navigate, minimize: vi.fn(), declineCall: vi.fn() });
  await act({ action: 'answer', consentId, callId, conversationId, video: false });
  expect(navigate.mock.calls).toEqual([['/goi/' + callId]]);
  expect(takeCallHint(callId, 'mai')).toBe(conversationId);
  expect(takeCallHint(callId, 'mai')).toBeUndefined();
});

it('Sai cuộc, sai tài khoản, hết hạn hoặc đăng xuất khi đang xác minh thì bỏ', async () => {
  vi.useFakeTimers();
  await captureCallHint(callId, conversationId, owner);
  expect(takeCallHint(callId, 'lan')).toBeUndefined();
  expect(takeCallHint(callId, 'mai')).toBeUndefined();
  await captureCallHint(callId, conversationId, owner);
  expect(takeCallHint('other', 'mai')).toBeUndefined();
  await captureCallHint(callId, conversationId, owner);
  vi.advanceTimersByTime(45_001);
  expect(takeCallHint(callId, 'mai')).toBeUndefined();
  const verifying = captureCallHint(callId, conversationId, owner);
  clearCallHint();
  expect(await verifying).toBe(false);
  expect(await captureCallHint(callId, conversationId, async () => null)).toBe(false);
  expect(takeCallHint(callId, 'mai')).toBeUndefined();
});
