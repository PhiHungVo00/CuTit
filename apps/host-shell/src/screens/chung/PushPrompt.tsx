import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { defineMessages } from '@vietlearning/state';
import { canOpenAppSettings, openAppSettings } from '@vietlearning/native';
import { pushPermission } from '@vietlearning/native/push';
import { isNativeApp } from '../../native/bootstrap';

/**
 * Lời giải thích TRƯỚC hộp thoại quyền thông báo (Android 13+), hiện ở danh sách Tin nhắn — lúc người dùng đã
 * muốn nhắn tin, không phải lúc mở app lần đầu. Chỉ app Android. "Để sau" được nhớ để không làm phiền;
 * đã từ chối trong hộp thoại hệ thống ⇒ chỉ nhắc nhẹ kèm lối mở Cài đặt.
 */
const { useT } = defineMessages(
  {
    title: 'Bật thông báo để không lỡ tin nhắn và cuộc gọi của bạn bè',
    body: 'Bé Cu Tít chỉ báo khi có tin nhắn, lời mời kết bạn hoặc cuộc gọi. Mặc định thông báo không hiện nội dung tin ở màn hình khóa.',
    enable: 'Bật thông báo',
    later: 'Để sau',
    deniedTitle: 'Thông báo đang tắt',
    deniedBody: 'Bạn sẽ không nhận được tin mới khi đóng app. Bật lại trong Cài đặt của máy.',
    openSettings: 'Mở Cài đặt',
    dismiss: 'Ẩn'
  },
  {
    title: 'Turn on notifications so you never miss a friend’s message or call',
    body: 'Bé Cu Tít only notifies you about messages, friend requests and calls. By default message text is hidden on the lock screen.',
    enable: 'Turn on notifications',
    later: 'Not now',
    deniedTitle: 'Notifications are off',
    deniedBody: 'You won’t get new messages while the app is closed. Turn them back on in your device Settings.',
    openSettings: 'Open Settings',
    dismiss: 'Hide'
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

export default function PushPrompt() {
  const t = useT();
  const [state, setState] = useState<'hidden' | 'ask' | 'denied'>('hidden');

  useEffect(() => {
    if (!isNativeApp) return;
    let alive = true;
    void (async () => {
      const p = await pushPermission();
      if (!alive) return;
      if (p === 'prompt' && !read()) setState('ask');
      else if (p === 'denied' && !read()) setState('denied');
    })();
    // Quay lại từ Cài đặt của máy (người dùng vừa bật thông báo): kiểm lại quyền, đã cấp ⇒ đăng ký token và ẩn thẻ
    const onResume = () => {
      if (document.visibilityState !== 'visible') return;
      void pushPermission().then(async (p) => {
        if (!alive || p !== 'granted') return;
        await (await import('../../native/pushWiring')).getPushSync().enable();
        if (alive) setState('hidden');
      });
    };
    document.addEventListener('visibilitychange', onResume);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onResume);
    };
  }, []);

  if (state === 'hidden') return null;
  const hide = () => {
    write();
    setState('hidden');
  };
  const enable = async () => {
    const { getPushSync } = await import('../../native/pushWiring');
    const r = await getPushSync().enable();
    setState(r === 'denied' ? 'denied' : 'hidden');
  };

  return (
    <section style={box_} role="region" aria-label={t(state === 'ask' ? 'title' : 'deniedTitle')}>
      <strong>{t(state === 'ask' ? 'title' : 'deniedTitle')}</strong>
      <p style={{ margin: '6px 0 12px', fontSize: 15 }}>{t(state === 'ask' ? 'body' : 'deniedBody')}</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {state === 'ask' ? (
          <button type="button" style={btnPrimary} onClick={() => void enable()}>
            {t('enable')}
          </button>
        ) : (
          canOpenAppSettings() && (
            <button type="button" style={btnPrimary} onClick={() => void openAppSettings()}>
              {t('openSettings')}
            </button>
          )
        )}
        <button type="button" style={btn} onClick={hide}>
          {t(state === 'ask' ? 'later' : 'dismiss')}
        </button>
      </div>
    </section>
  );
}

/** Gắn thẻ vào một vùng nổi trên danh sách Tin nhắn (pushWiring gọi). Trả hàm gỡ. */
export function mountPushPrompt(): () => void {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:0;right:0;z-index:30;bottom:calc(var(--tabbar-h,64px) + var(--safe-bottom,0px) + 4px)';
  document.body.appendChild(box);
  const root = createRoot(box);
  root.render(<PushPrompt />);
  return () => {
    root.unmount();
    box.remove();
  };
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
