import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

export type AdminStep = { id: string; target: string; title: string; text: string };
type Box = { left: number; top: number; width: number; height: number };
type Position = { hole: Box | null; left: number; top: number; width: number; maxHeight: number };
type Controls = { progress: (current: number, total: number) => string; back: string; next: string; done: string; skip: string };

export function findAdminTarget(selector: string) {
  const target = document.querySelector<HTMLElement>(selector);
  return target?.getClientRects().length && getComputedStyle(target).visibility === 'visible' ? target : null;
}

function place(rect: DOMRect | undefined, w: number, h: number, fitHeight: (width: number) => number): Position {
  const edge = 10;
  const gap = 12;
  const width = Math.min(330, w - 2 * edge);
  const panelHeight = fitHeight(width);
  const fit = (n: number, min: number, max: number) => Math.min(Math.max(n, min), Math.max(min, max));
  const left = rect ? fit(rect.left - 5, 2, w - 2) : 0;
  const top = rect ? fit(rect.top - 5, 2, h - 2) : 0;
  const right = rect ? fit(rect.right + 5, 2, w - 2) : 0;
  const bottom = rect ? fit(rect.bottom + 5, 2, h - 2) : 0;
  if (!rect || right - left < 4 || bottom - top < 4)
    return { hole: null, left: (w - width) / 2, top: fit((h - panelHeight) / 2, edge, h - panelHeight), width, maxHeight: h - 2 * edge };

  const hole = { left, top, width: right - left, height: bottom - top };
  const sideTop = fit(top + hole.height / 2 - panelHeight / 2, edge, h - edge - panelHeight);
  if (right + gap + width <= w - edge)
    return { hole, top: sideTop, left: right + gap, width, maxHeight: h - 2 * edge };
  if (left - gap - width >= edge)
    return { hole, top: sideTop, left: left - gap - width, width, maxHeight: h - 2 * edge };
  const above = top - gap - edge;
  const below = h - edge - bottom - gap;
  const x = fit(left + hole.width / 2 - width / 2, edge, w - edge - width);
  if (Math.max(above, below) < 44)
    return { hole: null, left: x, top: fit((h - panelHeight) / 2, edge, h - panelHeight), width, maxHeight: h - 2 * edge };
  if (below >= panelHeight || below >= above)
    return { hole, top: bottom + gap, left: x, width, maxHeight: below };
  const maxHeight = Math.max(44, above);
  return { hole, top: Math.max(edge, top - gap - Math.min(panelHeight, maxHeight)), left: x, width, maxHeight };
}

export function AdminSpotlight({ steps, labels, onExit, canTarget, onBeforeStep }: {
  steps: readonly AdminStep[];
  labels: Controls;
  onExit: () => void;
  canTarget?: (selector: string) => boolean;
  onBeforeStep?: (step: AdminStep) => void;
}) {
  const [index, setIndex] = useState(0);
  const [position, setPosition] = useState<Position>();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const layoutKey = useRef('');
  const uid = useId();
  const step = steps[index]!;

  useLayoutEffect(() => {
    const modal = dialogRef.current;
    if (!modal) return;
    const scroll = { left: window.scrollX, top: window.scrollY, behavior: 'instant' } as const;
    modal.showModal();
    return () => {
      if (modal.open) modal.close();
      window.scrollTo(scroll);
    };
  }, []);

  useLayoutEffect(() => {
    const modal = dialogRef.current;
    const panel = panelRef.current;
    if (!modal || !panel) return;
    const anchor = findAdminTarget(step.target);
    anchor?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    headingRef.current?.focus({ preventScroll: true });

    function measure() {
      if (!modal?.open || !panel) return;
      const target = findAdminTarget(step.target);
      const w = modal.clientWidth;
      const h = modal.clientHeight;
      const next = place(target?.getBoundingClientRect(), w, h, width => {
        // Đo chiều cao tự nhiên (cả lúc có max-height do màn hẹp), tránh lặp thay đổi kích thước.
        panel.style.width = `${width}px`;
        return panel.scrollHeight + 2;
      });
      const signature = JSON.stringify(next);
      if (signature !== layoutKey.current) {
        layoutKey.current = signature;
        setPosition(next);
      }
    }

    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    // Một số khung trang cũ dịch chuyển bằng transform: ResizeObserver không đo thay đổi đó.
    // Chỉ theo từng frame trong khi một tổ tiên của đích đang chạy hoạt ảnh hữu hạn.
    let activeFrame = 0;
    function followEnteringPanel() {
      for (let el = findAdminTarget(step.target); el; el = el.parentElement) {
        if (el.getAnimations().some(animation =>
          animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime))) {
          measure();
          activeFrame = requestAnimationFrame(followEnteringPanel);
          return;
        }
      }
    }
    followEnteringPanel();
    const resize = new ResizeObserver(schedule);
    resize.observe(panel);
    resize.observe(document.documentElement);
    if (anchor) resize.observe(anchor);
    // Thay đổi DOM do dữ liệu tới, viewport đổi hoặc CSS của màn vừa vào hoàn tất.
    const workspace = document.querySelector('.ops-wrap');
    const mutations = new MutationObserver(records => {
      if (records.some(r => !modal.contains(r.target))) schedule();
    });
    if (workspace) mutations.observe(workspace, { childList: true, subtree: true });
    const alignAfterResize = () => {
      findAdminTarget(step.target)?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      schedule();
    };
    window.addEventListener('resize', alignAfterResize);
    window.addEventListener('scroll', schedule, true);
    document.addEventListener('animationend', schedule, true);
    document.addEventListener('transitionend', schedule, true);
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(activeFrame);
      resize.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', alignAfterResize);
      window.removeEventListener('scroll', schedule, true);
      document.removeEventListener('animationend', schedule, true);
      document.removeEventListener('transitionend', schedule, true);
    };
  }, [step]);

  const hole = position?.hole;
  function move(direction: number) {
    for (let next = index + direction; next >= 0 && next < steps.length; next += direction) {
      const candidate = steps[next]!;
      if (findAdminTarget(candidate.target) || canTarget?.(candidate.target)) {
        onBeforeStep?.(candidate);
        setIndex(next);
        return;
      }
    }
    if (direction > 0) onExit();
  }

  return (
    <dialog ref={dialogRef} className="ops-tour" data-spotlight-step={step.id} aria-modal="true"
      aria-labelledby={`${uid}-heading`} aria-describedby={`${uid}-body`}
      onCancel={(event) => { event.preventDefault(); onExit(); }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
        const first = buttons?.[0];
        const last = buttons?.[buttons.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === headingRef.current)) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}>
      {hole ? <div className="ops-tour-spot" data-spotlight-hole aria-hidden="true" style={hole as CSSProperties} /> :
        <div className="ops-tour-dim" aria-hidden="true" />}
      <div ref={panelRef} className="ops-tour-card" style={position ? {
        top: position.top, left: position.left, width: position.width, maxHeight: position.maxHeight,
      } : undefined}>
        <p id={`${uid}-progress`} className="ops-tour-progress">{labels.progress(index + 1, steps.length)}</p>
        <h2 ref={headingRef} id={`${uid}-heading`} tabIndex={-1} aria-describedby={`${uid}-body ${uid}-progress`}>
          {step.title}
        </h2>
        <p id={`${uid}-body`} className="ops-tour-text">{step.text}</p>
        <div className="ops-tour-actions">
          <button type="button" className="linklike" onClick={onExit}>{labels.skip}</button>
          <button type="button" className="ops-tour-prev" onClick={() => move(-1)} disabled={index === 0}>{labels.back}</button>
          <button type="button" className="ops-tour-next" onClick={() => move(1)}>
            {index === steps.length - 1 ? labels.done : labels.next}
          </button>
        </div>
      </div>
    </dialog>
  );
}
