import { useEffect, useState } from 'react';
import { defineMessages } from '@vietlearning/state';
import { canOpenAppSettings, openAppSettings, pushPermission } from '@vietlearning/native';
import { isNativeApp } from '../native/bootstrap';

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
    return () => {
      alive = false;
    };
  }, []);

  if (state === 'hidden') return null;
  const hide = () => {
    write();
    setState('hidden');
  };
  const enable = async () => {
    const { getPushSync } = await import('../native/pushWiring');
    const r = await getPushSync().enable();
    setState(r === 'denied' ? 'denied' : 'hidden');
  };

  return (
    <section className="push-prompt" role="region" aria-label={t(state === 'ask' ? 'title' : 'deniedTitle')}>
      <strong>{t(state === 'ask' ? 'title' : 'deniedTitle')}</strong>
      <p>{t(state === 'ask' ? 'body' : 'deniedBody')}</p>
      <div className="push-prompt-actions">
        {state === 'ask' ? (
          <button type="button" className="push-prompt-primary" onClick={() => void enable()}>
            {t('enable')}
          </button>
        ) : (
          canOpenAppSettings() && (
            <button type="button" className="push-prompt-primary" onClick={() => void openAppSettings()}>
              {t('openSettings')}
            </button>
          )
        )}
        <button type="button" onClick={hide}>
          {t(state === 'ask' ? 'later' : 'dismiss')}
        </button>
      </div>
    </section>
  );
}
