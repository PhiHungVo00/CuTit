import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';

const gateway = vi.hoisted(() => ({ request: vi.fn(() => new Promise(() => undefined)) }));
let mediaDevicesDescriptor: PropertyDescriptor | undefined;

vi.mock('@vietlearning/api-client', async (orig) => ({ ...(await orig<typeof import('@vietlearning/api-client')>()), request: gateway.request }));
vi.mock('@vietlearning/native', () => ({
  canOpenAppSettings: () => false,
  openAppSettings: vi.fn(),
  getDeviceSpeech: () => ({ speak: vi.fn() }),
  fileToJpegBase64: vi.fn(async () => ({ base64: 'x', previewUrl: 'blob:p' })),
  toJpegBase64: vi.fn(),
}));

import { CameraScreen } from './CameraScreen';

// Nạp trước đúng hai phụ thuộc động của Camera. Dùng bộ mô tả lỗi thật qua partial mock,
// không để thời gian khởi tạo module của runner quyết định ca kiểm trạng thái Camera.
beforeAll(async () => { await Promise.all([import('@vietlearning/contracts/api/endpoints'), import('@vietlearning/api-client')]); });

beforeEach(() => {
  mediaDevicesDescriptor = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  learnerStore.getState().giveConsent('camera');
});
afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
  gateway.request.mockReset().mockImplementation(() => new Promise(() => undefined));
  if (mediaDevicesDescriptor) Object.defineProperty(navigator, 'mediaDevices', mediaDevicesDescriptor);
  else Reflect.deleteProperty(navigator, 'mediaDevices');
});

describe('Camera: Cu Tít suy nghĩ khi chờ phân tích', () => {
  it('đang phân tích ảnh ⇒ CuTit mood "suy-nghi"', async () => {
    const { container } = render(
      <MemoryRouter>
        <CameraScreen />
      </MemoryRouter>
    );
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['a'], 'a.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(screen.getByRole('status')).toBeTruthy());
    const imgs = screen.getAllByRole('img') as HTMLImageElement[];
    expect(imgs.some((i) => i.src.includes('cutit-suy-nghi'))).toBe(true);
  });

  it('announces while opening the camera without changing the permission flow', () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn(() => new Promise(() => undefined)) }
    });
    render(
      <MemoryRouter>
        <CameraScreen />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mở camera' }));
    expect(screen.getByRole('status').textContent).toBe('Đang mở camera…');
  });

  it('offers a retry hint when Vision returns no labels', async () => {
    gateway.request.mockResolvedValue({ items: [], mock: false });
    const { container } = render(
      <MemoryRouter>
        <CameraScreen />
      </MemoryRouter>
    );
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['a'], 'a.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByText('Hãy thử chụp một đồ vật đơn lẻ ở nơi đủ sáng, hoặc chọn ảnh khác.')).toBeTruthy();
  });

  it.each([true, false])('chỉ kết quả nhận diện thật được lưu ôn, mock=%s', async (mock) => {
    gateway.request.mockResolvedValue({ items: [{ vi: 'quả táo', en: 'apple' }], mock });
    const { container } = render(<MemoryRouter><CameraScreen /></MemoryRouter>);
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['a'], 'a.jpg', { type: 'image/jpeg' })] } });
    if (mock) {
      expect((await screen.findByRole('alert')).textContent).toContain('Tính năng AI đang tạm ngưng. Vui lòng thử lại sau.');
      expect(screen.queryByText('quả táo')).toBeNull();
      expect(screen.queryByRole('button', { name: '+ Lưu ôn' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Chụp ảnh khác' })).toBeTruthy();
      expect(screen.getByRole('img', { name: 'Ảnh vừa chụp' })).toBeTruthy();
      expect(learnerStore.getState().srs['vision:quả táo']).toBeUndefined();
      // Cùng phiên thử lại với nguồn thật: chỉ nhãn thật xuất hiện rồi được lưu.
      gateway.request.mockResolvedValue({ items: [{ vi: 'quả táo', en: 'apple' }], mock: false });
      fireEvent.change(input, { target: { files: [new File(['b'], 'b.jpg', { type: 'image/jpeg' })] } });
    }
    fireEvent.click(await screen.findByRole('button', { name: '+ Lưu ôn' }));
    expect(learnerStore.getState().srs['vision:quả táo']).toMatchObject({ front: 'quả táo', back: 'apple', source: 'vision' });
  });

  it('shows the no-label retry hint in English', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    gateway.request.mockResolvedValue({ items: [], mock: false });
    const { container } = render(
      <MemoryRouter>
        <CameraScreen />
      </MemoryRouter>
    );
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['a'], 'a.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByText('Try photographing one object in good light, or choose another photo.')).toBeTruthy();
  });
});
