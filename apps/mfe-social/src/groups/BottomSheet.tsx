import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Bảng trượt từ dưới lên dùng trong Thông tin nhóm: đóng bằng bấm nền hoặc Esc, cuộn nội dung trong khung 85% màn. */
export function BottomSheet({
  label,
  title,
  onClose,
  children,
  tone = 'surface'
}: {
  label: string;
  title?: string;
  onClose: () => void;
  children: ReactNode;
  tone?: 'surface' | 'canvas';
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sheetRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      prev?.focus();
    };
  }, []);

  const panelBg = tone === 'canvas' ? 'bg-canvas' : 'bg-surface';

  const node = (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      style={{ backgroundColor: 'rgba(29, 43, 35, 0.45)' }}
      onClick={() => onCloseRef.current()}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`cu cu-social flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-3xl ${panelBg} font-sans text-ink shadow-xl outline-none`}
        style={{
          minHeight: 0,
          margin: 0,
          maxWidth: 560,
          containerType: 'normal',
          background: tone === 'canvas' ? 'var(--ct-canvas)' : 'var(--ct-surface)'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 flex-col items-center gap-2 px-4 pb-2 pt-2.5">
          <span aria-hidden="true" className="h-1 w-10 rounded-full bg-line-strong/60" />
          {title && (
            <h2 className="m-0 max-w-full break-words text-center font-display text-lg font-extrabold leading-snug text-heading">
              {title}
            </h2>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(20px+env(safe-area-inset-bottom))] pt-1">
          {children}
        </div>
      </div>
    </div>
  );

  return typeof document === 'undefined' ? node : createPortal(node, document.body);
}
