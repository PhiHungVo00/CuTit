import { Link, useLocation } from 'react-router-dom';
import { useAppPageText } from '../../content/useAppPageText';
import { CuFrame, CuIcon } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import { useChatEnabled } from '../../social/chatAvailability';
import './learner-guide.css';

type Key = Parameters<ReturnType<typeof useAppPageText<'page-guide'>>>[0];
const TOPICS = [
  { id: 'learn', icon: 'book', text: 'learnText', links: [] },
  { id: 'practice', icon: 'repeat', text: 'practiceText', links: [['/luyen-tap-chung', 'drills'], ['/on-tap', 'review'], ['/phat-am', 'tones']] },
  { id: 'helper', icon: 'chat', text: 'helperText', links: [['/hoi-thoai', 'ask']] },
  { id: 'friends', icon: 'people', text: 'friendsText', links: [['/ban-be', 'friendsOpen']] },
  { id: 'profile', icon: 'user', text: 'profileText', links: [['/ho-so', 'profileOpen'], ['/cai-dat', 'settings'], ['/gop-y', 'feedback']] }
] as const satisfies ReadonlyArray<{ id: Key; icon: string; text: Key; links: ReadonlyArray<readonly [string, Key]> }>;

/** Trang giới thiệu tĩnh: không đọc hồ sơ/token, không hỏi quyền hay khởi động phiên. */
export default function LearnerGuideRoute() {
  const chatEnabled = useChatEnabled();
  const t = useAppPageText('page-guide');
  const { state } = useLocation();
  const firstVisit = state?.fromWelcome === true;
  const fromHelp = state?.fromHelp === true;
  const back = firstVisit ? undefined : <Link className="quiet detail-back inline-flex items-center" to={fromHelp ? "/tro-giup" : "/cai-dat"}>
    <span aria-hidden="true">← </span>{t(fromHelp ? 'backHelp' : 'backSettings')}
  </Link>;
  return (
    <div className="learner-guide">
      <CuFrame zone="passport" eyebrow={t('eyebrow')} title={t('title')} back={back}>
        <div className="mb-4 grid justify-items-start gap-2">
          <p className="text-ink-soft">{t('lead')}</p>
          <div className="flex flex-wrap gap-2">
            <Link className="cta" to="/" replace={firstVisit}>{t('start')} <CuIcon id="back" viewBox="0 0 24 24" className="size-[1em]! rotate-180" /></Link>
            <Link className="quiet inline-flex items-center" to="/" state={{ learnerTour: true }}>{t('tour')}</Link>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {TOPICS.map(({ id, icon, text, links }) => (
            <section className="card grid min-w-0 gap-2" key={id} aria-labelledby={`guide-${id}`}>
              <h2 id={`guide-${id}`} className="flex items-center gap-2"><CuIcon id={icon} className="h-6 w-6 shrink-0" />{t(id)}</h2>
              <p>{t(text)}</p>
              {id === 'friends' && chatEnabled && <p data-guide-messages>{t('messaging')}</p>}
              {links.length > 0 && <ul className="m-0 list-none p-0">{links.map(([path, key]) => <li key={path}><Link className="inline-flex min-h-11 items-center font-bold underline" to={path}>{t(key)}</Link></li>)}</ul>}
            </section>
          ))}
        </div>
        <p className="mt-3 text-sm text-ink-soft">{t('repeat')}</p>
      </CuFrame>
    </div>
  );
}
