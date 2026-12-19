import { useLayoutEffect, useRef } from 'react';
import { defineMessages } from '@vietlearning/state';
import { CameraScreen } from '@vietlearning/mfe-vision';
import './camera-study-tool.css';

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
    <dialog ref={ref} aria-labelledby="photo-study-title" className="cu camera-study-tool"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header>
        <h2 id="photo-study-title">{t('title')}</h2>
        <button type="button" className="quiet" onClick={onClose} aria-label={t('close')}>{t('close')}</button>
      </header>
      <CameraScreen embedded />
    </dialog>
  );
}
