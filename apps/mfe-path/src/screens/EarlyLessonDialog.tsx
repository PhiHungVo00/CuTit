import { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../i18n';

export default function EarlyLessonDialog({ title, href, onClose }: { title: string; href: string; onClose: () => void }) {
  const t = useT();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const later = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) {
      if (typeof el.showModal === 'function') el.showModal();
      else el.setAttribute('open', '');
    }
    later.current?.focus();
  }, []);

  const close = () => {
    if (typeof dialog.current?.close === 'function') dialog.current.close();
    else dialog.current?.removeAttribute('open');
    onClose();
  };

  return (
    <dialog ref={dialog} className="ct-early" aria-labelledby={id} aria-describedby={`${id}-description`}
      onCancel={(event) => { event.preventDefault(); close(); }}>
      <h2 id={id}>{t('studyEarly')}</h2>
      <p id={`${id}-description`}>{title}</p>
      <div>
        <button type="button" ref={later} className="quiet" onClick={close}>{t('studyLater')}</button>
        <Link to={href} className="cta">{t('studyAnyway')}</Link>
      </div>
    </dialog>
  );
}
