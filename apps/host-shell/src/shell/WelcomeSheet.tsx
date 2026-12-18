import { lazy, Suspense, useEffect, useRef, useState } from 'react';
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
    body: 'Bắt đầu bằng một bài tiếng Việt ngắn.',
    steps: 'Ba việc bạn có thể làm',
    learn: 'Học theo lộ trình',
    practice: 'Luyện phát âm và ôn bài',
    progress: 'Xem tiến độ trong Hồ sơ',
    guide: 'Xem hướng dẫn',
    saved: 'Muốn giữ tiến độ trên nhiều máy?',
    signIn: 'Đăng nhập',
    register: 'Tạo tài khoản',
    guest: 'Học thử, chưa cần tài khoản'
  },
  {
    title: 'Welcome!',
    body: 'Start with a short Vietnamese lesson.',
    steps: 'Three things to try',
    learn: 'Follow your learning path',
    practice: 'Practice speaking and review',
    progress: 'Track progress in Profile',
    guide: 'Explore the app',
    saved: 'Want to keep your progress across devices?',
    signIn: 'Sign in',
    register: 'Create account',
    guest: 'Try it first, no account yet'
  }
);
const STEPS = ['learn', 'practice', 'progress'] as const;
const loadTour = () => import('./LearnerSpotlight');
const Spotlight = lazy(loadTour);

/** Máy đã có tiến độ học (người dùng cũ chưa xếp lớp) thì không chào như người mới */
function hasLocalProgress(): boolean {
  const l = learnerStore.getState();
  const p = progressStore.getState();
  return Object.keys(l.srs).length > 0 || l.attempts.length > 0 || p.lessonsDone > 0 || totalXp(p.xpByDay) > 0;
}

/** Dùng cùng màn chào và cờ theo máy; không tạo hồ sơ, xin quyền hay tự mở xếp lớp. */
export default function WelcomeSheet({ onClose, openSpotlight = false }: { onClose: () => void; openSpotlight?: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const ref = useRef<HTMLDialogElement>(null);
  const [showTour, setShowTour] = useState(openSpotlight);
  const returning = hasLocalProgress();

  useEffect(() => {
    if (openSpotlight) {
      markWelcomeSeen();
      navigate('/', { replace: true }); // chỉ dùng ý định mở tour một lần
    }
  }, [openSpotlight, navigate]);

  useEffect(() => {
    if (showTour) return;
    if (returning) {
      markWelcomeSeen();
      onClose();
      return;
    }
    const d = ref.current;
    if (d && !d.open) d.showModal?.();
  }, [returning, showTour, onClose]);

  if (showTour) return <Suspense fallback={null}><Spotlight onClose={onClose} /></Suspense>;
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
      className="welcome-sheet border border-line bg-surface text-ink text-center"
      aria-labelledby="welcome-title"
      aria-describedby="welcome-intro"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <CuTit mood="dong-vien" size={66} animate={false} alt="" />
      <h2 id="welcome-title">{t('title')}</h2>
      <p id="welcome-intro">{t('body')}</p>
      <ol className="welcome-steps grid list-none border border-line bg-surface-2" aria-label={t('steps')}>
        {STEPS.map((key, i) => (
          <li key={key} className="flex items-center"><span className="grid place-items-center rounded-full bg-accent text-accent-ink font-extrabold" aria-hidden="true">{i + 1}</span>{t(key)}</li>
        ))}
      </ol>
      <button type="button" className="welcome-primary block w-full border border-accent bg-accent" onClick={close}>
        {t('guest')}
      </button>
      <button type="button" className="welcome-secondary block w-full border border-line bg-surface-2" onPointerDown={() => void loadTour().catch(() => undefined)} onClick={() => {
        markWelcomeSeen();
        ref.current?.close?.();
        setShowTour(true);
      }}>
        {t('guide')} <span aria-hidden="true">→</span>
      </button>
      <p className="welcome-note text-ink-soft">{t('saved')}</p>
      <div className="welcome-account grid grid-cols-2">
        <button type="button" className="block w-full border-0 bg-transparent underline" onPointerDown={() => prefetchPath('/dang-nhap')} onClick={() => go('/dang-nhap')}>
          {t('signIn')}
        </button>
        <button type="button" className="block w-full border-0 bg-transparent underline" onPointerDown={() => prefetchPath('/dang-nhap')} onClick={() => go('/dang-nhap?tab=dang-ky')}>
          {t('register')}
        </button>
      </div>
    </dialog>
  );
}
