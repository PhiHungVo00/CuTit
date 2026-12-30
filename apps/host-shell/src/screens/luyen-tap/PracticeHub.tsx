import type { MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { CU_CAST, CuFrame, CuIcon } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import '@vietlearning/ui/cu-practice.css';
import { prefetchPath } from '../../routes';
import { useTransitionNavigate } from '../../shell/useTransitionNavigate';
import { useT } from './exploreI18n';

type Key = 'on-tap' | 'phat-am' | 'phong-thanh' | 'luyen-tap' | 'ghep-cau' | 'phuong-ngu' | 'xung-ho' | 'van-hoa';
type Tab = 'tabRepeat' | 'tabTone' | 'tabLookup' | 'tabBuild' | 'tabDrill';
/** Thẻ phụ (dưới thẻ chính "Ôn tập hôm nay"): biểu tượng + nhãn góc theo mẫu thiết kế */
const CARDS: { path: string; key: Key; icon: string; tab: Tab }[] = [
  { path: '/phat-am', key: 'phat-am', icon: 'mic', tab: 'tabTone' },
  { path: '/phong-thanh', key: 'phong-thanh', icon: 'mic', tab: 'tabTone' },
  { path: '/luyen-tap', key: 'luyen-tap', icon: 'flag', tab: 'tabDrill' },
  { path: '/ghep-cau', key: 'ghep-cau', icon: 'book', tab: 'tabBuild' },
  { path: '/phuong-ngu', key: 'phuong-ngu', icon: 'flag', tab: 'tabLookup' },
  { path: '/xung-ho', key: 'xung-ho', icon: 'book', tab: 'tabLookup' },
  { path: '/van-hoa', key: 'van-hoa', icon: 'stamp', tab: 'tabLookup' }
];

/** Tab Luyện tập /luyen-tap-chung: thẻ chính (ôn hôm nay) + các cách luyện khác, theo mẫu thiết kế. Chunk lazy. */
export default function PracticeHub() {
  const t = useT();
  const go = useTransitionNavigate();
  const nav = (path: string) => (e: MouseEvent) => {
    e.preventDefault();
    go(path);
  };
  const label = (key: Key) => t(`${key}.label`);
  const desc = (key: Key) => t(`${key}.desc`);
  return (
    <CuFrame zone="practice" eyebrow={t('practiceEyebrow')} title={t('exploreTitle')} folio={{ prop: 'card-book', label: t('practiceFolio') }}>
      <section className="practice-hero card with-mascot notebook" aria-labelledby="ct-hub-hero" onPointerDown={() => prefetchPath('/on-tap')}>
        <div>
          <p className="eyebrow">{t('heroKicker')}</p>
          <h2 id="ct-hub-hero">{label('on-tap')}</h2>
          <p>{desc('on-tap')}</p>
          <Link data-tour="practice-review" to="/on-tap" className="cta" onClick={nav('/on-tap')} aria-label={`${t('start')}: ${label('on-tap')}`}>
            {t('start')} <CuIcon id="back" viewBox="0 0 24 24" className="size-[1em]! rotate-180" />
          </Link>
        </div>
        <img className="cast" src={CU_CAST.think} alt="" width={134} height={134} />
      </section>
      <div className="grid">
        {CARDS.map(({ path, key, icon, tab }) => (
          <article key={path} data-tour={key} className="feature card feature-leaf" onPointerDown={() => prefetchPath(path)}>
            <div className="feature-tab">
              <CuIcon id={icon} viewBox="0 0 24 24" />
              <span>{t(tab)}</span>
            </div>
            <h2>{label(key)}</h2>
            <p>{desc(key)}</p>
            <Link to={path} className="text-btn" onClick={nav(path)} aria-label={`${t('open')}: ${label(key)}`}>
              {t('open')} <CuIcon id="back" viewBox="0 0 24 24" className="ml-1 size-[1em]! rotate-135" />
            </Link>
          </article>
        ))}
      </div>
    </CuFrame>
  );
}
