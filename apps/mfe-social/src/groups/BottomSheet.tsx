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

  const node = (
    <div className="gi-backdrop" onClick={() => onCloseRef.current()}>
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`cu cu-social gi-sheet${tone === 'canvas' ? ' gi-sheet-canvas' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="gi-sheet-head">
          <span aria-hidden="true" className="gi-sheet-grab" />
          {title && <h2 className="gi-sheet-title">{title}</h2>}
        </div>
        <div className="gi-sheet-body">{children}</div>
      </div>
    </div>
  );

  return typeof document === 'undefined' ? node : createPortal(node, document.body);
}
