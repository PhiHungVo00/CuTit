import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { learnerStore } from '@vietlearning/state';
import { HoldToTalk } from './HoldToTalk';
import { AttachmentView } from './AttachmentView';
import { RecorderError, type VoiceRecorder, type VoiceResult } from './voiceRecorder';
import type { MessageAttachment } from '../client/types';

const openAppSettings = vi.fn(async () => true);
vi.mock('@vietlearning/native', () => ({ openAppSettings: () => openAppSettings(), canOpenAppSettings: () => true }));

afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
  vi.useRealTimers();
  openAppSettings.mockClear();
});

const blob = new Blob(['v'], { type: 'audio/webm' });
const okResult: VoiceResult = { blob, durationMs: 2000, tooShort: false };

function fakeRecorder(over: Partial<VoiceRecorder> & { startErr?: RecorderError } = {}) {
  let auto: ((r: VoiceResult) => void) | undefined;
  const r = {
    start: vi.fn(async (cb?: (r: VoiceResult) => void) => {
      if (over.startErr) throw over.startErr;
      auto = cb;
    }),
    stop: vi.fn(async () => okResult),
    cancel: vi.fn(),
    recording: false,
    ...over
  } as unknown as VoiceRecorder & { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn> };
  return { r, fireAuto: (res: VoiceResult) => auto?.(res) };
}
/** jsdom chưa có PointerEvent đủ trường (clientY): dùng MouseEvent mang tên sự kiện con trỏ */
const ptr = (el: Element, type: 'pointerdown' | 'pointermove' | 'pointerup', clientY: number) => fireEvent(el, Object.assign(new MouseEvent(type, { bubbles: true, clientY }), { pointerId: 1 }));
const mount = (rec: VoiceRecorder, onSend = vi.fn()) => {
  const ui = render(<HoldToTalk createRecorder={() => rec} computeWaveform={async () => [10, 200]} onSend={onSend} />);
  return { ...ui, onSend, btn: () => screen.getByRole('button', { name: /Giữ để nói/ }) };
};

describe('HoldToTalk', () => {
  it('giữ để nói → thả: gửi tệp kèm thời lượng + sóng âm', async () => {
    const { r } = fakeRecorder();
    const { btn, onSend } = mount(r);
    await act(async () => void ptr(btn(), 'pointerdown', 500));
    expect(r.start).toHaveBeenCalled();
    await act(async () => void ptr(btn(), 'pointerup', 495));
    await waitFor(() => expect(onSend).toHaveBeenCalledWith(blob, 2000, [10, 200]));
  });

  it('vuốt lên để hủy → không gửi, không tải lên', async () => {
    const { r } = fakeRecorder();
    const { btn, onSend } = mount(r);
    await act(async () => void ptr(btn(), 'pointerdown', 500));
    await act(async () => void ptr(btn(), 'pointermove', 380));
    expect(screen.getByText(/Thả để hủy/)).toBeTruthy();
    await act(async () => void ptr(btn(), 'pointerup', 380));
    expect(r.cancel).toHaveBeenCalled();
    expect(r.stop).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
  });

  it('chạm ngắn < 0,5 giây → bỏ và nhắc giữ lâu hơn', async () => {
    const { r } = fakeRecorder({ stop: vi.fn(async () => ({ blob: null, durationMs: 200, tooShort: true })) });
    const { btn, onSend } = mount(r);
    await act(async () => void ptr(btn(), 'pointerdown', 500));
    await act(async () => void ptr(btn(), 'pointerup', 500));
    expect(onSend).not.toHaveBeenCalled();
    expect(await screen.findByText(/Giữ lâu hơn/)).toBeTruthy();
  });

  it('đủ 120 giây → tự dừng và gửi', async () => {
    const { r, fireAuto } = fakeRecorder();
    const { btn, onSend } = mount(r);
    await act(async () => void ptr(btn(), 'pointerdown', 500));
    await act(async () => fireAuto({ blob, durationMs: 120000, tooShort: false }));
    await waitFor(() => expect(onSend).toHaveBeenCalledWith(blob, 120000, [10, 200]));
  });

  it('từ chối quyền micro → thông báo + nút mở Cài đặt, không treo', async () => {
    const { r } = fakeRecorder({ startErr: new RecorderError('denied') });
    const { btn } = mount(r);
    await act(async () => void ptr(btn(), 'pointerdown', 500));
    expect((await screen.findByRole('alert')).textContent).toMatch(/micro/i);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở Cài đặt' }));
    await waitFor(() => expect(openAppSettings).toHaveBeenCalled());
    // vẫn bấm lại được
    expect((btn() as HTMLButtonElement).disabled).toBe(false);
  });

  it('khung ghi âm màu đỏ: hiện Đang ghi âm, đồng hồ, sóng, nút Hủy và Gửi hoạt động đúng', async () => {
    const { r } = fakeRecorder();
    const { btn, onSend } = mount(r);
    await act(async () => void ptr(btn(), 'pointerdown', 500));
    expect(screen.getByText('Đang ghi âm')).toBeTruthy();
    expect(screen.getByText('0:00')).toBeTruthy();
    expect(document.querySelector('[data-waveform]')?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(r.cancel).toHaveBeenCalledTimes(1));
    expect(onSend).not.toHaveBeenCalled();

    const b = fakeRecorder();
    cleanup();
    const m2 = mount(b.r);
    await act(async () => void ptr(m2.btn(), 'pointerdown', 500));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await waitFor(() => expect(m2.onSend).toHaveBeenCalledWith(blob, 2000, [10, 200]));
  });

  it('bàn phím: Space bắt đầu, Space lần nữa gửi; Escape hủy', async () => {
    const { r } = fakeRecorder();
    const { btn, onSend } = mount(r);
    await act(async () => void fireEvent.keyDown(btn(), { key: ' ' }));
    expect(r.start).toHaveBeenCalledTimes(1);
    expect(btn().getAttribute('aria-pressed')).toBe('true');
    await act(async () => void fireEvent.keyDown(btn(), { key: ' ' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));

    const b = fakeRecorder();
    cleanup();
    const m2 = mount(b.r);
    await act(async () => void fireEvent.keyDown(m2.btn(), { key: 'Enter' }));
    await act(async () => void fireEvent.keyDown(m2.btn(), { key: 'Escape' }));
    expect(b.r.cancel).toHaveBeenCalled();
    expect(m2.onSend).not.toHaveBeenCalled();
  });

  it('rời màn hình khi đang ghi → hủy, micro được trả lại', async () => {
    const { r } = fakeRecorder();
    const { btn, unmount } = mount(r);
    await act(async () => void ptr(btn(), 'pointerdown', 500));
    unmount();
    expect(r.cancel).toHaveBeenCalled();
  });

  it('tiếng Anh', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    mount(fakeRecorder().r);
    expect(screen.getByRole('button', { name: /Hold to talk/ })).toBeTruthy();
  });

  it('axe-core: không vi phạm nghiêm trọng ở trình ghi âm (đang rảnh và đang ghi)', async () => {
    const { r } = fakeRecorder();
    const { btn, container } = mount(r);
    const run = async () => (await axe.run(container, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'], rules: { 'color-contrast': { enabled: false } } })).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id);
    expect(await run()).toEqual([]);
    await act(async () => void ptr(btn(), 'pointerdown', 500));
    expect(await run()).toEqual([]);
  });
});

const IMG: MessageAttachment = { id: '99999999-9999-4999-8999-999999999999', media: 'image', width: 640, height: 480 };
const VOICE: MessageAttachment = { id: '88888888-8888-4888-8888-888888888888', media: 'voice', durationMs: 65000, waveform: [10, 100, 255, 30] };

type IOCallback = (entries: Array<{ isIntersecting: boolean }>) => void;
function stubObserver() {
  let cb!: IOCallback;
  class IO {
    constructor(c: IOCallback) {
      cb = c;
    }
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  vi.stubGlobal('IntersectionObserver', IO);
  return { see: () => act(async () => cb([{ isIntersecting: true }])) };
}

describe('AttachmentView', () => {
  it('xin URL ký khi cuộn tới (không xin sớm)', async () => {
    const io = stubObserver();
    const getUrl = vi.fn(async () => ({ url: 'https://gw/blob?sig=1', expiresAt: new Date(Date.now() + 300000).toISOString() }));
    render(<AttachmentView getAttachmentUrl={getUrl} attachment={IMG} />);
    expect(getUrl).not.toHaveBeenCalled();
    await io.see();
    await waitFor(() => expect(getUrl).toHaveBeenCalledWith(IMG.id));
    const img = (await screen.findByRole('img', { name: 'Ảnh đã gửi' })) as HTMLImageElement;
    expect(img.src).toBe('https://gw/blob?sig=1');
    expect(img.getAttribute('width')).toBe('640');
    vi.unstubAllGlobals();
  });

  it('làm mới URL khi sắp hết hạn', async () => {
    const io = stubObserver();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 0;
    const getUrl = vi.fn(async () => ({ url: `https://gw/blob?sig=${++n}`, expiresAt: new Date(Date.now() + 300000).toISOString() }));
    render(<AttachmentView getAttachmentUrl={getUrl} attachment={IMG} />);
    await io.see();
    await waitFor(() => expect(getUrl).toHaveBeenCalledTimes(1));
    await act(async () => void (await vi.advanceTimersByTimeAsync(280_000)));
    await waitFor(() => expect(getUrl).toHaveBeenCalledTimes(2));
    expect((screen.getByRole('img') as HTMLImageElement).src).toBe('https://gw/blob?sig=2');
    vi.unstubAllGlobals();
  });

  it('ảnh lỗi tải (URL hết hạn) → xin URL mới một lần', async () => {
    const io = stubObserver();
    let n = 0;
    const getUrl = vi.fn(async () => ({ url: `https://gw/blob?sig=${++n}`, expiresAt: new Date(Date.now() + 300000).toISOString() }));
    render(<AttachmentView getAttachmentUrl={getUrl} attachment={IMG} />);
    await io.see();
    fireEvent.error(await screen.findByRole('img'));
    await waitFor(() => expect(getUrl).toHaveBeenCalledTimes(2));
    vi.unstubAllGlobals();
  });

  it('không lấy được URL → thông báo + Thử lại', async () => {
    const io = stubObserver();
    const getUrl = vi.fn().mockRejectedValueOnce({ kind: 'offline' }).mockResolvedValue({ url: 'https://gw/b', expiresAt: new Date(Date.now() + 300000).toISOString() });
    render(<AttachmentView getAttachmentUrl={getUrl} attachment={IMG} />);
    await io.see();
    fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByRole('img')).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('tin thoại: nút Phát có tên, thời lượng 1:05, sóng âm là trang trí', async () => {
    const io = stubObserver();
    const getUrl = vi.fn(async () => ({ url: 'https://gw/v', expiresAt: new Date(Date.now() + 300000).toISOString() }));
    const { container } = render(<AttachmentView getAttachmentUrl={getUrl} attachment={VOICE} />);
    await io.see();
    expect(await screen.findByRole('button', { name: 'Phát tin thoại' })).toBeTruthy();
    expect(screen.getByText('1:05')).toBeTruthy();
    expect(container.querySelector('[data-waveform]')?.getAttribute('aria-hidden')).toBe('true');
    const violations = (await axe.run(container, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'], rules: { 'color-contrast': { enabled: false } } })).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(violations.map((v) => v.id)).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('tiếng Anh', async () => {
    const io = stubObserver();
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    render(<AttachmentView getAttachmentUrl={async () => ({ url: 'https://gw/v', expiresAt: new Date(Date.now() + 300000).toISOString() })} attachment={VOICE} />);
    await io.see();
    expect(await screen.findByRole('button', { name: 'Play voice message' })).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('chạm ảnh mở hộp xem toàn màn hình; nút Đóng ≥ 44px, Escape và bấm nền đều đóng', async () => {
    const io = stubObserver();
    try {
      const getUrl = vi.fn(async () => ({ url: 'https://gw/blob?sig=1', expiresAt: new Date(Date.now() + 300000).toISOString() }));
      render(<AttachmentView getAttachmentUrl={getUrl} attachment={IMG} />);
      await io.see();
      const thumbBtn = await screen.findByRole('button', { name: 'Ảnh đã gửi' });
      expect(screen.queryByRole('dialog')).toBeNull();

      // Mở hộp xem
      thumbBtn.focus();
      fireEvent.click(thumbBtn);
      const dialog = screen.getByRole('dialog', { name: 'Ảnh đã gửi' });
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(dialog.style.backgroundColor).toBe('rgba(0, 0, 0, 0.92)');

      const closeBtn = within(dialog).getByRole('button', { name: 'Đóng' });
      expect(parseInt(closeBtn.style.minWidth, 10)).toBeGreaterThanOrEqual(44);
      expect(parseInt(closeBtn.style.minHeight, 10)).toBeGreaterThanOrEqual(44);
      expect(document.activeElement).toBe(closeBtn);
      expect(document.body.style.overflow).toBe('hidden');

      const fullImg = within(dialog).getByRole('img', { name: 'Ảnh đã gửi' }) as HTMLImageElement;
      expect(fullImg.src).toBe('https://gw/blob?sig=1');
      expect(fullImg.style.objectFit).toBe('contain');

      const violations = (
        await axe.run(dialog, {
          runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'],
          rules: { 'color-contrast': { enabled: false } }
        })
      ).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(violations.map((v) => v.id)).toEqual([]);

      // Bấm vào chính ảnh không đóng
      fireEvent.click(fullImg);
      expect(screen.getByRole('dialog')).toBeTruthy();

      // Nhấn Escape đóng và trả focus về nút ảnh
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(thumbBtn);
      expect(document.body.style.overflow).toBe('');

      // Bấm nền tối đóng
      fireEvent.click(thumbBtn);
      fireEvent.click(screen.getByRole('dialog'));
      expect(screen.queryByRole('dialog')).toBeNull();

      // Bấm nút Đóng đóng
      fireEvent.click(thumbBtn);
      fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('hộp xem ảnh cập nhật URL ký khi làm mới và tự đóng khi ảnh lỗi hết lượt thử lại', async () => {
    const io = stubObserver();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let n = 0;
      const getUrl = vi.fn(async () => ({ url: `https://gw/blob?sig=${++n}`, expiresAt: new Date(Date.now() + 300000).toISOString() }));
      render(<AttachmentView getAttachmentUrl={getUrl} attachment={IMG} />);
      await io.see();
      const thumbImg = await screen.findByRole('img', { name: 'Ảnh đã gửi' });
      fireEvent.click(screen.getByRole('button', { name: 'Ảnh đã gửi' }));

      await act(async () => void (await vi.advanceTimersByTimeAsync(280_000)));
      await waitFor(() => expect(getUrl).toHaveBeenCalledTimes(2));
      const dialog = screen.getByRole('dialog', { name: 'Ảnh đã gửi' });
      expect((within(dialog).getByRole('img') as HTMLImageElement).src).toBe('https://gw/blob?sig=2');

      fireEvent.error(thumbImg);
      await waitFor(() => expect(getUrl).toHaveBeenCalledTimes(3));
      fireEvent.error(thumbImg);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await screen.findByRole('button', { name: 'Thử lại' })).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('hộp xem ảnh tiếng Anh hiển thị nhãn Close', async () => {
    const io = stubObserver();
    try {
      learnerStore.getState().setPreferences({ uiLanguage: 'en' });
      render(<AttachmentView getAttachmentUrl={async () => ({ url: 'https://gw/blob?sig=1', expiresAt: new Date(Date.now() + 300000).toISOString() })} attachment={IMG} />);
      await io.see();
      fireEvent.click(await screen.findByRole('button', { name: 'Sent photo' }));
      const dialog = screen.getByRole('dialog', { name: 'Sent photo' });
      expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
