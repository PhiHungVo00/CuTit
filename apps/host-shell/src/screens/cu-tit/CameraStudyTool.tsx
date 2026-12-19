import { useLayoutEffect, useRef } from 'react';
import { defineMessages } from '@vietlearning/state';
import { CameraPanel } from '@vietlearning/mfe-vision';

const { useT } = defineMessages(
  { title: 'Camera từ vựng', close: 'Đóng' },
  { title: 'Camera vocabulary', close: 'Close' }
);

/** Học từ trong ảnh ở tab Cu Tít, không chiếm một đường dẫn hay thay bộ chọn ảnh của Composer. */
export default function CameraStudyTool({ onClose }: { onClose: () => void }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    dialog?.showModal?.();
    const back = (ev: Event) => { ev.preventDefault(); onClose(); };
    window.addEventListener('app:back', back);
    return () => {
      dialog?.close();
      opener?.focus({ preventScroll: true });
      window.removeEventListener('app:back', back);
    };
  }, [onClose]);
  return (
    <dialog ref={ref} aria-labelledby="photo-study-title" className="cu camera-study-tool m-auto overflow-auto rounded-2xl border border-line bg-surface p-3"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className="mb-2 flex items-center justify-between gap-2">
        <h2 id="photo-study-title" className="text-lg font-bold">{t('title')}</h2>
        <button type="button" className="quiet" onClick={onClose} aria-label={t('close')}>{t('close')}</button>
      </header>
      <CameraPanel />
    </dialog>
  );
}
