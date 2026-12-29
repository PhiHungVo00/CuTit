import './chatOwner.fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';

const sendTurn = vi.hoisted(() => vi.fn());
const summarizeConversation = vi.hoisted(() => vi.fn());
vi.mock('./chatClient', async (orig) => ({ ...(await orig<typeof import('./chatClient')>()), sendTurn }));
vi.mock('./chatSummary', () => ({ summarizeConversation }));

import { useChatSession, type ChatMessage } from './useChatSession';
import { createChatPersistence, type ChatHistoryWriter } from './persistence';
import { TurnError } from './chatClient';

const ok = (reply = 'Chào bạn!', extra: object = {}) => ({ reply, completedTasks: [], newWords: [], mock: false, ...extra });
const store = (initialMessages: ChatMessage[] = []) => {
  let n = 0;
  const writer = {
    appendMessage: vi.fn(async (_message: Parameters<ChatHistoryWriter['appendMessage']>[0]) => ({ id: `saved-${++n}` })),
    promoteFailedUser: vi.fn(async (_id: string) => true),
    setSummary: vi.fn(async (_summary: string) => undefined)
  };
  // Kho giả chỉ thay I/O, còn logic lưu/promote là adapter thật của ChatScreen.
  return { ...writer, ...createChatPersistence(writer, initialMessages) };
};
const old = (n: number): ChatMessage[] => Array.from({ length: n }, (_, i) => ({ id: `o${i}`, role: i % 2 ? ('tutor' as const) : ('user' as const), text: `tin ${i}`, status: 'sent' as const }));

beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'vi' }));
afterEach(() => {
  sendTurn.mockReset();
  summarizeConversation.mockReset();
});

describe('yêu cầu gửi đi', () => {
  it('mở lại cuộc 120 tin ⇒ chỉ gửi 10 lượt history + summary hiện có', async () => {
    sendTurn.mockResolvedValue(ok());
    const { result } = renderHook(() => useChatSession({ initialMessages: old(120), initialSummary: 'Bạn đã chào Cu Tít.', store: store() }));
    await act(async () => result.current.send('xin chào'));
    const req = sendTurn.mock.calls[0][0];
    expect(req.history).toHaveLength(10);
    expect(req.history[9].text).toBe('tin 119');
    expect(req.summary).toBe('Bạn đã chào Cu Tít.');
  });

  it('lượt có ảnh gửi imageBase64 và lưu tin kind:image', async () => {
    sendTurn.mockResolvedValue(ok());
    const st = store();
    const { result } = renderHook(() => useChatSession({ store: st }));
    await act(async () => result.current.send('Đây là gì?', { image: { base64: 'QUJD', previewUrl: 'blob:x' } }));
    expect(sendTurn.mock.calls[0][0].imageBase64).toBe('QUJD');
    expect(st.appendMessage).toHaveBeenCalledWith(expect.objectContaining({ role: 'user', kind: 'image', text: 'Đây là gì?' }));
  });

  it('báo remaining và lỗi khi Gateway cũ chỉ trả mẫu', async () => {
    sendTurn.mockResolvedValue(ok('mẫu', { mock: true, remaining: { turns: 4, llmTokens: 1, sttSeconds: 0, visionImages: 2 } }));
    const { result } = renderHook(() => useChatSession());
    await act(async () => result.current.send('a'));
    expect(result.current.remaining?.turns).toBe(4);
    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0]).toMatchObject({ role: 'user', text: 'a', status: 'failed', canRetry: true });
    expect(result.current.error).toBe('Có lỗi xảy ra. Vui lòng thử lại.');
  });
});

describe('chỉ ghi tiến bộ và nội dung AI thật', () => {
  it('lượt mẫu giữ chữ thật của người học, không chấm điểm, không lưu lời mẫu hay đưa vào tóm tắt/nhập vai', async () => {
    const st = store();
    const onTurnDone = vi.fn();
    const n = learnerStore.getState().attempts.length;
    sendTurn.mockImplementationOnce(async (_req, onEvent) => {
      onEvent({ type: 'correction', correction: { original: 'Chào cô', corrected: 'Chào', explanation: 'mẫu' } });
      onEvent({ type: 'blocks', blocks: [{ id: 'sample', type: 'quick_replies', title: 'mẫu', payload: { replies: ['Mẫu 1', 'Mẫu 2'] } }] });
      return ok('Chỉ là mẫu', { mock: true, completedTasks: [0], newWords: [{ vi: 'mẫu', en: 'sample' }] });
    });
    const { result } = renderHook(() => useChatSession({ scenarioId: 'sc1', store: st, initialTurnsSinceSummary: 9, onTurnDone }));
    await act(async () => result.current.send('Chào cô'));
    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0]).toMatchObject({ role: 'user', text: 'Chào cô', status: 'failed', canRetry: true });
    expect(result.current.messages[0].correction).toBeUndefined();
    expect(result.current.error).toBe('Có lỗi xảy ra. Vui lòng thử lại.');
    expect(learnerStore.getState().attempts).toHaveLength(n);
    expect(onTurnDone).not.toHaveBeenCalled();
    expect(st.appendMessage).toHaveBeenCalledTimes(1);
    expect(st.appendMessage).toHaveBeenCalledWith(expect.objectContaining({ role: 'user', text: 'Chào cô', status: 'failed' }));
    expect(summarizeConversation).not.toHaveBeenCalled();
    expect(st.setSummary).not.toHaveBeenCalled();

    // Gửi lại cùng tin: không nhân đôi bong bóng của người học, không trừ/ghi lượt mẫu lần hai.
    const id = result.current.messages[0].id;
    sendTurn.mockResolvedValueOnce(ok('Mẫu nữa', { mock: true }));
    await act(async () => result.current.resend(id));
    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0]).toMatchObject({ role: 'user', text: 'Chào cô', status: 'failed', canRetry: true });
    expect(sendTurn.mock.calls[1][0].history).toEqual([]);
    expect(st.appendMessage).toHaveBeenCalledTimes(1);
    expect(learnerStore.getState().attempts).toHaveLength(n);

    // Khi nguồn thật trở lại: chỉ lượt thật được chấm/hoàn thành và tóm tắt, không chuyển nội dung mẫu.
    sendTurn.mockResolvedValueOnce(ok('Chào cháu, cô bán rau nhé!', { completedTasks: [0] }));
    summarizeConversation.mockResolvedValue('Tóm tắt thật');
    await act(async () => result.current.resend(id));
    expect(sendTurn.mock.calls[2][0].history).toEqual([]);
    expect(result.current.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(result.current.error).toBeNull();
    expect(result.current.messages[0].status).toBe('sent');
    expect(result.current.messages[1]).toMatchObject({ role: 'tutor', text: 'Chào cháu, cô bán rau nhé!', mock: false });
    expect(learnerStore.getState().attempts).toHaveLength(n + 1);
    expect(onTurnDone).toHaveBeenCalledTimes(1);
    expect(onTurnDone).toHaveBeenCalledWith(expect.objectContaining({ completedTasks: [0], reply: 'Chào cháu, cô bán rau nhé!' }));
    await waitFor(() => expect(st.appendMessage).toHaveBeenCalledTimes(2));
    expect(st.promoteFailedUser).toHaveBeenCalledTimes(1);
    expect(st.promoteFailedUser).toHaveBeenCalledWith('saved-1');
    expect(st.appendMessage.mock.calls.map(([m]) => [m.role, m.text, m.status])).toEqual([
      ['user', 'Chào cô', 'failed'], ['tutor', 'Chào cháu, cô bán rau nhé!', 'sent']
    ]);
    await waitFor(() => expect(st.setSummary).toHaveBeenCalledWith('Tóm tắt thật'));
    expect(summarizeConversation).toHaveBeenCalledTimes(1);
    expect(summarizeConversation.mock.calls[0][0].history).toEqual([
      { role: 'user', text: 'Chào cô' }, { role: 'tutor', text: 'Chào cháu, cô bán rau nhé!' }
    ]);
    // Callback cũ tới muộn sau khi thành công không được gửi/chấm/lưu trùng tin đã sent.
    await act(async () => result.current.resend(id));
    expect(sendTurn).toHaveBeenCalledTimes(3);
    expect(st.appendMessage).toHaveBeenCalledTimes(2);
    expect(st.promoteFailedUser).toHaveBeenCalledTimes(1);
    expect(learnerStore.getState().attempts).toHaveLength(n + 1);
    expect(result.current.messages).toHaveLength(2);
  });

  it('AI bận thật: giữ chữ tự gõ một lần, chỉ promote và tính tiến bộ sau khi gửi lại thành công', async () => {
    const st = store();
    const n = learnerStore.getState().attempts.length;
    sendTurn.mockRejectedValueOnce(new TurnError('unavailable', 'Bận', 'llm_busy'))
      .mockRejectedValueOnce(new TurnError('unavailable', 'Đang tạm ngưng'))
      .mockResolvedValueOnce(ok('AI thật'));
    const { result } = renderHook(() => useChatSession({ store: st }));
    await act(async () => result.current.send('Câu tôi tự gõ'));
    const { id } = result.current.messages[0];
    expect(result.current.messages[0]).toMatchObject({ text: 'Câu tôi tự gõ', status: 'failed', canRetry: true });
    await act(async () => result.current.resend(id));
    expect(st.appendMessage).toHaveBeenCalledTimes(1);
    expect(st.appendMessage).toHaveBeenCalledWith(expect.objectContaining({ text: 'Câu tôi tự gõ', status: 'failed' }));
    expect(learnerStore.getState().attempts).toHaveLength(n);
    await act(async () => result.current.resend(id));
    await waitFor(() => expect(st.appendMessage).toHaveBeenCalledTimes(2));
    expect(st.promoteFailedUser).toHaveBeenCalledTimes(1);
    expect(st.promoteFailedUser).toHaveBeenCalledWith('saved-1');
    expect(result.current.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(learnerStore.getState().attempts).toHaveLength(n + 1);
  });

  it('không ghi bản chép giọng, chú thích ảnh hay lượt đã hủy chưa có AI thật', async () => {
    const st = store();
    sendTurn.mockResolvedValueOnce(ok('mẫu', { mock: true }))
      .mockRejectedValueOnce(new TurnError('unavailable', 'Bận', 'llm_busy'))
      .mockImplementationOnce(async (_req, _event, signal: AbortSignal) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      }));
    const { result } = renderHook(() => useChatSession({ store: st }));
    await act(async () => result.current.send('Bản chép giọng', { kind: 'voice' }));
    await act(async () => result.current.send('Chú thích', { image: { base64: 'QUJD', previewUrl: 'blob:x' } }));
    let pending!: Promise<void>;
    await act(async () => { pending = result.current.send('Đã hủy'); });
    await act(async () => { result.current.cancel(); await pending; });
    expect(st.appendMessage).not.toHaveBeenCalled();
  });

  it('gửi lại bản failed nạp từ lịch sử: promote đúng ID, không thêm bản sao chữ người học', async () => {
    const msg: ChatMessage = { id: 'stored-failed', role: 'user', text: 'Lời của tôi', status: 'failed' };
    const st = store([msg]);
    sendTurn.mockResolvedValueOnce(ok('Lời thật'));
    const { result } = renderHook(() => useChatSession({ initialMessages: [msg], store: st }));
    await act(async () => result.current.resend(msg.id));
    expect(result.current.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(result.current.messages[0].status).toBe('sent');
    expect(sendTurn.mock.calls[0][0].history).toEqual([]);
    await waitFor(() => expect(st.appendMessage).toHaveBeenCalledTimes(1));
    expect(st.promoteFailedUser).toHaveBeenCalledWith(msg.id);
    expect(st.appendMessage).toHaveBeenCalledWith(expect.objectContaining({ role: 'tutor', text: 'Lời thật', status: 'sent' }));
  });

  it.each(['mock', 'error', 'real'] as const)('giữ lời sửa và thẻ cho đến done thật (%s)', async (kind) => {
    const correction = { original: 'xin chao', corrected: 'xin chào', explanation: 'Dấu thanh' };
    const block = { id: 'b1', type: 'quick_replies', title: 'Chọn', payload: { replies: ['Xin chào', 'Chào bạn'] } };
    let finish!: () => void;
    sendTurn.mockImplementationOnce(async (_req, event) => {
      event({ type: 'correction', correction });
      event({ type: 'blocks', blocks: [block] });
      await new Promise<void>((resolve) => { finish = resolve; });
      if (kind === 'error') throw new TurnError('unavailable', 'x', 'llm_busy');
      return ok('Chữ đáp', { mock: kind === 'mock' });
    });
    const { result } = renderHook(() => useChatSession({ interactive: true }));
    let pending!: Promise<void>;
    await act(async () => { pending = result.current.send('xin chao'); });
    expect(result.current.messages[0].correction).toBeUndefined();
    expect(result.current.messages[1].blocks).toBeUndefined();
    await act(async () => { finish(); await pending; });
    if (kind === 'real') {
      expect(result.current.messages[0].correction).toEqual(correction);
      expect(result.current.messages[1].blocks).toEqual([block]);
    } else {
      expect(result.current.messages[0].correction).toBeUndefined();
      expect(result.current.messages).toHaveLength(1);
      expect(result.current.messages[0].status).toBe('failed');
    }
  });

  it('gọi thoại không đọc câu mẫu, báo lỗi hiện có và không ghi lượt nói', async () => {
    const onTurnDone = vi.fn();
    const n = learnerStore.getState().attempts.length;
    sendTurn.mockResolvedValueOnce(ok('Lời mẫu', { mock: true, newWords: [{ vi: 'mẫu', en: 'sample' }] }));
    const { result } = renderHook(() => useChatSession({ mode: 'call', onTurnDone }));
    await act(async () => result.current.send('Lời người học'));
    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0]).toMatchObject({ role: 'user', text: 'Lời người học', status: 'failed' });
    expect(result.current.error).not.toBeNull();
    expect(result.current.busy).toBe(false);
    expect(onTurnDone).not.toHaveBeenCalled();
    expect(learnerStore.getState().attempts).toHaveLength(n);
  });
});

describe('tóm tắt sau mỗi 10 lượt người dùng', () => {
  it('đủ 10 lượt ⇒ gọi summarizeConversation đúng một lần, lưu setSummary, lượt sau dùng tóm tắt mới', async () => {
    sendTurn.mockResolvedValue(ok());
    summarizeConversation.mockResolvedValue('Tóm tắt mới');
    const st = store();
    const { result } = renderHook(() => useChatSession({ store: st, initialTurnsSinceSummary: 9, initialMessages: old(4) }));
    await act(async () => result.current.send('lượt thứ mười'));
    await waitFor(() => expect(st.setSummary).toHaveBeenCalledWith('Tóm tắt mới'));
    expect(summarizeConversation).toHaveBeenCalledTimes(1);
    expect(summarizeConversation.mock.calls[0][0].history.length).toBeLessThanOrEqual(20);
    sendTurn.mockClear();
    await act(async () => result.current.send('lượt kế'));
    expect(sendTurn.mock.calls[0][0].summary).toBe('Tóm tắt mới');
    expect(summarizeConversation).toHaveBeenCalledTimes(1);
  });

  it('summarizeConversation lỗi ⇒ không chặn, giữ tóm tắt cũ, thử lại ở lượt sau', async () => {
    sendTurn.mockResolvedValue(ok());
    summarizeConversation.mockRejectedValueOnce(new TurnError('unavailable', 'bận', 'llm_busy')).mockResolvedValueOnce('Tóm tắt sau');
    const st = store();
    const { result } = renderHook(() => useChatSession({ store: st, initialTurnsSinceSummary: 9, initialSummary: 'Cũ' }));
    await act(async () => result.current.send('lượt mười'));
    await waitFor(() => expect(summarizeConversation).toHaveBeenCalledTimes(1));
    expect(result.current.error).toBeNull();
    expect(st.setSummary).not.toHaveBeenCalled();
    sendTurn.mockClear();
    await act(async () => result.current.send('lượt mười một'));
    expect(sendTurn.mock.calls[0][0].summary).toBe('Cũ');
    await waitFor(() => expect(st.setSummary).toHaveBeenCalledWith('Tóm tắt sau'));
  });
});

describe('lỗi và gửi lại', () => {
  it('mất mạng giữa lượt có ảnh ⇒ tin failed + errorText, ảnh còn trong RAM, gửi lại được và không trùng tin', async () => {
    sendTurn.mockRejectedValueOnce(new TurnError('offline', 'x')).mockResolvedValueOnce(ok('Đẹp quá!'));
    const { result } = renderHook(() => useChatSession());
    await act(async () => result.current.send('Cái này là gì?', { image: { base64: 'QUJD', previewUrl: 'blob:x' } }));
    const failed = result.current.messages.find((m) => m.role === 'user')!;
    expect(failed.status).toBe('failed');
    expect(failed.errorText).toBe('Không kết nối được máy chủ');
    expect(failed.canRetry).toBe(true);
    expect(failed.image?.base64).toBe('QUJD');
    await act(async () => result.current.resend(failed.id));
    expect(sendTurn.mock.calls[1][0].imageBase64).toBe('QUJD');
    const users = result.current.messages.filter((m) => m.role === 'user');
    expect(users).toHaveLength(1);
    expect(users[0].status).toBe('sent');
    expect(result.current.messages.at(-1)?.text).toBe('Đẹp quá!');
  });

  it('llm_busy ⇒ câu bận + retry', async () => {
    sendTurn.mockRejectedValue(new TurnError('unavailable', 'x', 'llm_busy'));
    const { result } = renderHook(() => useChatSession());
    await act(async () => result.current.send('a'));
    expect(result.current.messages[0].errorText).toBe('Cu Tít đang bận, thử lại sau ít giây');
    expect(result.current.messages[0].canRetry).toBe(true);
  });

  it('quota_exceeded ⇒ không retry; global ⇒ câu riêng', async () => {
    sendTurn.mockRejectedValueOnce(new TurnError('quota', 'x', 'quota_exceeded')).mockRejectedValueOnce(new TurnError('quota', 'x', 'quota_exceeded', { scope: 'global' }));
    const { result } = renderHook(() => useChatSession());
    await act(async () => result.current.send('a'));
    expect(result.current.messages[0].errorText).toBe('Hết lượt hôm nay, có lượt mới lúc 0 giờ');
    expect(result.current.messages[0].canRetry).toBe(false);
    await act(async () => result.current.send('b'));
    expect(result.current.messages.find((m) => m.text === 'b')?.errorText).toBe('Hôm nay nhiều bạn học quá, Cu Tít nghỉ một chút');
  });

  it('tin failed giữ chữ tự nhập, không nằm trong history gửi sang AI và không tính lượt học', async () => {
    sendTurn.mockRejectedValueOnce(new TurnError('offline', 'x')).mockResolvedValueOnce(ok());
    const st = store();
    const n = learnerStore.getState().attempts.length;
    const { result } = renderHook(() => useChatSession({ store: st }));
    await act(async () => result.current.send('hỏng'));
    expect(st.appendMessage).toHaveBeenCalledTimes(1);
    expect(st.appendMessage).toHaveBeenCalledWith(expect.objectContaining({ role: 'user', text: 'hỏng', status: 'failed' }));
    expect(learnerStore.getState().attempts).toHaveLength(n);
    await act(async () => result.current.send('được'));
    expect(sendTurn.mock.calls[1][0].history).toEqual([]);
    expect(learnerStore.getState().attempts).toHaveLength(n + 1);
  });
});
