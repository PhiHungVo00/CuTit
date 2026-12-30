import './chatOwner.fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';

const sendTurn = vi.hoisted(() => vi.fn());
const hist = vi.hoisted(() => ({
  listConversations: vi.fn(),
  recentMessages: vi.fn(),
  createConversation: vi.fn(),
  appendMessage: vi.fn(),
  promoteFailedUser: vi.fn(),
  setSummary: vi.fn(),
  deleteConversation: vi.fn(),
  deleteAll: vi.fn()
}));
vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn() }));
vi.mock('@vietlearning/native', () => ({ canOpenAppSettings: () => false, openAppSettings: vi.fn(), capturePhoto: vi.fn(), getDeviceSpeech: () => ({ speak: vi.fn().mockResolvedValue(undefined), stop: vi.fn().mockResolvedValue(undefined) }) }));
vi.mock('@vietlearning/state/chat-history', () => ({ forOwner: () => hist }));
vi.mock('./chatClient', async (orig) => ({ ...(await orig<typeof import('./chatClient')>()), sendTurn }));

import { ChatScreen } from './ChatScreen';
import { CallScreen } from '../call/CallScreen';

const show = (url = '/hoi-thoai') => render(<MemoryRouter initialEntries={[url]}><ChatScreen /></MemoryRouter>);
const aiDialog = { name: 'Cu Tít dùng dịch vụ AI nào?' };
const agree = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Đã hiểu, tiếp tục' }));

beforeEach(() => {
  sendTurn.mockReset();
  Object.values(hist).forEach((f) => typeof f === 'function' && f.mockReset());
  hist.listConversations.mockResolvedValue([]);
  hist.recentMessages.mockResolvedValue([]);
  hist.createConversation.mockResolvedValue({ id: 'cNEW' });
  hist.appendMessage.mockResolvedValue({});
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(cleanup);

describe('ChatScreen', () => {
  it('?tinh-huong=sc5 ⇒ cuộc mới gắn tình huống, lượt gửi đi mang scenarioId; cuộc chỉ tạo ở tin đầu tiên', async () => {
    sendTurn.mockResolvedValue({ reply: 'Chào bạn!', completedTasks: [], newWords: [], mock: false, remaining: { turns: 4, llmTokens: 1, sttSeconds: 1, visionImages: 1 } });
    show('/hoi-thoai?tinh-huong=sc5');
    const input = await screen.findByLabelText('Tin nhắn');
    expect(hist.createConversation).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'xin chào' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await waitFor(() => expect(hist.appendMessage).toHaveBeenCalledTimes(2));
    expect(sendTurn.mock.calls[0][0].scenarioId).toBe('sc5');
    expect(hist.createConversation).toHaveBeenCalledWith({ scenarioId: 'sc5' });
    expect(screen.getByTestId('remaining').className).toContain('ct-remaining-low');
  });

  it('?cuoc=<id> ⇒ mở lại tin cũ và gửi kèm tóm tắt cũ', async () => {
    hist.listConversations.mockResolvedValue([{ id: 'c1', title: 't', updatedAt: '1', summary: 'Đã chào nhau.', userTurnsSinceSummary: 2, createdAt: '0' }]);
    hist.recentMessages.mockResolvedValue([
      { id: 'm1', conversationId: 'c1', role: 'user', kind: 'text', text: 'Chào Cu Tít', at: '1', status: 'sent' },
      { id: 'm2', conversationId: 'c1', role: 'tutor', kind: 'text', text: 'Chào bạn nhỏ', at: '2', status: 'sent' }
    ]);
    sendTurn.mockResolvedValue({ reply: 'ok', completedTasks: [], newWords: [], mock: false });
    show('/hoi-thoai?cuoc=c1');
    expect(await screen.findByText('Chào Cu Tít')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tin nhắn'), { target: { value: 'tiếp nhé' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await waitFor(() => expect(sendTurn).toHaveBeenCalled());
    expect(sendTurn.mock.calls[0][0].summary).toBe('Đã chào nhau.');
    expect(sendTurn.mock.calls[0][0].history.map((h: { text: string }) => h.text)).toEqual(['Chào Cu Tít', 'Chào bạn nhỏ']);
    expect(hist.createConversation).not.toHaveBeenCalled();
  });

  it('Gateway cũ mock:true ⇒ giữ lời người học, báo lỗi và gửi lại được khi AI thật trở lại', async () => {
    hist.appendMessage.mockResolvedValueOnce({ id: 'saved-1' });
    hist.promoteFailedUser.mockResolvedValueOnce(true);
    sendTurn.mockResolvedValueOnce({ reply: 'câu mẫu', completedTasks: [], newWords: [], mock: true })
      .mockResolvedValueOnce({ reply: 'Chào bạn thật!', completedTasks: [], newWords: [], mock: false });
    show();
    fireEvent.change(await screen.findByLabelText('Tin nhắn'), { target: { value: 'Lời của tôi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Có lỗi xảy ra. Vui lòng thử lại.');
    expect(screen.getByText('Lời của tôi')).toBeTruthy();
    expect(screen.queryByText('câu mẫu')).toBeNull();
    expect(screen.queryByTestId('mock-banner')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Gửi lại' }));
    expect(await screen.findByText('Chào bạn thật!')).toBeTruthy();
    expect(screen.getAllByText('Lời của tôi')).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sendTurn.mock.calls[1][0].history).toEqual([]);
    await waitFor(() => expect(hist.promoteFailedUser).toHaveBeenCalledWith('cNEW', 'saved-1'));
  });

  it('mở lịch sử ⇒ liệt kê cuộc; chưa đồng ý AI ⇒ gọi video hiện hộp đồng ý', async () => {
    hist.listConversations.mockResolvedValue([{ id: 'c1', title: 'Cuộc A', updatedAt: '1', userTurnsSinceSummary: 0, createdAt: '0' }]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Lịch sử trò chuyện' }));
    expect(await screen.findByText('Cuộc A')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gọi video' }));
    expect(await screen.findByRole('dialog', { name: 'Cu Tít dùng dịch vụ AI nào?' })).toBeTruthy();
  });

  it.each([
    { name: 'Chụp ảnh gửi Cu Tít', openMenu: true, press: fireEvent.click },
    { name: 'Giữ để nói', openMenu: false, press: (button: HTMLElement) => {
      fireEvent.pointerDown(button);
      fireEvent.pointerUp(button);
    } }
  ])('$name ⇒ hỏi lại người đã đồng ý bản 2 đúng một lần', async ({ name, openMenu, press }) => {
    learnerStore.setState({ consents: { voice: true, camera: true, 'aiProviders.v2': true } });
    show();
    await screen.findByLabelText('Tin nhắn');
    const getButton = () => {
      if (openMenu) fireEvent.click(screen.getByRole('button', { name: 'Thêm tiện ích' }));
      return screen.getByRole('button', { name });
    };

    press(getButton());
    agree(await screen.findByRole('dialog', aiDialog));
    expect(learnerStore.getState().consents['aiProviders.v3']).toBe(true);

    press(getButton());
    expect(screen.queryByRole('dialog', aiDialog)).toBeNull();
  });

  it('bấm gọi sau khi nâng bản đồng ý micro ⇒ chỉ hỏi một lần ngay trong chat', async () => {
    learnerStore.setState({ consents: { 'aiProviders.v2': true } });
    render(
      <MemoryRouter initialEntries={['/hoi-thoai']}>
        <Routes>
          <Route path="/hoi-thoai" element={<ChatScreen />} />
          <Route path="/goi-thoai" element={<CallScreen />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Gọi thường' }));
    agree(await screen.findByRole('dialog', aiDialog));
    expect(learnerStore.getState().consents).toMatchObject({ voice: true, 'aiProviders.v3': true });

    fireEvent.click(await screen.findByRole('button', { name: 'Bắt đầu gọi' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByTestId('call-status')).toBeTruthy();
  });

  it('kho lịch sử không nạp được ⇒ vẫn hỏi và ghi đúng bản 3', async () => {
    const loadFailure = vi.fn(() => {
      throw new Error('Không nạp được kho lịch sử');
    });
    vi.doMock('@vietlearning/state/chat-history', loadFailure);
    try {
      learnerStore.setState({ consents: { voice: true, camera: true, 'aiProviders.v2': true } });
      show();
      await screen.findByLabelText('Tin nhắn');
      const getButton = () => {
        fireEvent.click(screen.getByRole('button', { name: 'Thêm tiện ích' }));
        return screen.getByRole('button', { name: 'Chụp ảnh gửi Cu Tít' });
      };
      expect(loadFailure).toHaveBeenCalledTimes(1);
      fireEvent.click(getButton());
      agree(await screen.findByRole('dialog', aiDialog));
      expect(learnerStore.getState().consents['aiProviders.v3']).toBe(true);

      fireEvent.click(getButton());
      expect(screen.queryByRole('dialog', aiDialog)).toBeNull();
    } finally {
      vi.doUnmock('@vietlearning/state/chat-history');
    }
  });

  it('gắn <CuSprite /> trong .cu-screen để biểu tượng cờ chuỗi hiển thị được', async () => {
    const { container } = show();
    await screen.findByLabelText('Tin nhắn');
    expect(container.querySelector('.cu-screen.fill symbol#cu-flag')).toBeTruthy();
  });

  it('mới vào hiện mẫu sẵn kiểu Cu Tít, 4 thẻ chọn nổi khối, hỏi đồng ý khi gọi hoặc gửi ảnh', async () => {
    sendTurn.mockResolvedValue({ reply: 'Chào bạn!', completedTasks: [], newWords: [], mock: false });
    const { container } = render(
      <MemoryRouter initialEntries={['/hoi-thoai']}>
        <ChatScreen photoStudy={(close) => <button type="button" onClick={close}>Đóng học từ</button>} />
      </MemoryRouter>
    );

    const sampleToggle = await screen.findByRole('button', { name: /Góc kể chuyện đầu ngõ/ });
    expect(sampleToggle.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.chat-hello-card')).toBeTruthy();
    expect(screen.getByText('Chọn một câu để hỏi Cu Tít')).toBeTruthy();

    const quickGroup = screen.getByRole('group', { name: 'Tiện ích nhanh' });
    expect(within(quickGroup).getByRole('link', { name: 'Nhập vai' }).getAttribute('href')).toBe('/nhap-vai');
    fireEvent.click(within(quickGroup).getByRole('button', { name: 'Học từ trong ảnh' }));
    expect(await screen.findByRole('button', { name: 'Đóng học từ' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng học từ' }));

    fireEvent.click(within(quickGroup).getByRole('button', { name: 'Gửi ảnh' }));
    expect(await screen.findByRole('dialog', aiDialog)).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog', aiDialog)).getByRole('button', { name: 'Để sau' }));

    fireEvent.click(within(quickGroup).getByRole('button', { name: 'Gọi Cu Tít' }));
    expect(await screen.findByRole('dialog', aiDialog)).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog', aiDialog)).getByRole('button', { name: 'Để sau' }));

    fireEvent.click(sampleToggle);
    expect(sampleToggle.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('.chat-hello-card')).toBeNull();
    fireEvent.click(sampleToggle);
    expect(container.querySelector('.chat-hello-card')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Chào người lớn thế nào?' }));
    await waitFor(() => expect(sendTurn).toHaveBeenCalled());
    expect(sendTurn.mock.calls[0][0].userText).toBe('Chào người lớn thế nào?');
    expect(container.querySelector('.chat-sample')).toBeNull();
  });

  it('mẫu sẵn và thẻ chọn hiển thị đúng tiếng Anh', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    render(
      <MemoryRouter initialEntries={['/hoi-thoai']}>
        <ChatScreen photoStudy={() => <div />} />
      </MemoryRouter>
    );
    const quickGroup = await screen.findByRole('group', { name: 'Quick actions' });
    expect(within(quickGroup).getByRole('button', { name: 'Send a photo' })).toBeTruthy();
    expect(within(quickGroup).getByRole('button', { name: 'Learn words from a photo' })).toBeTruthy();
    expect(within(quickGroup).getByRole('link', { name: 'Role-play' })).toBeTruthy();
    expect(within(quickGroup).getByRole('button', { name: 'Call Cu Tít' })).toBeTruthy();
  });

  it('visualViewport: bỏ qua khi zoom hoặc chưa focus ô nhập; trừ phần thanh tab dưới khung chat', async () => {
    const listeners = new Map<string, Set<() => void>>();
    const vv = {
      height: 844,
      offsetTop: 0,
      scale: 1,
      addEventListener: (ev: string, fn: () => void) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      },
      removeEventListener: (ev: string, fn: () => void) => {
        listeners.get(ev)?.delete(fn);
      }
    };
    const fire = (ev: string) => act(() => { listeners.get(ev)?.forEach((fn) => fn()); });
    const origVv = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const origH = window.innerHeight;
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    try {
      const { container } = show();
      const input = await screen.findByLabelText('Tin nhắn');
      const frame = container.querySelector('.cu-screen.fill') as HTMLDivElement;
      vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({
        top: 44, bottom: 780, left: 0, right: 390, width: 390, height: 736, x: 0, y: 44, toJSON: () => ({})
      });

      // Chưa focus ô nhập => không đệm đáy
      vv.height = 544;
      fire('resize');
      expect(frame.style.paddingBottom).toBe('');

      // Focus ô nhập, bàn phím mở (gap 300, tab bar 64) => đệm 236px
      act(() => { input.focus(); });
      expect(frame.style.paddingBottom).toBe('236px');

      // Phóng to (scale > 1) => không coi là bàn phím
      vv.scale = 1.5;
      fire('resize');
      expect(frame.style.paddingBottom).toBe('');

      // Trở về scale 1 => tính lại đệm đáy
      vv.scale = 1;
      fire('resize');
      expect(frame.style.paddingBottom).toBe('236px');

      // Rời focus khỏi ô nhập => bỏ đệm đáy
      act(() => { input.blur(); });
      expect(frame.style.paddingBottom).toBe('');
    } finally {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origH });
      if (origVv) Object.defineProperty(window, 'visualViewport', origVv);
      else delete (window as { visualViewport?: unknown }).visualViewport;
    }
  });
});
