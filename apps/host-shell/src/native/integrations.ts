import { registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';

/** Plugin nội bộ (android/.../SystemBarsPlugin.java): màu dải status/navigation bar theo giao diện */
interface SystemBarsPlugin {
  setTheme(opts: { dark: boolean; color?: string }): Promise<void>;
}


const systemBars = registerPlugin<SystemBarsPlugin>('SystemBars');
export function setTheme(theme: 'dark' | 'light'): Promise<void> {
  return systemBars.setTheme({ dark: theme === 'dark', color: theme === 'dark' ? '#1F1710' : '#FBF3E4' });
}

export async function attachNative(navigateBack: () => void): Promise<void> {
  // Nút Back cứng của Android: đóng bảng đang mở; không có bảng thì lùi trong lịch sử; ở trang chủ thì thoát app.
  // Một màn hình (vd. drawer đang mở) có thể chặn bằng cách gọi event.preventDefault()
  // trên sự kiện 'app:back' trước khi Shell xử lý.
  App.addListener('backButton', ({ canGoBack }) => {
    const evt = new Event('app:back', { cancelable: true });
    if (!window.dispatchEvent(evt)) return;
    // Bảng mở sau cùng giữ focus; xử lý như phím Esc (bảng tự chặn 'cancel' thì vẫn mở)
    const dialog = document.activeElement?.closest<HTMLDialogElement>('dialog[open]') ?? [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].pop();
    if (dialog) {
      if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
      return;
    }
    if (canGoBack && window.location.pathname !== '/') navigateBack();
    else App.exitApp();
  });

  // Màu thanh hệ thống do ThemeProvider gọi applySystemBars() theo giao diện hiện tại
  // React đã vẽ khung đầu tiên => ẩn splash
  await SplashScreen.hide({ fadeOutDuration: 150 });
}
