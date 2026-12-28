import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';

const speak = vi.hoisted(() => vi.fn());
vi.mock('@vietlearning/native', () => ({ getDeviceSpeech: () => ({ speak }) }));
vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn() }));

import { ListenControls } from './listen';

const show = () => render(<ListenControls text="Xin chào" base={0.95} />);

beforeEach(() => {
  speak.mockReset().mockResolvedValue(undefined);
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(cleanup);

describe('ListenControls – báo đúng lỗi, không giả vờ đã đọc', () => {
  it('giữ hai nút cũ, chỉ hiện lời nhắc khi không phát được; thử lại thành công thì ẩn', async () => {
    speak.mockRejectedValueOnce(Object.assign(new Error('TTS unavailable'), { status: 503, code: 'tts_provider_not_configured' }));
    show();
    const normal = screen.getByRole('button', { name: 'Nghe' });
    const slow = screen.getByRole('button', { name: 'Nghe chậm' });
    expect(slow.textContent).toBe('0.75×');
    expect(screen.queryByRole('status')).toBeNull();

    fireEvent.click(normal);
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Chưa phát được âm thanh.');
    expect(status.textContent).toContain('Hãy kiểm tra giọng tiếng Việt trên thiết bị hoặc thử lại.');
    expect(speak).toHaveBeenCalledWith('Xin chào', { rate: 0.95 });

    await act(async () => { fireEvent.click(slow); });
    expect(screen.queryByRole('status')).toBeNull();
    expect(speak).toHaveBeenLastCalledWith('Xin chào', { rate: 0.95 * 0.75 });
  });

  it('lượt phát bị gián đoạn chủ động không hiện lỗi', async () => {
    speak.mockRejectedValueOnce(Object.assign(new Error('interrupted'), { code: 'interrupted' }));
    show();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Nghe' })); });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('lỗi đến muộn của lượt đã thay không phủ lên lượt mới thành công', async () => {
    let rejectOld!: (error: Error) => void;
    speak.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectOld = reject; }));
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Nghe' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Nghe chậm' })); });
    await act(async () => { rejectOld(new Error('late failure')); });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('thông báo tiếng Anh đúng ngôn ngữ giao diện, không thay hai nút', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    speak.mockRejectedValueOnce(new Error('no voice'));
    show();
    expect(screen.getByRole('button', { name: 'Listen slowly' }).textContent).toBe('0.75×');
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Could not play audio.');
    expect(status.textContent).toContain('Check Vietnamese voices on your device or try again.');
  });
});
