import { useEffect, useId, useRef, type ReactNode } from 'react';

export function PathDialog({ title, description, dismissLabel, onClose, children }: {
  title: string; description?: string; dismissLabel?: string; onClose: () => void; children: (close: () => void) => ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    if (!el.open) {
      if (typeof el.showModal === 'function') el.showModal();
      else el.setAttribute('open', '');
    }
    el.scrollTop = 0;
    el.querySelector('button')?.focus();
  }, [title]);

  const close = () => {
    const el = dialog.current!;
    if (typeof el.close === 'function') el.close();
    else el.removeAttribute('open');
    onClose();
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
