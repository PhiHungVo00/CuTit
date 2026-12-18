import { useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { defineMessages } from '@vietlearning/state';
import { canOpenAppSettings, openAppSettings } from '@vietlearning/native';
import type { createPushConsent } from '../../native/pushConsent';

const { useT } = defineMessages(
  {
    title: 'Tin nhắn và cuộc gọi',
    off: 'Nhận thông báo khi đóng app? Máy sẽ gửi mã nhận thông báo cho Bé Cu Tít và dùng Firebase để chuyển tin. Không ảnh hưởng nhắc học.',
    on: 'Đang bật trên máy này.',
    connecting: 'Đang kết nối dịch vụ thông báo…',
    denied: 'Máy đang chặn thông báo. Mở Cài đặt, cho phép rồi quay lại đây và chọn Bật.',
    unavailable: 'Chưa kết nối được thông báo. Bạn vẫn nhắn tin và gọi khi mở app.',
    pending: 'Đã tắt trên máy. Sẽ xóa đăng ký khi có mạng.',
    settings: 'Mở Cài đặt',
    later: 'Để sau',
    retry: 'Thử lại',
    edit: 'Tùy chọn',
    enable: 'Bật thông báo',
    disable: 'Tắt thông báo',
    cancel: 'Hủy'
  },
  {
    title: 'Messages and calls',
    off: 'Get alerts while the app is closed? Your device will share a notification token with Bé Cu Tít and use Firebase for delivery. Study reminders are separate.',
    on: 'On for this device.',
    connecting: 'Connecting to notifications…',
    denied: 'Device notifications are blocked. Allow notifications in Settings, then come back and tap Turn on.',
    unavailable: 'Notifications are unavailable. Messages and calls still work while the app is open.',
    pending: 'Off on this device. We’ll remove the registration when online.',
    settings: 'Open Settings',
    later: 'Not now',
    retry: 'Try again',
    edit: 'Options',
    enable: 'Turn on',
    disable: 'Turn off',
    cancel: 'Cancel'
  }
);

// Kiểu nội tuyến (không thêm tệp CSS: ngân sách CSS toàn app đã sát trần); dùng token của Shell
const box_ = { margin: '0 16px', boxShadow: '0 4px 16px rgba(0,0,0,.18)', padding: '14px 16px', borderRadius: 14, background: 'var(--shell-surface)', border: '1px solid var(--shell-border)', color: 'var(--shell-text)' } as const;
const btn = { minHeight: 44, padding: '0 14px', borderRadius: 10, border: '1px solid currentColor', background: 'transparent', color: 'inherit', fontWeight: 700, cursor: 'pointer' } as const;
const btnPrimary = { ...btn, background: 'var(--shell-accent)', borderColor: 'transparent', color: 'var(--shell-accent-ink)' } as const;

const LATER_KEY = 'becutit.pushPrompt.later';
const read = (): boolean => {
  try {
    return localStorage.getItem(LATER_KEY) === '1';
  } catch {
    return false;
  }
};
const write = (): void => {
  try {
    localStorage.setItem(LATER_KEY, '1');
  } catch {
    /* không có bộ nhớ: lần sau hỏi lại, không sao */
  }
};

type Controller = ReturnType<typeof createPushConsent>;

/** Tách hẳn khỏi nhắc học: chỉ thao tác trên thẻ này mới có thể xin quyền / đăng ký token. */
export function PushPrompt({ control, revokeOnly = false }: { control: Controller; revokeOnly?: boolean }) {
  const t = useT();
  const state = useSyncExternalStore(control.subscribe, control.state);
  const [expanded, setExpanded] = useState(!read());
  const on = control.active();
  if (revokeOnly && !on && state !== 'pending') return null;
  const compact = !expanded && !on && state !== 'connecting' && state !== 'pending';
  const close = () => { write(); setExpanded(false); };
  const start = () => { setExpanded(true); void control.enable(); };
  return (
    <section aria-label={t('title')} style={{ ...box_, margin: '4px 0 12px', boxShadow: '0 2px 0 var(--shell-border)' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <strong>{t('title')}</strong>
        {compact && <button type="button" style={btn} onClick={() => setExpanded(true)}>{t('edit')}</button>}
      </div>
      {!compact && (
        <>
          <p role="status" style={{ margin: '6px 0 12px', fontSize: 15, lineHeight: 1.4 }}>{t(state)}</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {on || state === 'connecting' ? (
              <button type="button" style={btn} onClick={() => { close(); void control.disable(); }}>
                {t(state === 'connecting' ? 'cancel' : 'disable')}
              </button>
            ) : state === 'pending' ? (
              <button type="button" style={btn} onClick={() => void control.refresh()}>{t('retry')}</button>
            ) : (
              <>
                {state === 'denied' && canOpenAppSettings() && (
                  <button type="button" style={btnPrimary} onClick={() => void openAppSettings()}>{t('settings')}</button>
                )}
                {state === 'off' ? (
                  <button type="button" style={btnPrimary} onClick={start}>{t('enable')}</button>
                ) : (
                  <button type="button" style={btn} onClick={start}>{t(state === 'denied' ? 'enable' : 'retry')}</button>
                )}
                <button type="button" style={btn} onClick={close}>{t('later')}</button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Đặt trong luồng cuộn để không che hội thoại hoặc các nút. */
export function mountPushPrompt(host: HTMLElement, control: Controller): () => void {
  const root = createRoot(host);
  root.render(<PushPrompt control={control} revokeOnly={host.dataset.chatPush === 'revoke'} />);
  return () => root.unmount();
}

/**
 * Biểu ngữ trong app khi thông báo đến lúc app ở NỀN TRƯỚC (Android không tự hiện). Chữ do Gateway dựng (đã theo
 * `show_push_preview`); bấm vào ⇒ mở đích; tự tắt sau 6 giây. Một biểu ngữ một lúc.
 */
let bannerOff: (() => void) | undefined;
export function showPushBanner(title: string, body: string, go: () => void): void {
  bannerOff?.();
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:0;right:0;z-index:60;top:calc(var(--safe-top,0px) + 8px);padding:0 12px';
  document.body.appendChild(box);
  const root = createRoot(box);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const off = () => {
    if (timer) clearTimeout(timer);
    root.unmount();
    box.remove();
    if (bannerOff === off) bannerOff = undefined;
  };
  bannerOff = off;
  timer = setTimeout(off, 6000);
  root.render(
    <button
      type="button"
      role="status"
      style={{ ...box_, width: '100%', textAlign: 'left', cursor: 'pointer', margin: 0 }}
      onClick={() => {
        off();
        go();
      }}
    >
      <strong style={{ display: 'block' }}>{title}</strong>
      <span style={{ fontSize: 15 }}>{body}</span>
    </button>
  );
}
