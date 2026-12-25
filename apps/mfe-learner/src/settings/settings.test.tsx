import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DEFAULT_DEVICE_SETTINGS, deviceSettingsStore, learnerStore, setDeviceSettings } from '@vietlearning/state';
import { SettingsGroup, SettingsIndex, type SettingsGroupId } from '../index';
// Nạp sẵn chunk mà TaiKhoan lazy(): nếu không, lần import đầu (Vite biến đổi mã theo yêu cầu, máy bận có thể hơn 1 giây)
// bị tính vào thời gian chờ findBy* và test đỏ chập chờn. Import tĩnh dời phần đó sang pha nạp tệp test, không có hạn giờ.
import '../account/AccountGroup';

// Màn Cài đặt chỉ ghi deviceSettings; host-shell mới điều khiển nhạc. Gọi music trực tiếp là lỗi.
vi.mock('@vietlearning/shared/audio', async (orig) => {
  const real = await orig<typeof import('@vietlearning/shared/audio')>();
  const forbidden = () => {
    throw new Error('MFE không được gọi music trực tiếp');
  };
  return { ...real, music: new Proxy({}, { get: () => forbidden }) };
});

const group = (id: SettingsGroupId) =>
  render(
    <MemoryRouter>
      <SettingsGroup id={id} />
    </MemoryRouter>
  );

beforeEach(() => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  setDeviceSettings({ ...DEFAULT_DEVICE_SETTINGS });
});
afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
});

describe('SettingsIndex', () => {
  it('có đủ 7 nhóm theo thứ tự', () => {
    render(
      <MemoryRouter>
        <SettingsIndex />
      </MemoryRouter>
    );
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs.filter((h) => h?.startsWith('/cai-dat/'))).toEqual(['giao-dien', 'ngon-ngu', 'hoc', 'am-thanh', 'chuyen-dong', 'quyen-rieng-tu', 'tai-khoan'].map((g) => `/cai-dat/${g}`));
  });

  it('extraRow render cuối danh sách, sau hàng Hướng dẫn', () => {
    render(
      <MemoryRouter>
        <SettingsIndex extraRow={<button type="button">Kiểm tra cập nhật</button>} />
      </MemoryRouter>
    );
    const items = Array.from(screen.getByRole('group').children);
    expect(items.at(-2)?.getAttribute('href')).toBe('/huong-dan');
    expect(items.at(-1)?.textContent).toBe('Kiểm tra cập nhật');
  });
});

describe('SettingsGroup', () => {
  it.each(['vi', 'en'] as const)('chỉ có một tiêu đề nhóm, có nhãn vùng và đường quay lại (%s)', (uiLanguage) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    group('giao-dien');
    const name = uiLanguage === 'vi' ? 'Giao diện' : 'Appearance';
    expect(screen.getByRole('heading', { name }).tagName).toBe('H1');
    expect(screen.getByRole('region', { name })).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('href')).toBe('/cai-dat');
  });

  it('Âm thanh: tắt Nhạc nền ⇒ deviceSettings.music === false', () => {
    group('am-thanh');
    fireEvent.click(screen.getByRole('switch', { name: 'Nhạc nền' }));
    expect(deviceSettingsStore.getState().music).toBe(false);
  });

  it('Âm thanh: chọn bài “Trâu về” ⇒ musicTrack === trau-ve', () => {
    group('am-thanh');
    fireEvent.click(screen.getByRole('radio', { name: 'Trâu về' }));
    expect(deviceSettingsStore.getState().musicTrack).toBe('trau-ve');
  });

  it('Giao diện: chọn tối ⇒ theme === dark; Chuyển động: bật giảm chuyển động', () => {
    group('giao-dien');
    fireEvent.click(screen.getByRole('radio', { name: 'Tối' }));
    expect(deviceSettingsStore.getState().theme).toBe('dark');
    cleanup();
    group('chuyen-dong');
    fireEvent.click(screen.getByRole('switch', { name: 'Giảm chuyển động' }));
    expect(deviceSettingsStore.getState().reducedMotion).toBe(true);
  });

  it('Ngôn ngữ: chọn English ghi preferences.uiLanguage', () => {
    group('ngon-ngu');
    fireEvent.click(screen.getByRole('radio', { name: 'English' }));
    expect(learnerStore.getState().preferences.uiLanguage).toBe('en');
  });

  it('Học: đổi phương ngữ ghi cả preferences.dialect và profile.dialect', () => {
    group('hoc');
    fireEvent.click(screen.getByRole('radio', { name: 'Miền Nam' }));
    expect(learnerStore.getState().preferences.dialect).toBe('south');
    expect(learnerStore.getState().profile.dialect).toBe('south');
  });

  it('Học: tắt Bài nghe / Bài nói ghi vào cài đặt theo máy (như Duolingo)', () => {
    setDeviceSettings({ listeningExercises: true, speakingExercises: true });
    group('hoc');
    fireEvent.click(screen.getByRole('switch', { name: /^Bài nghe/ }));
    fireEvent.click(screen.getByRole('switch', { name: /^Bài nói/ }));
    expect(deviceSettingsStore.getState()).toMatchObject({ listeningExercises: false, speakingExercises: false });
    setDeviceSettings({ listeningExercises: true, speakingExercises: true });
  });

  it.each([['vi', 'Giọng nói', 'Ảnh ở Camera từ vựng'], ['en', 'Voice', 'Camera vocabulary photos']] as const)(
    'Quyền riêng tư: nhãn công tắc không lặp biểu tượng (%s)', (uiLanguage, mic, camera) => {
      learnerStore.getState().setPreferences({ uiLanguage });
      group('quyen-rieng-tu');
      const icons = [mic, camera].map((name) => {
        const input = screen.getByRole('switch', { name: new RegExp('^' + name) });
        const label = input.closest('label')!;
        expect(label.querySelectorAll('svg')).toHaveLength(1);
        expect(label.textContent).not.toMatch(/[🎤📷]/u);
        return label.querySelector('svg')!;
      });
      expect(icons[0].querySelector('use')?.getAttribute('href')).toBe('#cu-mic');
      expect(icons[1].querySelector('use')?.getAttribute('href')).toBe('#cu-camera');
    }
  );

  it.each([
    ['vi', 'Giọng nói, tin nhắn trò chuyện với Cu Tít và ảnh chụp ở Camera từ vựng được gửi qua máy chủ Bé Cu Tít tới Google Gemini (hoặc Groq khi Google bận). Máy chủ Bé Cu Tít không lưu những nội dung này. Ứng dụng dùng gói miễn phí nên Google có thể dùng nội dung bạn gửi để cải thiện sản phẩm và người của Google có thể xem hoặc nghe lại.'],
    ['en', 'Voice recordings, chat messages with Cu Tít and photos taken in Camera vocabulary go through the Bé Cu Tít server to Google Gemini (or Groq when Google is busy). The Bé Cu Tít server does not store this content. The app uses Google’s free plan, so Google may use the content you send to improve its products, and human reviewers may view or listen to it.'],
  ] as const)('Quyền riêng tư: hiện thông báo xử lý nội dung AI (%s)', (uiLanguage, disclosure) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    group('quyen-rieng-tu');
    expect(screen.getByText(disclosure)).toBeTruthy();
  });

  it('Quyền riêng tư: tắt công tắc giọng nói ⇒ rút đồng ý micro, camera giữ nguyên', () => {
    learnerStore.setState({ consents: { voice: true, camera: true } });
    group('quyen-rieng-tu');
    fireEvent.click(screen.getByRole('switch', { name: /Giọng nói/ }));
    expect(learnerStore.getState().consents.voice).toBeUndefined();
    expect(learnerStore.getState().consents.camera).toBeDefined();
  });

  it('Quyền riêng tư: chỉ hiện quyền gọi trực tiếp đã từng cấp, rút giọng nói rút luôn hình', () => {
    group('quyen-rieng-tu');
    expect(screen.queryByRole('switch', { name: /gọi trực tiếp/i })).toBeNull();
    act(() => learnerStore.getState().giveConsent('live'));
    expect(screen.getAllByRole('switch', { name: /gọi trực tiếp/i })).toHaveLength(1);
    act(() => learnerStore.getState().giveConsent('liveVideo'));
    fireEvent.click(screen.getByRole('switch', { name: /Giọng nói khi gọi trực tiếp/ }));
    expect(learnerStore.getState().consents).toMatchObject({ live: false, liveVideo: false });
    const switches = screen.getAllByRole('switch', { name: /gọi trực tiếp/i });
    expect(switches).toHaveLength(2);
    expect(switches.every((item) => (item as HTMLInputElement).disabled)).toBe(true);
  });

  it('Tài khoản: giữ phần khôi phục và xóa tài khoản (AccountSection)', async () => {
    group('tai-khoan');
    expect(await screen.findByRole('button', { name: /Xóa tài khoản và dữ liệu/ })).toBeTruthy();
    expect(screen.getByText('Dùng tài khoản từ máy khác')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Tài khoản' }).tagName).toBe('H1');
    expect(screen.getByRole('region', { name: 'Đăng nhập / Tạo tài khoản' })).toBeTruthy();
  });

  it('chuỗi có bản tiếng Anh', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    group('am-thanh');
    expect(screen.getByRole('switch', { name: 'Background music' })).toBeTruthy();
  });
});
