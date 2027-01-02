import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { defineMessages, useUiLanguage } from '@vietlearning/state';
import { APP_PAGE_MESSAGES } from '@vietlearning/content/pages';
import { useAppPageText } from '../content/useAppPageText';
import { placeTourTip, spotlightBox, type Box } from './tourGeometry';
import { markTourSeen } from './welcomeFlag';
import type { PageTourId } from './pageTourId';
import './learner-spotlight.css';

const { useT } = defineMessages(
  { count: 'Bước {step} / {total}', skip: 'Bỏ qua', back: 'Quay lại', next: 'Tiếp', finish: 'Xong', book: 'Xem sổ tay', start: 'Mở bài này' },
  { count: 'Step {step} of {total}', skip: 'Skip', back: 'Back', next: 'Next', finish: 'Done', book: 'Open the guidebook', start: 'Open this lesson' }
);

type Action = {
  label: string;
  to: string | ((target: HTMLElement) => string | null);
  state?: object;
};
type Step = { target: string; title: string; copy: string; actions?: readonly Action[] };
export type Tour = { id: string; steps: readonly Step[] };

const BLOCKERS = 'dialog[open]:not(.learner-spotlight), [role="dialog"], [role="alertdialog"], .notice-banner, .bubble-intro, .update-recovery';
const EDITING = 'input, textarea, select, [contenteditable="true"]';
const CLIPS = /^(auto|scroll|hidden|clip|overlay)$/;

export function visibleTourTarget(element: HTMLElement): boolean {
  if (!element.getClientRects().length) return false;
  const targetStyle = getComputedStyle(element);
  if (targetStyle.visibility === 'hidden' || targetStyle.visibility === 'collapse') return false;
  for (let parent: HTMLElement | null = element; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (parent.hidden || parent.inert || parent.getAttribute('aria-hidden') === 'true' ||
      style.display === 'none' || style.opacity === '0' || style.contentVisibility === 'hidden') return false;
  }
  const { width, height } = element.getBoundingClientRect();
  return width > 0 && height > 0;
}

export function tourTargets(steps: Tour['steps'], scope: ParentNode = document) {
  return steps.flatMap((step, index) => {
    const target = Array.from(scope.querySelectorAll<HTMLElement>(`[data-tour="${step.target}"]`)).find(visibleTourTarget);
    return target ? [{ index, target }] : [];
  });
}

function viewportBox(): Box {
  const viewport = window.visualViewport;
  const root = document.documentElement;
  const x = viewport?.offsetLeft ?? 0;
  const y = viewport?.offsetTop ?? 0;
  const css = getComputedStyle(root);
  const inset = (side: string) => parseFloat(css.getPropertyValue(`--safe-${side}`)) || 0;
  const left = Math.max(x, inset('left')), top = Math.max(y, inset('top'));
  const right = Math.min(x + (viewport?.width ?? root.clientWidth), root.clientWidth - inset('right'));
  const bottom = Math.min(y + (viewport?.height ?? root.clientHeight), root.clientHeight - inset('bottom'));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function targetBox(target: HTMLElement, view: Box, pad = 5): Box | null {
  let clip = view;
  for (let parent = target.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(parent);
    const x = CLIPS.test(overflowX), y = CLIPS.test(overflowY);
    if (!x && !y) continue;
    const rect = parent.getBoundingClientRect();
    const next = spotlightBox({
      x: x ? rect.left + parent.clientLeft : clip.x,
      y: y ? rect.top + parent.clientTop : clip.y,
      width: x ? parent.clientWidth : clip.width,
      height: y ? parent.clientHeight : clip.height
    }, clip, 0);
    if (!next) return null;
    clip = next;
  }
  return spotlightBox(target.getBoundingClientRect(), clip, pad);
}

type Layout = { index: number; order: number[]; target: HTMLElement; hole: Box; callout: Box };
const sameBox = (a: Box, b: Box) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 &&
  Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

export default function LearnerSpotlight({ tour, onClose, paused = false }: {
  tour: Tour;
  onClose: () => void;
  paused?: boolean;
}) {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [layout, setLayout] = useState<Layout | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef(new Map<Element, [number, number]>());
  const restore = useRef<{ focus: HTMLElement | null; first: HTMLElement }>();
  const opened = useRef(false);
  const dismiss = useCallback(() => {
    dialog.current?.close?.();
    for (const [parent, [left, top]] of scroll.current) parent.scrollTo({ left, top, behavior: 'instant' });
    const from = restore.current;
    const fallback = from?.first;
    const focus = from?.focus?.isConnected && from.focus !== document.body ? from.focus :
      fallback && (fallback.tabIndex >= 0 ? fallback : fallback.querySelector<HTMLElement>('a, button, input, textarea'));
    focus?.focus({ preventScroll: true });
    onClose();
  }, [onClose]);

  useLayoutEffect(() => {
    let frame = 0;
    const viewport = window.visualViewport;
    const resize = new ResizeObserver(schedule);
    const mutations = new MutationObserver((records) => {
      if (records.some(({ target }) => !dialog.current?.contains(target))) schedule();
    });
    const attempted = new Set<HTMLElement>();
    const skipped = new Set<HTMLElement>();
    if (panel.current) resize.observe(panel.current);
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    function measure() {
      const el = dialog.current;
      const tip = panel.current;
      if (!el || !tip) return;
      const blocked = paused || Array.from(document.querySelectorAll<HTMLElement>(BLOCKERS))
        .some((node) => !el.contains(node) && visibleTourTarget(node));
      if (blocked || (!el.open && document.activeElement?.matches(EDITING))) {
        setLayout(null);
        return;
      }
      const view = viewportBox();
      const available = tourTargets(tour.steps).filter(({ target }) => !skipped.has(target));
      for (const { index: next, target } of [...available.filter((step) => step.index >= index), ...available.filter((step) => step.index < index).reverse()]) {
        if (view.width < 100 || view.height < 160) break;
        const rect = target.getBoundingClientRect();
        const clipped = targetBox(target, view, 0);
        if ((!clipped || clipped.height + 1 < Math.min(rect.height, view.height / 2) ||
          clipped.width + 1 < Math.min(rect.width, view.width / 2)) && !attempted.has(target)) {
          attempted.add(target);
          for (let parent = target.parentElement; parent; parent = parent.parentElement) {
            if (!scroll.current.has(parent) && (parent === document.scrollingElement ||
              parent.scrollHeight > parent.clientHeight || parent.scrollWidth > parent.clientWidth)) {
              scroll.current.set(parent, [parent.scrollLeft, parent.scrollTop]);
            }
          }
          target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        }
        const hole = targetBox(target, view);
        if (!hole) {
          skipped.add(target);
          continue;
        }
        hole.height = Math.min(hole.height, view.height / 2);
        const order = available.filter((step) => !skipped.has(step.target)).map((step) => step.index);
        resize.observe(target);
        restore.current ??= { focus: document.activeElement as HTMLElement | null, first: target };
        const width = Math.min(336, view.width - 20);
        tip.style.width = width + 'px';
        const callout = placeTourTip(view, hole, { width, height: tip.scrollHeight + 3 });
        setLayout((old) => old && old.index === next && old.target === target && old.order.join() === order.join() &&
          sameBox(old.hole, hole) && sameBox(old.callout, callout) ? old : { index: next, order, target, hole, callout });
        return;
      }
      setLayout(null);
    }
    measure();
    mutations.observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['open', 'hidden', 'class', 'style', 'data-tour', 'aria-hidden', 'aria-modal', 'inert'] });
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('focusout', schedule);
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    return () => {
      cancelAnimationFrame(frame);
      mutations.disconnect();
      resize.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('focusout', schedule);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
    };
  }, [tour, index, paused]);

  const ready = !!layout && !paused;
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el || !ready) return;
    el.showModal?.(); // trình duyệt cũ không có showModal thì không được làm trắng màn
    if (!opened.current) markTourSeen(tour.id);
    opened.current = true;
    const back = (event: Event) => { event.preventDefault(); dismiss(); };
    window.addEventListener('app:back', back);
    return () => {
      window.removeEventListener('app:back', back);
      el.close?.();
    };
  }, [ready, tour.id, dismiss]);

  const activeIndex = layout?.index ?? index;
  useLayoutEffect(() => {
    if (ready) heading.current?.focus({ preventScroll: true });
  }, [activeIndex, ready]);

  const step = tour.steps[activeIndex];
  const order = layout?.order ?? [];
  const position = order.indexOf(activeIndex);
  const previous = order[position - 1];
  const next = order[position + 1];
  const actions = step?.actions?.flatMap(({ label, to, state }) => {
    const path = typeof to === 'function' ? layout && to(layout.target) : to;
    return path ? [<Link key={path} to={path} state={state} className="spotlight-action" onClick={(event) => {
      if (event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) onClose();
    }}>{label}</Link>] : [];
  });

  return (
    <dialog ref={dialog} className="learner-spotlight" data-tour-id={tour.id} aria-labelledby="spotlight-title"
      aria-describedby="spotlight-copy" onCancel={(event) => { event.preventDefault(); dismiss(); }}>
      {layout && <div aria-hidden="true" className="spotlight-hole" style={{
        left: layout.hole.x, top: layout.hole.y, width: layout.hole.width, height: layout.hole.height
      }} />}
      <section ref={panel} className="spotlight-tip" style={layout ? {
        left: layout.callout.x, top: layout.callout.y, maxHeight: layout.callout.height
      } : undefined}>
        <span className="spotlight-count">{t('count', { step: position + 1, total: order.length })}</span>
        <h2 key={activeIndex} ref={heading} id="spotlight-title" tabIndex={-1}>{step?.title}</h2>
        <p id="spotlight-copy">{step?.copy}</p>
        <div className="spotlight-controls">
          <button type="button" onClick={dismiss}>{t('skip')}</button>
          {previous !== undefined && <button type="button" onClick={() => setIndex(previous)}>{t('back')}</button>}
          <button type="button" className="spotlight-next" onClick={() => next === undefined ? dismiss() : setIndex(next)}>
            {t(next === undefined ? 'finish' : 'next')}
          </button>
        </div>
        {!!actions?.length && <div className="spotlight-actions">{actions}</div>}
      </section>
    </dialog>
  );
}

const PAGES = {
  'luyen-tap-chung': ['tourPractice', 'practice-review', 'phat-am', 'ghep-cau'],
  'hoi-thoai': ['tourChat', 'chat-write', 'chat-suggestions', 'chat-tools'],
  'ban-be': ['tourFriends', 'friends-find', 'friends-inbox', 'friends-invite', 'friends-compete'],
  'ho-so': ['tourProfile', 'profile-progress', 'profile-settings'],
  'on-tap': ['tourReview', 'review-intro', 'review-cards', 'review-mistakes', 'review-tones'],
  'phat-am': ['tourTone', 'tone-pick', 'tone-listen', 'tone-record'],
  'ghep-cau': ['tourSentence', 'sentence-prompt', 'sentence-words', 'sentence-build'],
  'xung-ho': ['tourHonorific', 'honorific-people', 'honorific-example', 'honorific-table'],
  'nhap-vai': ['tourRoleplay', 'roleplay-intro', 'roleplay-start'],
  'bai-hoc': ['tourLesson', 'lesson-progress', 'lesson-activity']
} as const satisfies Record<PageTourId, readonly [string, ...string[]]>;

const HOME = ['tourHome', 'tab-hoc', 'tab-luyen-tap', 'tab-cu-tit', 'tab-ban-be', 'tab-ho-so', 'home-map', 'home-lesson', 'home-guide'] as const;

function useTour(id: PageTourId | 'hoc'): Tour {
  const text = useAppPageText('page-guide');
  const language = useUiLanguage();
  const t = useT();
  const [key, ...targets] = id === 'hoc' ? HOME : PAGES[id];
  const lines = text(key).split(/\r?\n/);
  const fallback = APP_PAGE_MESSAGES['page-guide'][language][key].split('\n');
  const steps = targets.map((target, index) => {
    const [title, copy] = (lines[index] || '').split(' | ');
    const [defaultTitle, defaultCopy] = fallback[index].split(' | ');
    const actions: Action[] | undefined = target === 'home-lesson' ? [
      { label: t('start'), to: (anchor) => {
        const href = anchor.getAttribute('href');
        return href && /^\/bai-hoc\/[\w-]+$/.test(href) ? href : null;
      } },
      { label: t('book'), to: '/huong-dan', state: { fromWelcome: true } }
    ] : undefined;
    return { target, title: title?.trim() || defaultTitle, copy: copy?.trim() || defaultCopy, actions };
  });
  // Giữ vị trí các dòng nội dung đã phát hành và kết tour ở nút mở bài.
  if (id === 'hoc') {
    const guide = steps.pop()!;
    steps.splice(-1, 0, guide);
  }
  return { id, steps };
}

function ConfiguredTour({ id, ...props }: { id: PageTourId | 'hoc'; onClose: () => void; paused?: boolean }) {
  const tour = useTour(id);
  return <LearnerSpotlight {...props} tour={tour} />;
}

export function HomeTour(props: { onClose: () => void; paused: boolean }) {
  return <ConfiguredTour id="hoc" {...props} />;
}

/** Mounted once per route visit. A replay flag is removed from its history entry. */
export function PageTour({ id, automatic, replay }: { id: PageTourId; automatic: boolean; replay: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [active, setActive] = useState<'replay' | 'automatic' | null>(replay ? 'replay' : automatic ? 'automatic' : null);
  const close = useCallback(() => setActive(null), []);
  useEffect(() => {
    if (!replay) return;
    setActive('replay');
    const { screenTour: _replay, ...state } = location.state;
    navigate(location.pathname + location.search + location.hash, { replace: true, state });
  }, [location, navigate, replay]);

  return active === 'replay' || (active === 'automatic' && automatic) ? <ConfiguredTour id={id} onClose={close} /> : null;
}
