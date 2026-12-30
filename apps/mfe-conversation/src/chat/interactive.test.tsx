import './chatOwner.fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { EventBus } from '@vietlearning/shared';

const sendTurn = vi.hoisted(() => vi.fn());
const hist = vi.hoisted(() => ({
  listConversations: vi.fn(), recentMessages: vi.fn(), createConversation: vi.fn(), appendMessage: vi.fn(),
  setSummary: vi.fn(), deleteConversation: vi.fn(), deleteAll: vi.fn()
}));
vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn() }));
vi.mock('@vietlearning/native', () => ({ canOpenAppSettings: () => false, openAppSettings: vi.fn(), capturePhoto: vi.fn(), getDeviceSpeech: () => ({ speak: vi.fn().mockResolvedValue(undefined), stop: vi.fn() }) }));
vi.mock('@vietlearning/state/chat-history', () => ({ forOwner: () => hist }));
vi.mock('./chatClient', async (orig) => ({ ...(await orig<typeof import('./chatClient')>()), sendTurn }));

import { ChatScreen } from './ChatScreen';
import { TurnError } from './chatClient';

const quiz = { id: 't1-quiz', type: 'quiz_choice', title: 'Luyện tập nhanh', payload: { prompt: 'Từ nào có dấu nặng?', options: ['bạn', 'bán', 'bàn'], answerIndex: 0, reason: 'Dấu nặng nằm dưới chữ a.' } };
const quick = { id: 't1-replies', type: 'quick_replies', title: 'Luyện tập nhanh', payload: { replies: ['Mình khỏe!', 'Còn bạn?'] } };
const done = (reply: string, extra: object = {}) => ({ reply, completedTasks: [], newWords: [], mock: false, ...extra });
/** Gateway giả: lượt đầu kèm khối, các lượt sau chỉ trả chữ */
const firstWith = (block: object) => {
  sendTurn.mockImplementationOnce(async (_req, onEvent) => {
    onEvent({ type: 'blocks', blocks: [block] });
    return done('Thử câu này nhé!');
  });
  sendTurn.mockResolvedValue(done('Giỏi quá!'));
};
const show = (url = '/hoi-thoai') => render(<MemoryRouter initialEntries={[url]}><ChatScreen /></MemoryRouter>);
const type = async (text: string) => {
  fireEvent.change(await screen.findByLabelText('Tin nhắn'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
};
const attempts = () => learnerStore.getState().attempts;

beforeEach(() => {
  sendTurn.mockReset();
  Object.values(hist).forEach((f) => f.mockReset());
  hist.listConversations.mockResolvedValue([]);
  hist.recentMessages.mockResolvedValue([]);
  hist.createConversation.mockResolvedValue({ id: 'cNEW' });
  hist.appendMessage.mockResolvedValue({});
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(cleanup);

describe('supportedBlocks', () => {
  it('chat tự do bật thẻ bấm được', async () => {
    sendTurn.mockResolvedValue(done('Chào!'));
    show();
    await type('xin chào');
    await waitFor(() => expect(sendTurn).toHaveBeenCalled());
    expect(sendTurn.mock.calls[0][0].interactive).toBe(true);
  });

  it('cuộc gắn tình huống không khai', async () => {
    sendTurn.mockResolvedValue(done('Chào!'));
    show('/hoi-thoai?tinh-huong=sc5');
    await type('xin chào');
    await waitFor(() => expect(sendTurn).toHaveBeenCalled());
    expect(sendTurn.mock.calls[0][0].interactive).toBeFalsy();
  });
});

describe('thẻ trắc nghiệm', () => {
  it('bấm đúp chỉ gửi một lượt có uiAction, phát agent.ui.action, khóa và hiện kết quả', async () => {
    firstWith(quiz);
    const events: unknown[] = [];
    const off = EventBus.getInstance().subscribe('agent.ui.action', (e) => events.push(e));
    show();
    await type('đố vui');
    const wrong = await screen.findByRole('button', { name: 'bán' });
    expect(screen.getByRole('heading', { name: quiz.payload.prompt })).toBeTruthy();
    fireEvent.click(wrong);
    fireEvent.click(wrong);
    await waitFor(() => expect(screen.getByText('Giỏi quá!')).toBeTruthy());
    off();
    expect(sendTurn).toHaveBeenCalledTimes(2);
    const req = sendTurn.mock.calls[1][0];
    expect(req.userText).toBe('bán');
    expect(req.uiAction).toEqual({ blockId: 't1-quiz', blockType: 'quiz_choice', action: 'answer', prompt: 'Từ nào có dấu nặng?', options: ['bạn', 'bán', 'bàn'], answerIndex: 0, chosenIndex: 1 });
    expect(events).toEqual([{ blockId: 't1-quiz', action: 'answer', payload: req.uiAction }]);
    expect(screen.getByText(/Chưa đúng/)).toBeTruthy();
    expect(screen.getByText('Dấu nặng nằm dưới chữ a.')).toBeTruthy();
    for (const b of screen.getAllByRole('button', { name: /^(✓|✗)?\s*(bạn|bán|bàn)/ })) expect((b as HTMLButtonElement).disabled).toBe(true);
    expect(attempts().filter((a) => a.skill === 'conversation').map((a) => a.correct)).toEqual([true, false]);
  });

  it('lịch sử lưu thẻ và lựa chọn; mở lại cuộc cũ thấy đã trả lời', async () => {
    firstWith(quiz);
    show();
    await type('đố vui');
    fireEvent.click(await screen.findByRole('button', { name: 'bạn' }));
    await waitFor(() => expect(hist.appendMessage).toHaveBeenCalledTimes(4));
    const saved = hist.appendMessage.mock.calls.map((c) => c[0]);
    expect(saved[1].blocks).toEqual([quiz]);
    expect(saved[2].uiAction.chosenIndex).toBe(0);
    cleanup();
    hist.listConversations.mockResolvedValue([{ id: 'c1', title: 't', updatedAt: '1', userTurnsSinceSummary: 2, createdAt: '0' }]);
    hist.recentMessages.mockResolvedValue(saved.map((m, i) => ({ ...m, id: `m${i}`, at: '1' })));
    show('/hoi-thoai?cuoc=c1');
    expect(await screen.findByText(/Đúng rồi/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /bán/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('gửi lỗi ⇒ Gửi lại kèm đúng uiAction cũ', async () => {
    firstWith(quiz);
    show();
    await type('đố vui');
    await screen.findByRole('button', { name: 'bạn' });
    sendTurn.mockReset();
    sendTurn.mockRejectedValueOnce(new TurnError('offline', 'x'));
    sendTurn.mockResolvedValue(done('Ổn rồi'));
    fireEvent.click(screen.getByRole('button', { name: 'bạn' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Gửi lại' }));
    await waitFor(() => expect(sendTurn).toHaveBeenCalledTimes(2));
    expect(sendTurn.mock.calls[1][0].uiAction).toEqual(sendTurn.mock.calls[0][0].uiAction);
  });

  it('hết lượt hôm nay ⇒ khóa', async () => {
    sendTurn.mockImplementationOnce(async (_req, onEvent) => {
      onEvent({ type: 'blocks', blocks: [quiz] });
      return done('Thử nhé!', { remaining: { turns: 0, llmTokens: 1, sttSeconds: 1, visionImages: 1 } });
    });
    show();
    await type('đố vui');
    expect(((await screen.findByRole('button', { name: 'bạn' })) as HTMLButtonElement).disabled).toBe(true);
  });

  it('tin Cu Tít mới hơn ⇒ thẻ cũ bị khóa', async () => {
    firstWith(quiz);
    show();
    await type('đố vui');
    await screen.findByRole('button', { name: 'bạn' });
    await type('thôi, chào bạn');
    await screen.findByText('Giỏi quá!');
    expect((screen.getByRole('button', { name: 'bạn' }) as HTMLButtonElement).disabled).toBe(true);
    expect(sendTurn.mock.calls[1][0].uiAction).toBeUndefined();
  });
});

describe('gợi ý trả lời', () => {
  it('bấm chip gửi chữ đó kèm uiAction, chip biến mất, không tính là câu tự nói đúng', async () => {
    firstWith(quick);
    show();
    await type('xin chào');
    const before = () => attempts().length;
    const chip = await screen.findByRole('button', { name: 'Mình khỏe!' });
    expect(screen.getByText('Chọn câu để gửi')).toBeTruthy();
    const n = before();
    fireEvent.click(chip);
    await screen.findByText('Giỏi quá!');
    expect(sendTurn.mock.calls[1][0].userText).toBe('Mình khỏe!');
    expect(sendTurn.mock.calls[1][0].uiAction).toEqual({ blockId: 't1-replies', blockType: 'quick_replies', action: 'answer' });
    expect(screen.queryByRole('button', { name: 'Còn bạn?' })).toBeNull();
    expect(before()).toBe(n);
  });
});
