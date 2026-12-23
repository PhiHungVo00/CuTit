// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { CallControls } from './CallParts';
import { CallScreen } from './CallScreen';
import type { NewWord } from '@vietlearning/contracts/api';
import type { LiveState } from './live/liveSession';

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  flush: vi.fn(async () => true),
  openPreview: vi.fn(),
  start: vi.fn(),
  mic: vi.fn(),
  enqueue: vi.fn(),
  stop: vi.fn(),
  fetchWords: vi.fn(async (_captions: LiveState['captions'], _signal?: AbortSignal): Promise<NewWord[] | 'error' | 'quota'> => []),
  onState: undefined as ((state: LiveState) => void) | undefined,
}));
vi.mock('./live/status', () => ({ getLiveStatus: mocks.status }));
vi.mock('@vietlearning/state/sync', () => ({
  getSyncEngine: () => ({ flush: mocks.flush }),
  enqueueSyncEvent: mocks.enqueue,
  CONSENT_VERSIONS: { live: '1', liveVideo: '1' },
}));
vi.mock('@vietlearning/api-client', () => ({ request: vi.fn(async () => ({ turns: { limit: 10, used: 0 } })) }));
vi.mock('@vietlearning/native', async (importOriginal) => ({
  ...await importOriginal<typeof import('@vietlearning/native')>(),
  openPreview: mocks.openPreview,
}));
vi.mock('../chat/useVoiceInput', () => ({
  useVoiceInput: () => ({ start: mocks.mic, cancel: vi.fn(), status: 'idle', error: null }),
}));
vi.mock('./live/liveSession', () => ({
  LiveSession: class {
    constructor(private readonly opts: { onState(state: LiveState): void }) {
      mocks.onState = opts.onState;
    }
    start(config: unknown) {
      mocks.start(config);
      this.opts.onState({ ...listening, ...mocks.start.mock.results.at(-1)?.value });
    }
    stop = async (reason: 'background' | 'stop' = 'stop') => {
      mocks.stop(reason);
      this.opts.onState({ ...listening, phase: 'ended', reason });
    };
    fetchWords = mocks.fetchWords;
    setVideo = vi.fn();
  }
}));

const listening: LiveState = { phase: 'listening', remainingSeconds: 300, turns: 0, captions: [], micLevel: 0 };
const captions = [{ id: 1, role: 'tutor', text: 'Cà phê', done: true }] as const;

const open = (video = false, subscribeBackground?: (callback: () => void) => () => void) => render(
  <MemoryRouter initialEntries={['/goi-thoai' + (video ? '?video=1' : '')]}>
    <CallScreen subscribeBackground={subscribeBackground} />
  </MemoryRouter>
);
const clickStart = () => fireEvent.click(screen.getByRole('button', { name: /^(Gọi video|Bắt đầu gọi)$/i }));

beforeEach(() => {
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  mocks.openPreview.mockResolvedValue(vi.fn());
  mocks.status.mockResolvedValue({ enabled: true, remainingSeconds: 300, maxCallSeconds: 300 });
});
afterEach(() => {
  cleanup();
  mocks.start.mockReset();
  mocks.fetchWords.mockReset();
  mocks.onState = undefined;
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('Gọi trực tiếp trong màn gọi', () => {
  it.each([false, true])('Gác máy phủ hai cột khi chỉ có ba nút (có nút đọc chậm: %s)', (slowControl) => {
    render(
      <CallControls subtitles={false} onSubtitles={vi.fn()} typing={false} onInput={vi.fn()} onHangup={vi.fn()}>
        {slowControl && <button type="button">Đọc chậm</button>}
      </CallControls>
    );
    expect(screen.getAllByRole('button')).toHaveLength(slowControl ? 4 : 3);
    const hangUp = screen.getByRole<HTMLButtonElement>('button', { name: 'Gác máy' });
    expect(hangUp.style.gridColumn).toBe(slowControl ? '' : '1/-1');
  });

  it('cờ tắt giữ nguyên luật lượt và hỏi đồng ý giọng nói cũ', async () => {
    mocks.status.mockResolvedValue({ enabled: false, remainingSeconds: 0, maxCallSeconds: 0 });
    open();
    expect(screen.getByTestId('turn-rule')).toBeTruthy();
    clickStart();
    await screen.findByRole('button', { name: 'Đồng ý, ghi âm' });
    expect(screen.queryByText(/Gọi trực tiếp với Cu Tít/)).toBeNull();
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('hết 1 giây chưa biết trạng thái thì dùng cách cũ', async () => {
    vi.useFakeTimers();
    mocks.status.mockReturnValue(new Promise(() => undefined));
    open();
    clickStart();
    await act(() => vi.advanceTimersByTimeAsync(999));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByRole('button', { name: 'Đồng ý, ghi âm' })).toBeTruthy();
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('vào nền khi chờ trạng thái thì hủy lần bấm gọi', async () => {
    vi.useFakeTimers();
    let showLive!: (status: { enabled: boolean; remainingSeconds: number; maxCallSeconds: number }) => void;
    mocks.status.mockReturnValueOnce(new Promise((resolve) => { showLive = resolve; }));
    open();
    clickStart();
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'));
      showLive({ enabled: true, remainingSeconds: 300, maxCallSeconds: 300 });
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByRole('button', { name: 'Bắt đầu gọi' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.start).not.toHaveBeenCalled();
    vi.useRealTimers();
    clickStart();
    await screen.findByRole('dialog', { name: 'Gọi trực tiếp với Cu Tít (bản thử)' });
  });

  it('còn dưới 60 giây thì dùng cách cũ và báo hết thời lượng', async () => {
    mocks.status.mockResolvedValue({ enabled: true, remainingSeconds: 59, maxCallSeconds: 300 });
    open();
    clickStart();
    await screen.findByRole('button', { name: 'Đồng ý, ghi âm' });
    expect(screen.getByTestId('live-fallback').textContent).toBe('Hôm nay đã hết giờ gọi trực tiếp, mình gọi theo cách cũ nhé.');
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('voice và camera không cấp quyền live, đồng ý thoại chỉ ghi live rồi đồng bộ', async () => {
    learnerStore.getState().giveConsent('voice');
    learnerStore.getState().giveConsent('camera');
    open();
    clickStart();
    const dialog = await screen.findByRole('dialog', { name: 'Gọi trực tiếp với Cu Tít (bản thử)' });
    expect(within(dialog).getByText(/giọng nói và câu bạn gõ được gửi thẳng tới Google Gemini/)).toBeTruthy();
    expect(dialog.textContent).not.toContain('lọt vào hình');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đồng ý, gọi' }));
    await screen.findByText('Còn 5:00');
    expect(learnerStore.getState().consents.live).toBe(true);
    expect(learnerStore.getState().consents.liveVideo).toBeUndefined();
    expect(mocks.flush.mock.invocationCallOrder[0]).toBeLessThan(mocks.start.mock.invocationCallOrder[0]);
    expect(mocks.mic).not.toHaveBeenCalled();
  });

  it('chỉ có live vẫn hỏi quyền video và đợi đồng bộ trước khi mở phiên', async () => {
    let finishSync!: (synced: boolean) => void;
    mocks.flush.mockReturnValueOnce(new Promise((resolve) => { finishSync = resolve; }));
    learnerStore.getState().giveConsent('live');
    open(true);
    clickStart();
    const dialog = await screen.findByRole('dialog', { name: 'Gọi trực tiếp với Cu Tít (bản thử)' });
    expect(dialog.textContent).toContain('giọng nói, câu bạn gõ và mỗi giây một hình từ camera của bạn được gửi thẳng tới Google Gemini.');
    expect(dialog.textContent).toContain('lọt vào hình');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đồng ý, gọi' }));
    await waitFor(() => expect(mocks.flush).toHaveBeenCalledTimes(1));
    expect(learnerStore.getState().consents).toMatchObject({ live: true, liveVideo: true });
    expect(learnerStore.getState().consents.voice).toBeUndefined();
    expect(mocks.start).not.toHaveBeenCalled();
    finishSync(true);
    await waitFor(() => expect(mocks.start).toHaveBeenCalledWith(expect.objectContaining({ video: true })));
  });

  it.each([
    [false, 'Start call', 'your voice and anything you type go straight to Google Gemini'],
    [true, 'Video call', 'your voice, anything you type, and one image per second from your camera go straight to Google Gemini'],
  ])('hộp đồng ý tiếng Anh nói rõ dữ liệu gửi tới Google (video: %s)', async (video, label, summary) => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    open(video);
    fireEvent.click(screen.getByRole('button', { name: label }));
    const dialog = await screen.findByRole('dialog', { name: 'Live call with Cu Tít (beta)' });
    expect(dialog.textContent).toContain(summary);
  });

  it('Gateway báo thiếu đồng ý: cấp lại và đẩy đúng một lần trước khi chuyển cách cũ', async () => {
    learnerStore.getState().giveConsent('live');
    mocks.start.mockReturnValue({ phase: 'failed', error: { code: 'consent_required' } });
    open();
    clickStart();
    await screen.findByRole('button', { name: 'Đồng ý, ghi âm' });
    expect(mocks.start).toHaveBeenCalledTimes(2);
    expect(mocks.flush).toHaveBeenCalledTimes(2);
    expect(mocks.enqueue).toHaveBeenCalledTimes(1);
    expect(mocks.enqueue).toHaveBeenCalledWith({ type: 'consent.grant', key: 'live', version: '1' });
    expect(mocks.mic).not.toHaveBeenCalled();
    expect(screen.getByTestId('live-fallback').textContent).toContain('chưa nối được');
  });

  it('lỗi giữa cuộc giữ phụ đề và số lượt khi tổng kết cách cũ', async () => {
    learnerStore.getState().giveConsent('live');
    learnerStore.getState().giveConsent('voice');
    open();
    clickStart();
    await screen.findByText('Còn 5:00');
    act(() => mocks.onState?.({
      ...listening,
      phase: 'failed',
      error: { code: 'connection' },
      captions: [{ id: 1, role: 'tutor', text: 'Chào bạn!', done: true }],
      turns: 1,
    }));
    expect(within(screen.getByRole('log')).getByText('Chào bạn!')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Gác máy' }));
    expect(screen.getByRole('heading', { name: /Tổng kết cuộc gọi \(1 lượt\)/ })).toBeTruthy();
  });

  it('micro bị từ chối: báo quyền micro và cho gõ mà chưa mở micro cách cũ', async () => {
    learnerStore.getState().giveConsent('live');
    mocks.start.mockReturnValue({ phase: 'failed', error: { code: 'mic', captureCode: 'permission-denied' } });
    open();
    clickStart();
    await screen.findByRole('alert');
    expect(screen.queryByTestId('live-fallback')).toBeNull();
    expect(screen.getByRole('textbox')).toBeTruthy();
    expect(mocks.mic).not.toHaveBeenCalled();
  });

  it('vào nền dừng phiên ngay và không gửi phụ đề tìm từ mới', async () => {
    learnerStore.getState().giveConsent('live');
    open();
    clickStart();
    await screen.findByText('Còn 5:00');
    act(() => window.dispatchEvent(new Event('pagehide')));
    expect(screen.getByRole('heading', { name: /Tổng kết cuộc gọi/ })).toBeTruthy();
    expect(mocks.stop).toHaveBeenCalledWith('background');
    expect(mocks.fetchWords).not.toHaveBeenCalled();
  });

  it.each([true, false])('vào nền native chỉ đóng camera và kết thúc khi gọi Live: %s', async (live) => {
    const stopPreview = vi.fn();
    const listeners = new Set<() => void>();
    mocks.openPreview.mockResolvedValueOnce(stopPreview);
    mocks.status.mockResolvedValueOnce({ enabled: live, remainingSeconds: 300, maxCallSeconds: 300 });
    learnerStore.getState().giveConsent('voice');
    learnerStore.getState().giveConsent('live');
    learnerStore.getState().giveConsent('liveVideo');
    open(true, (callback) => {
      listeners.add(callback);
      return () => { listeners.delete(callback); };
    });
    clickStart();
    await waitFor(() => expect(mocks.openPreview).toHaveBeenCalledOnce());
    act(() => listeners.forEach((callback) => callback()));
    if (live) {
      expect(screen.getByRole('heading', { name: /Tổng kết cuộc gọi/ })).toBeTruthy();
      expect(mocks.stop).toHaveBeenCalledWith('background');
      expect(stopPreview).toHaveBeenCalledOnce();
    } else {
      expect(screen.getByRole('button', { name: 'Gác máy' })).toBeTruthy();
      expect(mocks.stop).not.toHaveBeenCalled();
      expect(stopPreview).not.toHaveBeenCalled();
    }
  });

  it('hết thời gian hiện tổng kết ngay trong lúc đang tìm từ mới', async () => {
    learnerStore.getState().giveConsent('live');
    mocks.fetchWords.mockReturnValueOnce(new Promise(() => undefined));
    open();
    clickStart();
    await screen.findByText('Còn 5:00');
    act(() => mocks.onState?.({ ...listening, captions, phase: 'ended', reason: 'time', remainingSeconds: 0 }));
    expect(screen.getByRole('heading', { name: /Tổng kết cuộc gọi/ })).toBeTruthy();
    expect(screen.getByText('Cuộc gọi đã đủ thời gian.')).toBeTruthy();
    const status = screen.getByText('Đang tìm từ mới…');
    expect(status.getAttribute('role')).toBe('status');
    expect(mocks.fetchWords).toHaveBeenCalledTimes(1);
  });

  it('gác máy khi chưa nghe Cu Tít thì hiện rỗng và không tìm từ', async () => {
    learnerStore.getState().giveConsent('live');
    open();
    clickStart();
    await screen.findByText('Còn 5:00');
    fireEvent.click(screen.getByRole('button', { name: 'Gác máy' }));
    expect(screen.getByText('Lần này không có từ mới.')).toBeTruthy();
    expect(mocks.fetchWords).not.toHaveBeenCalled();
  });

  it('hết lượt thì báo lỗi tìm từ và không hiện nút thử lại', async () => {
    learnerStore.getState().giveConsent('live');
    mocks.fetchWords.mockResolvedValueOnce('quota');
    open();
    clickStart();
    await screen.findByText('Còn 5:00');
    act(() => mocks.onState?.({ ...listening, captions, phase: 'ended', reason: 'stop' }));
    await screen.findByText('Chưa lấy được từ mới.');
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
    expect(screen.queryByText(/Giỏi lắm/)).toBeNull();
  });

  it('phần Live trong tổng kết khi chuyển cách gọi vẫn báo lỗi và cho thử lại', async () => {
    learnerStore.getState().giveConsent('live');
    mocks.fetchWords.mockResolvedValueOnce('error').mockResolvedValueOnce([]);
    open();
    clickStart();
    await screen.findByText('Còn 5:00');
    act(() => mocks.onState?.({ ...listening, captions, phase: 'failed', error: { code: 'connection' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Gác máy' }));
    await screen.findByText('Chưa lấy được từ mới.');
    expect(screen.queryByText(/Giỏi lắm/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(screen.getByText('Đang tìm từ mới…')).toBeTruthy();
    await screen.findByText('Lần này không có từ mới.');
  });

  it('từ chối live vẫn hỏi voice và ghi nhớ trong phiên app', async () => {
    const { unmount } = open();
    clickStart();
    fireEvent.click(await screen.findByRole('button', { name: 'Gọi cách cũ' }));
    await screen.findByRole('button', { name: 'Đồng ý, ghi âm' });
    expect(learnerStore.getState().consents.live).toBeUndefined();
    expect(mocks.start).not.toHaveBeenCalled();
    unmount();
    open();
    clickStart();
    await screen.findByRole('button', { name: 'Đồng ý, ghi âm' });
    expect(screen.queryByRole('button', { name: 'Đồng ý, gọi' })).toBeNull();
  });
});
