import { useEffect, useId, useRef, type ReactNode } from 'react';
import { move } from './motion';

// Giữ dialog trong top layer đến hết nhịp đóng, sau đó mới trả focus cho nút mở.
function moveSheet(el: HTMLDialogElement, closing = false) {
  const frames = [{ transform: 'translateY(7px)' }, { transform: 'none' }];
  return move(el, closing ? frames.reverse() : frames, closing ? 120 : 170);
}

export function PathDialog({ title, description, dismissLabel, onClose, children }: {
  title: string; description?: string; dismissLabel?: string; onClose: () => void; children: (close: () => void) => ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  useEffect(() => {
    const el = dialog.current!;
    if (!el.open) {
      if (typeof el.showModal === 'function') el.showModal();
      else el.setAttribute('open', '');
      moveSheet(el);
    }
    el.scrollTop = 0;
    el.querySelector('button')?.focus();
  }, [title]);

  const close = () => {
    const el = dialog.current!;
    if (closing.current) return;
    closing.current = true;
    const finish = () => {
      if (!el.isConnected) return;
      if (typeof el.close === 'function') el.close();
      else el.removeAttribute('open');
      onClose();
    };
    const animation = moveSheet(el, true);
    if (animation) void animation.finished.then(finish, finish);
    else finish();
  };

  return (
    <dialog ref={dialog} className={dismissLabel ? 'ct-early ct-info-sheet' : 'ct-early'} aria-labelledby={id} aria-describedby={description && `${id}-description`}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close();
      }}>
      <header className="flex items-start justify-between gap-2">
        <h2 id={id}>{title}</h2>
        {dismissLabel && <button type="button" className="quiet shrink-0" onClick={close}>{dismissLabel}</button>}
      </header>
      {description && <p id={`${id}-description`}>{description}</p>}
      {children(close)}
    </dialog>
  );
}
