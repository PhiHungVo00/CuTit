import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { defineMessages } from '@vietlearning/state';
import { canOpenAppSettings, openAppSettings } from '@vietlearning/native';
import type { createPushConsent } from '../../native/pushConsent';

const { useT } = defineMessages(
  {
    title: 'Tin tức từ Bé Cu Tít',
    off: 'Nhận thông báo chung về cập nhật và sự kiện học? Mặc định tắt, tách riêng khỏi nhắc học và tin nhắn bạn bè. Có thể tắt bất kỳ lúc nào.',
    on: 'Đang bật trên thiết bị này. Đăng xuất sẽ tự tắt.',
    connecting: 'Đang kết nối dịch vụ thông báo…',
    denied: 'Máy đang chặn thông báo. Mở Cài đặt để cho phép rồi quay lại chọn Bật.',
    unavailable: 'Chưa thể bật thông báo lúc này (cần tài khoản đã đăng nhập và thiết bị hỗ trợ).',
    pending: 'Đã tắt trên máy. Sẽ xóa đăng ký khi có mạng.',
    settings: 'Mở Cài đặt',
    enable: 'Bật thông báo',
    disable: 'Tắt thông báo',
    retry: 'Thử lại',
    cancel: 'Hủy'
  },
  {
    title: 'Updates from Bé Cu Tít',
    off: 'Get occasional updates about new features and learning events? Off by default, separate from study reminders and friend messages. Turn off anytime.',
    on: 'On for this device. Turns off automatically on sign-out.',
    connecting: 'Connecting to notifications…',
    denied: 'Device notifications are blocked. Allow notifications in Settings, then come back and tap Turn on.',
    unavailable: 'Notifications are currently unavailable (requires a signed-in account and a supported device).',
    pending: 'Off on this device. We’ll remove the registration when online.',
    settings: 'Open Settings',
    enable: 'Turn on',
    disable: 'Turn off',
    retry: 'Try again',
    cancel: 'Cancel'
  }
);

const flatBox = {
  margin: '4px 0 4px',
  padding: '14px 0 6px',
  borderTop: '1px solid var(--shell-border)',
  color: 'var(--shell-text)'
} as const;
const box = {
  margin: '8px 0 12px',
  padding: '14px 16px',
  borderRadius: 14,
  background: 'var(--shell-surface)',
  border: '1px solid var(--shell-border)',
  color: 'var(--shell-text)',
  boxShadow: '0 2px 0 var(--shell-border)'
} as const;
const btn = {
  minHeight: 44,
  padding: '0 14px',
  borderRadius: 10,
  border: '1px solid currentColor',
  background: 'transparent',
  color: 'inherit',
  fontWeight: 700,
  cursor: 'pointer'
} as const;
const btnPrimary = {
  ...btn,
  background: 'var(--shell-accent)',
  borderColor: 'transparent',
  color: 'var(--shell-accent-ink)'
} as const;

type Controller = ReturnType<typeof createPushConsent>;

export function AnnouncementPrompt({ control, flat = false }: { control: Controller; flat?: boolean }) {
  const t = useT();
  const state = useSyncExternalStore(control.subscribe, control.state);
  const on = control.active();
  return (
    <section aria-label={t('title')} style={flat ? flatBox : box}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <strong>{t('title')}</strong>
      </div>
      <p role="status" style={{ margin: '6px 0 12px', fontSize: 15, lineHeight: 1.4 }}>{t(state)}</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {on || state === 'connecting' ? (
          <button type="button" style={btn} onClick={() => void control.disable()}>
            {t(state === 'connecting' ? 'cancel' : 'disable')}
          </button>
        ) : state === 'pending' ? (
          <button type="button" style={btn} onClick={() => void control.refresh()}>{t('retry')}</button>
        ) : (
          <>
            {state === 'denied' && canOpenAppSettings() && (
              <button type="button" style={btnPrimary} onClick={() => void openAppSettings()}>{t('settings')}</button>
            )}
            <button type="button" style={state === 'off' ? btnPrimary : btn} onClick={() => void control.enable()}>
              {t(state === 'unavailable' ? 'retry' : 'enable')}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

export function mountAnnouncementPrompt(host: HTMLElement, control: Controller): () => void {
  const root = createRoot(host);
  root.render(<AnnouncementPrompt control={control} flat={host.dataset.announcementPush === 'toggle'} />);
  return () => root.unmount();
}
