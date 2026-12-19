import { Link } from 'react-router-dom';
import { useT } from '../i18n';
import { PathDialog } from './PathDialog';

export default function EarlyLessonDialog({ title, href, onClose }: { title: string; href: string; onClose: () => void }) {
  const t = useT();
  return (
    <PathDialog title={t('studyEarly')} description={title} onClose={onClose}>
      {(close) => <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="quiet" onClick={close}>{t('studyLater')}</button>
        <Link to={href} className="cta">{t('studyAnyway')}</Link>
      </div>}
    </PathDialog>
  );
}
