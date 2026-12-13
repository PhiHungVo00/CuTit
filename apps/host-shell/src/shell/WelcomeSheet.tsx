import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { CuTit } from '@vietlearning/ui';
import { defineMessages, learnerStore } from '@vietlearning/state';
import { progressStore, totalXp } from '@vietlearning/state/progress';
import { prefetchPath } from '../routes';
import { markWelcomeSeen } from './welcomeFlag';
import './welcome.css';

const { useT } = defineMessages(
  {
    title: 'Chào bạn mới!',
    body: 'Đăng nhập để giữ tiến độ trên mọi máy, hoặc học thử ngay với tư cách khách. Muốn lưu sau thì vào Hồ sơ › Cài đặt › Tài khoản.',
    signIn: 'Đăng nhập',
    register: 'Tạo tài khoản',
    guest: 'Học thử, chưa cần tài khoản'
  },
  {
    title: 'Welcome!',
    body: 'Sign in to keep your progress on every device, or try it now as a guest. You can save later in Profile › Settings › Account.',
    signIn: 'Sign in',
    register: 'Create account',
    guest: 'Try it first, no account yet'
  }
);

/** Máy đã có tiến độ học (người dùng cũ chưa xếp lớp) thì không chào như người mới */
function hasLocalProgress(): boolean {
  const l = learnerStore.getState();
  const p = progressStore.getState();
  return Object.keys(l.srs).length > 0 || l.attempts.length > 0 || p.lessonsDone > 0 || totalXp(p.xpByDay) > 0;
}

/**
 * Màn chào lần đầu mở app, kiểu game: Đăng nhập / Tạo tài khoản, hoặc học thử bằng khách.
 * Chỉ HIỂN THỊ, không gọi mạng và không tạo phiên khách (phiên khách vẫn tạo như cũ khi cần).
 * Chọn gì cũng ghi cờ `becutit.welcome` => không hiện lại.
 */
export default function WelcomeSheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const ref = useRef<HTMLDialogElement>(null);
  const returning = hasLocalProgress();

  useEffect(() => {
    if (returning) {
      markWelcomeSeen();
      onClose();
      return;
    }
    const d = ref.current;
    if (d && !d.open) d.showModal?.();
  }, [returning, onClose]);

  if (returning) return null;

  const close = () => {
    markWelcomeSeen();
    ref.current?.close?.();
    onClose();
  };
  const go = (to: string) => {
    close();
    navigate(to);
  };

  return (
    <dialog
      ref={ref}
      className="welcome-sheet"
      aria-labelledby="welcome-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <CuTit mood="dong-vien" size={88} animate={false} alt="" />
      <h2 id="welcome-title">{t('title')}</h2>
      <p>{t('body')}</p>
      <button type="button" className="welcome-primary" onPointerDown={() => prefetchPath('/dang-nhap')} onClick={() => go('/dang-nhap')}>
        {t('signIn')}
      </button>
      <button type="button" className="welcome-secondary" onPointerDown={() => prefetchPath('/dang-nhap')} onClick={() => go('/dang-nhap?tab=dang-ky')}>
        {t('register')}
      </button>
      <button type="button" className="welcome-guest" onClick={close}>
        {t('guest')}
      </button>
    </dialog>
  );
}
