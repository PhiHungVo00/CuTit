import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { defineMessages } from '@vietlearning/state';
import { placeTourTip, spotlightBox, type Box } from './tourGeometry';
import { markTourSeen } from './welcomeFlag';
import './learner-spotlight.css';

const { useT } = defineMessages(
  {
    count: 'Bước {step} / {total}',
    skip: 'Bỏ qua',
    back: 'Quay lại',
    next: 'Tiếp',
    finish: 'Xong',
    book: 'Xem sổ tay',
    start: 'Mở bài này',
    learn: 'Học',
    learnInfo: 'Nút Học đưa bạn về lộ trình. Bản đồ cho biết bài nào đã xong và bài nào đang mở.',
    practice: 'Luyện tập',
    practiceInfo: 'Mở mục này để ôn thẻ đến hạn, luyện thanh điệu hoặc ghép câu mà không cần bắt đầu một bài mới.',
    helper: 'Cu Tít',
    helperInfo: 'Chạm Cu Tít để hỏi về tiếng Việt hoặc tìm chế độ nhập vai. Không có quyền nào được bật trong hướng dẫn.',
    friends: 'Bạn bè',
    friendsInfo: 'Tại đây bạn tìm bạn và xem mục tiêu học cùng nhau. Các chức năng khác tùy bản ứng dụng và tài khoản.',
    profile: 'Hồ sơ',
    profileInfo: 'Xem tiến độ hoặc mở Cài đặt để đổi ngôn ngữ, âm thanh, quyền riêng tư. Mở Trợ giúp & góp ý để xem lại hướng dẫn.',
    lesson: 'Học tiếp',
    lessonInfo: 'Đây là chỗ bắt đầu hoặc tiếp tục bài đang mở. Bạn có thể học ngay mà chưa cần tạo tài khoản.',
    lessonFallback: 'Chọn bài đang mở trên lộ trình để bắt đầu hoặc học tiếp.'
  },
  {
    count: 'Step {step} of {total}',
    skip: 'Skip',
    back: 'Back',
    next: 'Next',
    finish: 'Done',
    book: 'Open the guidebook',
    start: 'Open this lesson',
    learn: 'Learn',
    learnInfo: 'Learn takes you to your path. The map shows which lessons are complete and which one is open.',
    practice: 'Practice',
    practiceInfo: 'Open Practice to review due cards, work on tones or build sentences without starting a new lesson.',
    helper: 'Cu Tít',
    helperInfo: 'Tap Cu Tít to ask about Vietnamese or find roleplay. This tour does not turn on any permissions.',
    friends: 'Friends',
    friendsInfo: 'Find friends and see shared learning goals. Other features depend on your app version and account.',
    profile: 'Profile',
    profileInfo: 'See progress or open Settings for language, sound, privacy. Open Help & feedback to replay this guide.',
    lesson: 'Continue learning',
    lessonInfo: 'Use this button to start or resume the available lesson. You can learn without creating an account first.',
    lessonFallback: 'Choose the available lesson on the path to start or resume learning.'
  }
);

const STEPS = [
  ['.tabbar a[href="/"]', 'learn', 'learnInfo'],
  ['.tabbar a[href="/luyen-tap-chung"]', 'practice', 'practiceInfo'],
  ['.tabbar a[href="/hoi-thoai"]', 'helper', 'helperInfo'],
  ['.tabbar a[href="/ban-be"]', 'friends', 'friendsInfo'],
  ['.tabbar a[href="/ho-so"]', 'profile', 'profileInfo'],
  ['a[aria-current="step"][href^="/bai-hoc/"]', 'lesson', 'lessonInfo']
] as const;

type Layout = { hole: Box | null; callout: Box; lesson: string | null };
const sameBox = (a: Box | null, b: Box | null) => a === b || !!a && !!b &&
  Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 &&
  Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

/** Native modal làm nội dung nền inert; khung sáng chỉ khoét bóng, nút bên dưới là DOM thật. */
export default function LearnerSpotlight({ onClose, paused }: { onClose: () => void; paused: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const [i, setI] = useState(0);
  const [layout, setLayout] = useState<Layout | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef(new Map<HTMLElement, [number, number]>());
  const going = useRef(false);
  const restoring = useRef(false);
  const [selector, title, copy] = STEPS[i];
  const last = i === STEPS.length - 1;

  useLayoutEffect(() => {
    if (paused) return;
    const el = dialog.current;
    const from = document.activeElement as HTMLElement | null;
    el?.showModal?.();
    markTourSeen();
    const nativeBack = (e: Event) => {
      e.preventDefault();
      restoring.current = true;
      onClose();
    };
    window.addEventListener('app:back', nativeBack);
    return () => {
      window.removeEventListener('app:back', nativeBack);
      el?.close?.();
      if (going.current || !restoring.current) return;
      for (const [parent, [x, y]] of scroll.current) parent.scrollTo({ left: x, top: y, behavior: 'instant' });
      const restore = from?.isConnected && from !== document.body ? from : document.querySelector<HTMLElement>(STEPS[0][0]);
      restore?.focus({ preventScroll: true });
    };
  }, [onClose, paused]);

  useLayoutEffect(() => {
    if (paused) return;
    const tip = panel.current;
    if (!tip) return;
    let raf = 0;
    let scrolled = false;
    let target: HTMLElement | null = null;
    const viewport = window.visualViewport;
    const observer = new ResizeObserver(schedule);
    observer.observe(tip);
    function schedule() { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); }
    function measure() {
      const next = document.querySelector<HTMLElement>(selector);
      if (next !== target) {
        if (target) observer.unobserve(target);
        target = next;
        if (target) observer.observe(target);
      }
      const view: Box = {
        x: viewport?.offsetLeft ?? 0, y: viewport?.offsetTop ?? 0,
        width: viewport?.width ?? document.documentElement.clientWidth,
        height: viewport?.height ?? document.documentElement.clientHeight
      };
      const root = document.documentElement;
      const css = getComputedStyle(root);
      const top = Math.max(view.y, parseFloat(css.getPropertyValue('--safe-top')) || 0);
      const bottomInset = parseFloat(css.getPropertyValue('--safe-bottom')) || 0;
      const bottom = bottomInset ? Math.min(view.y + view.height, root.clientHeight - bottomInset) : view.y + view.height;
      view.y = top;
      view.height = Math.max(0, bottom - top);
      let rect = target?.getBoundingClientRect();
      if (last && target && rect && !scrolled &&
          (rect.top < view.y + 8 || rect.bottom > view.y + view.height - 84)) {
        scrolled = true;
        for (let p = target.parentElement; p; p = p.parentElement) {
          if (!scroll.current.has(p) && (p.scrollHeight > p.clientHeight || p.scrollWidth > p.clientWidth)) {
            scroll.current.set(p, [p.scrollLeft, p.scrollTop]);
          }
        }
        const root = document.scrollingElement as HTMLElement | null;
        if (root && !scroll.current.has(root)) scroll.current.set(root, [root.scrollLeft, root.scrollTop]);
        target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        rect = target.getBoundingClientRect();
      }
      const box = rect ? spotlightBox(rect, view) : null;
      const path = last && box && target?.getAttribute('href');
      const lesson = typeof path === 'string' && /^\/bai-hoc\/[a-zA-Z0-9-]+$/.test(path) ? path : null;
      const width = Math.min(330, view.width - 20);
      // Đo ở đúng chiều rộng sắp dùng, không đọc chiều cao hộp khi cả heading đang wrap trên viewport cũ.
      tip!.style.width = width + 'px';
      const callout = placeTourTip(view, box, { width, height: tip!.scrollHeight + 3 });
      setLayout((old) => old && sameBox(old.hole, box) && sameBox(old.callout, callout) && old.lesson === lesson ? old : { hole: box, callout, lesson });
    }
    measure();
    heading.current?.focus({ preventScroll: true });
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    const mutations = new MutationObserver(schedule);
    const main = document.querySelector('main');
    if (main) mutations.observe(main, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
    };
  }, [selector, last, paused]);
  const dismiss = () => {
    restoring.current = true;
    onClose();
  };
  const finish = (path: string) => {
    going.current = true;
    onClose();
    navigate(path, { state: path === '/huong-dan' ? { fromWelcome: true } : undefined });
  };

  return (
    <dialog ref={dialog} className="learner-spotlight" aria-labelledby="spotlight-title" aria-describedby="spotlight-copy"
      onCancel={(e) => { e.preventDefault(); dismiss(); }}>
      <div aria-hidden="true" className={layout?.hole ? 'spotlight-hole' : 'spotlight-shade'} style={layout?.hole ? {
        left: layout.hole.x, top: layout.hole.y, width: layout.hole.width, height: layout.hole.height
      } : undefined} />
      <section ref={panel} className="spotlight-tip" style={layout ? { left: layout.callout.x, top: layout.callout.y, maxHeight: layout.callout.height } : undefined}>
        <span className="spotlight-count">{t('count', { step: i + 1, total: STEPS.length })}</span>
        <h2 key={i} ref={heading} id="spotlight-title" tabIndex={-1}>{t(title)}</h2>
        <p id="spotlight-copy">{last && !layout?.lesson ? t('lessonFallback') : t(copy)}</p>
        {last && layout?.lesson && <Link to={layout.lesson} className="spotlight-lesson" onClick={(e) => {
          if (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          finish(layout.lesson!);
        }}>{t('start')}</Link>}
        <div className="spotlight-controls">
          <button type="button" onClick={dismiss}>{t('skip')}</button>
          {i > 0 && <button type="button" onClick={() => setI(i - 1)}>{t('back')}</button>}
          <button type="button" className="spotlight-next" onClick={() => last ? dismiss() : setI(i + 1)}>{t(last ? 'finish' : 'next')}</button>
        </div>
        {last && <button className="spotlight-book" type="button" onClick={() => finish('/huong-dan')}>{t('book')}</button>}
      </section>
    </dialog>
  );
}
