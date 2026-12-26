import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';

const gateway = vi.hoisted(() => ({ request: vi.fn(() => new Promise(() => undefined)) }));
let mediaDevicesDescriptor: PropertyDescriptor | undefined;

vi.mock('@vietlearning/api-client', () => ({ request: gateway.request, describeGatewayError: vi.fn() }));
vi.mock('@vietlearning/native', () => ({
  canOpenAppSettings: () => false,
  openAppSettings: vi.fn(),
  getDeviceSpeech: () => ({ speak: vi.fn() }),
  fileToJpegBase64: vi.fn(async () => ({ base64: 'x', previewUrl: 'blob:p' })),
  toJpegBase64: vi.fn(),
}));

import { CameraScreen } from './CameraScreen';

beforeAll(async () => { await import('@vietlearning/contracts/api/endpoints'); });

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
