// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const openPreview = vi.fn();
vi.mock('@vietlearning/native', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vietlearning/native')>()),
  openPreview: (...a: unknown[]) => openPreview(...a)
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

  it.each([false, true])('máy cấp camera sau lúc đầu: đổi đúng sang trước, lật gương theo camera thực (dự phòng: %s)', async (fallback) => {
    const display = (mode: string) => async (video: HTMLVideoElement) => {
      const track = { getSettings: () => ({ facingMode: mode }) };
      Object.assign(video, { srcObject: { getVideoTracks: () => [track] } });
      return () => { video.srcObject = null; };
    };
    openPreview.mockImplementationOnce(display('environment'));
    if (fallback) openPreview.mockRejectedValueOnce(new CameraError('no-camera'));
    openPreview.mockImplementationOnce(display(fallback ? 'environment' : 'user'));
    const onCameraOff = vi.fn();
    render(<VideoCallView onVideo={vi.fn()} onCameraOff={onCameraOff} />);
    await act(async () => undefined);
    const video = screen.getByLabelText(/Hình camera của bạn|Your camera view/);
    const mirroredAtStart = video.classList.contains('-scale-x-100');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Đổi camera|Switch camera/ })));
    const expected = [['user', false], ['user', true]];
    if (fallback) expected.push(['environment', false]);
    expect(openPreview.mock.calls.map((args) => args.slice(1, 3))).toEqual(expected);
    expect(mirroredAtStart).toBe(false);
    expect(video.classList.contains('-scale-x-100')).toBe(!fallback);
    expect(onCameraOff).not.toHaveBeenCalled();
  });

  it('chờ mở xong mới cho đổi camera, kể cả khi đang quay lại camera cũ', async () => {
    const pending: Array<(stop: () => void) => void> = [];
    const wait = () => new Promise<() => void>((resolve) => pending.push(resolve));
    openPreview.mockImplementationOnce(wait).mockRejectedValueOnce(new CameraError('no-camera')).mockImplementationOnce(wait);
    render(<VideoCallView onVideo={vi.fn()} onCameraOff={vi.fn()} />);
    const flip = screen.getByRole('button', { name: /Đổi camera|Switch camera/ }) as HTMLButtonElement;
    expect(flip.disabled).toBe(true);
    fireEvent.click(flip);
    expect(openPreview).toHaveBeenCalledTimes(1);
    const close = vi.fn();
    await act(async () => pending[0](close));
    expect(flip.disabled).toBe(false);
    await act(async () => { fireEvent.click(flip); });
    expect(close).toHaveBeenCalledTimes(1);
    expect(flip.disabled).toBe(true);
    fireEvent.click(flip);
    expect(openPreview).toHaveBeenCalledTimes(3);
    await act(async () => pending[1](vi.fn()));
    expect(flip.disabled).toBe(false);
  });

  it('vẫn tắt được khi đang xin camera và bỏ qua kết quả đến muộn', async () => {
    let finish!: (stop: () => void) => void;
    openPreview.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const onCameraOff = vi.fn();
    const onVideo = vi.fn();
    render(<VideoCallView onVideo={onVideo} onCameraOff={onCameraOff} />);
    fireEvent.click(screen.getByRole('button', { name: /Tắt camera|Turn camera off/ }));
    expect(onCameraOff).toHaveBeenCalledWith('user');
    expect(openPreview.mock.calls[0][3]?.aborted).toBe(true);
    const close = vi.fn();
    await act(async () => finish(close));
    expect(close).toHaveBeenCalledTimes(1);
    expect(onVideo).not.toHaveBeenCalledWith(expect.any(HTMLVideoElement));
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
