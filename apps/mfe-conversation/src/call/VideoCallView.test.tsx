// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const openPreview = vi.fn();
vi.mock('@vietlearning/native', () => ({
  openPreview: (...a: unknown[]) => openPreview(...a),
  CameraError: class CameraError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
}));

import { CameraError } from '@vietlearning/native';
import { VideoCallView } from './VideoCallView';

afterEach(() => {
  cleanup();
  openPreview.mockReset();
});

describe('VideoCallView', () => {
  it('mở camera trước (user) vào thẻ video, báo sẵn sàng với phần tử video', async () => {
    const stop = vi.fn();
    openPreview.mockResolvedValue(stop);
    const onVideo = vi.fn();
    const { unmount } = render(<VideoCallView onVideo={onVideo} onCameraOff={vi.fn()} />);
    await act(async () => undefined);
    expect(openPreview).toHaveBeenCalledTimes(1);
    expect(openPreview.mock.calls[0][1]).toBe('user');
    expect(onVideo).toHaveBeenCalledWith(expect.any(HTMLVideoElement));
    unmount();
    expect(stop).toHaveBeenCalled(); // tắt đèn camera khi rời màn
  });

  it('bấm Đổi camera ⇒ tắt camera trước rồi mở camera sau; bấm lại về camera trước (lỗi #4 điện thoại thật)', async () => {
    const stops = [vi.fn(), vi.fn(), vi.fn()];
    stops.forEach((s) => openPreview.mockResolvedValueOnce(s));
    const onVideo = vi.fn();
    render(<VideoCallView onVideo={onVideo} onCameraOff={vi.fn()} />);
    await act(async () => undefined);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Đổi camera|Switch camera/ })));
    expect(stops[0]).toHaveBeenCalled();
    expect(openPreview.mock.calls[1][1]).toBe('environment');
    expect(openPreview.mock.calls[0][2]).toBe(false); // mở lần đầu chỉ "ưu tiên" camera trước
    expect(openPreview.mock.calls[1][2]).toBe(true); // đổi camera đòi đúng camera kia: máy một camera báo lỗi thay vì giả vờ đổi
    expect(screen.getByLabelText(/Hình camera của bạn|Your camera view/).className).not.toContain('-scale-x-100'); // camera sau không lật gương
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Đổi camera|Switch camera/ })));
    expect(stops[1]).toHaveBeenCalled();
    expect(openPreview.mock.calls[2][1]).toBe('user');
    expect(onVideo).toHaveBeenLastCalledWith(expect.any(HTMLVideoElement));
  });

  it('quyền bị từ chối ⇒ onCameraOff("permission-denied"), không ném lỗi', async () => {
    openPreview.mockRejectedValue(new CameraError('permission-denied'));
    const onCameraOff = vi.fn();
    render(<VideoCallView onVideo={vi.fn()} onCameraOff={onCameraOff} />);
    await act(async () => undefined);
    expect(onCameraOff).toHaveBeenCalledWith('permission-denied');
  });

  it('lỗi khác ⇒ onCameraOff("failed")', async () => {
    openPreview.mockRejectedValue(new Error('boom'));
    const onCameraOff = vi.fn();
    render(<VideoCallView onVideo={vi.fn()} onCameraOff={onCameraOff} />);
    await act(async () => undefined);
    expect(onCameraOff).toHaveBeenCalledWith('failed');
  });

  it('người dùng bấm tắt camera ⇒ đóng stream và báo "user"', async () => {
    const stop = vi.fn();
    openPreview.mockResolvedValue(stop);
    const onCameraOff = vi.fn();
    render(<VideoCallView onVideo={vi.fn()} onCameraOff={onCameraOff} />);
    await act(async () => undefined);
    await act(async () => screen.getByRole('button', { name: /Tắt camera|Turn camera off/ }).click());
    expect(stop).toHaveBeenCalled();
    expect(onCameraOff).toHaveBeenCalledWith('user');
  });

  it('nút tắt có nhãn theo ngôn ngữ (không rỗng)', async () => {
    openPreview.mockResolvedValue(vi.fn());
    render(<VideoCallView onVideo={vi.fn()} onCameraOff={vi.fn()} />);
    await act(async () => undefined);
    for (const b of screen.getAllByRole('button')) expect(b.getAttribute('aria-label') || b.textContent).toBeTruthy();
  });
});
