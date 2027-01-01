import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AdminClient } from '@vietlearning/api-client/admin';
import type { AdminSettings } from '@vietlearning/contracts/api';
import { I18nProvider, useI18n } from '../i18n.js';
import { SettingsPage } from './SettingsPage.js';

afterEach(cleanup);

function makeSettings(appVersions: AdminSettings['appVersions']): AdminSettings {
  const ceilings: AdminSettings['ceilings'] = {
    chat: true, liveCall: true, privateEvents: false, friendChallenges: true, diligence: true, push: false,
    tutor: true, stt: true, tts: false, vision: true, aiImport: false, privateEventSharing: false,
    GLOBAL_MAX_TURNS_PER_DAY: 1000, GLOBAL_MAX_LLM_TOKENS_PER_DAY: 500000, GLOBAL_MAX_STT_SECONDS_PER_DAY: 3600,
    GLOBAL_MAX_VISION_PER_DAY: 500, GLOBAL_MAX_LIVE_SECONDS_PER_DAY: 1800, LIVE_MAX_CALL_SECONDS: 300, LIVE_MAX_SECONDS_PER_DAY: 0
  };
  return { ceilings, effective: ceilings, overrides: {}, appVersions };
}

const baseChannels = {
  web: { latestBuild: 10, latestVersion: '1.2.0', minBuild: 2, notes: null },
  play: { latestBuild: 0, latestVersion: '0.0.0', minBuild: 0, notes: null },
  apk: { latestBuild: 5, latestVersion: '1.0.5', minBuild: 1, notes: null }
};

function Toggle() {
  const { toggle } = useI18n();
  return <button type="button" onClick={toggle}>đổi</button>;
}

function renderSettings(settings: AdminSettings, updateSettings = vi.fn(async () => settings)) {
  const client = {
    settings: vi.fn(async () => settings),
    updateSettings
  } as unknown as AdminClient;
  render(
    <I18nProvider initial="vi">
      <Toggle />
      <SettingsPage client={client} section="maintenance" />
    </I18nProvider>
  );
  return { updateSettings };
}

describe('SettingsPage — kênh App React Native (rn)', () => {
  it('chưa cấu hình rn trong app-versions.json: hiện chưa cấu hình, khóa ô nhập, không làm vỡ trang', async () => {
    renderSettings(makeSettings({ file: baseChannels, effective: baseChannels, overrides: {} }));

    const rnGroup = await screen.findByRole('group', { name: 'App React Native' });
    expect(within(rnGroup).getByText(/chưa được cấu hình trong tệp phát hành/i)).toBeTruthy();
    expect((within(rnGroup).getByLabelText('Bản tối thiểu (App React Native)') as HTMLInputElement).disabled).toBe(true);
    expect((within(rnGroup).getByLabelText('Ghi chú tiếng Việt (App React Native)') as HTMLTextAreaElement).disabled).toBe(true);
    expect((within(rnGroup).getByLabelText('Ghi chú tiếng Anh (App React Native)') as HTMLTextAreaElement).disabled).toBe(true);
    // Kênh apk vẫn hoạt động bình thường
    expect((screen.getByLabelText('Bản tối thiểu (APK)') as HTMLInputElement).disabled).toBe(false);
  });

  it('có overrides.rn cũ khi tệp tạm bỏ rn: không lỗi và cho xóa ghi đè về trống', async () => {
    const stale = makeSettings({
      file: baseChannels,
      effective: baseChannels,
      overrides: { rn: { minBuild: 1001500, notes: { vi: 'Ghi chú cũ', en: 'Old note' } } }
    });
    const { updateSettings } = renderSettings(stale);

    const rnGroup = await screen.findByRole('group', { name: 'App React Native' });
    const minInput = within(rnGroup).getByLabelText('Bản tối thiểu (App React Native)') as HTMLInputElement;
    expect(minInput.disabled).toBe(false);
    expect(minInput.value).toBe('1001500');

    // Nhập số khác vẫn bị chặn vì chưa có cấu hình tệp
    fireEvent.change(minInput, { target: { value: '1001600' } });
    expect((screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement).disabled).toBe(true);

    // Xóa cả minBuild lẫn ghi chú cũ -> gửi null
    fireEvent.change(minInput, { target: { value: '' } });
    fireEvent.click(within(rnGroup).getByRole('button', { name: 'Dùng ghi chú mặc định' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu 2 thay đổi' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận lưu' }));

    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith({
      appVersions: { rn: { minBuild: null, notes: null } }
    }));
  });

  it('đã cấu hình rn: kiểm khoảng, bắt đủ ghi chú vi/en, cảnh báo trong hộp xác nhận, gửi đúng PUT và đổi nhãn tiếng Anh', async () => {
    const channels = {
      ...baseChannels,
      rn: { latestBuild: 1002000, latestVersion: '1.2.0', minBuild: 1001000, notes: { vi: 'Bản gốc', en: 'Base note' } }
    };
    const { updateSettings } = renderSettings(makeSettings({ file: channels, effective: channels, overrides: {} }));

    const rnGroup = await screen.findByRole('group', { name: 'App React Native' });
    const minInput = within(rnGroup).getByLabelText('Bản tối thiểu (App React Native)');
    const saveBtn = screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement;

    fireEvent.change(minInput, { target: { value: '1000999' } });
    expect(within(rnGroup).getByText(/1\.001\.000 đến 1\.002\.000/)).toBeTruthy();
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(minInput, { target: { value: '1002001' } });
    expect(within(rnGroup).getByText(/1\.001\.000 đến 1\.002\.000/)).toBeTruthy();
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(minInput, { target: { value: '1001500' } });
    expect(within(rnGroup).getByText(/Sẽ ép cập nhật ngay lập tức/)).toBeTruthy();

    fireEvent.change(within(rnGroup).getByLabelText('Ghi chú tiếng Việt (App React Native)'), { target: { value: 'Cập nhật ngay' } });
    expect(saveBtn.disabled).toBe(true);
    fireEvent.change(within(rnGroup).getByLabelText('Ghi chú tiếng Anh (App React Native)'), { target: { value: 'Update now' } });
    expect(saveBtn.disabled).toBe(false);

    fireEvent.click(saveBtn);
    const dialog = screen.getByRole('dialog', { name: 'Xác nhận thay đổi?' });
    expect(within(dialog).getByRole('note').textContent).toContain('App React Native');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận lưu' }));

    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith({
      appVersions: { rn: { minBuild: 1001500, notes: { vi: 'Cập nhật ngay', en: 'Update now' } } }
    }));

    fireEvent.click(screen.getByRole('button', { name: 'đổi' }));
    expect(await screen.findByRole('group', { name: 'React Native app' })).toBeTruthy();
  });
});
