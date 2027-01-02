import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { CuTit } from '@vietlearning/ui';
import { defineMessages, useLearner } from '@vietlearning/state';
import { useProgress, totalXp } from '@vietlearning/state/progress';
import { useDeferredWidget } from '../components/useDeferredWidget';
import { prefetchPath } from '../routes';
import { markWelcomeSeen, tourSeen, type LearnerIntro } from './welcomeFlag';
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
const loadTour = () => import('./LearnerSpotlight').then(({ HomeTour }) => ({ default: HomeTour }));

const blocker = [
  'dialog[open]:not(.learner-spotlight, [aria-labelledby="welcome-title"])',
  ':not(dialog)[role="alertdialog"]',
  '.notice-banner',
  '.bubble-intro'
].join(',');

function useIntroBlocked() {
  const [blocked, setBlocked] = useState(true);
  useLayoutEffect(() => {
    const isBlocked = () => !!document.querySelector(blocker);
    let current = isBlocked();
    setBlocked(current);
    // Hộp cập nhật và thông báo cũng tải lười, có thể xuất hiện khi tour đang chạy.
    const observer = new MutationObserver(() => {
      const next = isBlocked();
      if (next === current) return;
      current = next;
      flushSync(() => setBlocked(next));
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    return () => observer.disconnect();
  }, []);
  return blocked;
}

export default function WelcomeSheet({ onClose, intro, online }: { onClose: () => void; intro: LearnerIntro; online: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const ref = useRef<HTMLDialogElement>(null);
  const [showTour, setShowTour] = useState(intro !== 'welcome');
  const attempts = useLearner((s) => s.attempts.length > 0 || Object.keys(s.srs).length > 0);
  const lessons = useProgress((s) => s.lessonsDone > 0 || totalXp(s.xpByDay) > 0);
  const returning = intro === 'welcome' && (attempts || lessons);
  const blocked = useIntroBlocked();
  const { Component: Spotlight, failed } = useDeferredWidget(loadTour, showTour, online);

  useEffect(() => {
    if (intro === 'replay') {
      markWelcomeSeen();
      navigate('/', { replace: true }); // chỉ dùng ý định mở tour một lần
    }
  }, [intro, navigate]);

  useEffect(() => {
    if (returning) {
      markWelcomeSeen();
      if (!tourSeen()) setShowTour(true);
      else onClose();
    }
    if (failed) onClose();
  }, [returning, failed, onClose]);

  useLayoutEffect(() => {
    if (returning || showTour || blocked) return;
    const d = ref.current;
    if (d && !d.open) d.showModal?.();
    return () => d?.close?.();
  }, [returning, showTour, blocked]);

  if (showTour) return Spotlight && <Spotlight onClose={onClose} paused={blocked} />;
  if (returning) return null;

  const tryAsGuest = () => {
    markWelcomeSeen();
    if (tourSeen()) onClose();
    else setShowTour(true);
  };
  const go = (to: string) => {
    markWelcomeSeen();
    onClose();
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
        tryAsGuest();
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
      <button type="button" className="welcome-primary block w-full border border-accent bg-accent" onClick={tryAsGuest}>
        {t('guest')}
      </button>
      <button type="button" className="welcome-secondary block w-full border border-line bg-surface-2" onPointerDown={() => void loadTour().catch(() => undefined)} onClick={() => {
        markWelcomeSeen();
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
