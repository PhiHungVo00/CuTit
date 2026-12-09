import { CuIcon, CU_POSE } from '@vietlearning/ui/cu';
import { PracticeFrame } from '@vietlearning/ui/cu-practice';
import '@vietlearning/ui/cu-learn.css';
import '@vietlearning/ui/cu-practice.css';
import { prefetchPath } from '../../routes';
import { useTransitionNavigate } from '../../shell/useTransitionNavigate';
import { useT } from './exploreI18n';

type Card = { path: string; key: 'on-tap' | 'phong-thanh' | 'phat-am' | 'luyen-tap' | 'phuong-ngu' | 'xung-ho'; icon: 'repeat' | 'mic' | 'flag' | 'book'; tab: 'tabReview' | 'tabTone' | 'tabLookup' };
const CARDS: Card[] = [
  { path: '/on-tap', key: 'on-tap', icon: 'repeat', tab: 'tabReview' },
  { path: '/phong-thanh', key: 'phong-thanh', icon: 'mic', tab: 'tabTone' },
  { path: '/phat-am', key: 'phat-am', icon: 'mic', tab: 'tabTone' },
  { path: '/luyen-tap', key: 'luyen-tap', icon: 'repeat', tab: 'tabReview' },
  { path: '/phuong-ngu', key: 'phuong-ngu', icon: 'flag', tab: 'tabLookup' },
  { path: '/xung-ho', key: 'xung-ho', icon: 'book', tab: 'tabLookup' }
];

/** Tab Luyện tập /luyen-tap-chung theo prototype: thẻ sổ ôn (Ghép câu) + lưới lối vào các cách luyện. Chunk lazy. */
export default function PracticeHub() {
  const t = useT();
  const go = useTransitionNavigate();
  const open = (path: string) => (e: { preventDefault(): void }) => {
    e.preventDefault();
    go(path);
  };
  return (
    <PracticeFrame eyebrow={t('exploreEyebrow')} title={t('exploreTitle')}>
      <section className="practice-hero card with-mascot notebook">
        <div>
          <p className="eyebrow">{t('heroEyebrow')}</p>
          <h2>{t('heroTitle')}</h2>
          <p>{t('heroCopy')}</p>
          <a className="cta" href="/ghep-cau" onPointerDown={() => prefetchPath('/ghep-cau')} onClick={open('/ghep-cau')}>
            {t('heroCta')}
          </a>
        </div>
        <img className="cast cutit" src={CU_POSE.think} alt="" width="134" height="134" decoding="async" />
      </section>
      <div className="grid">
        {CARDS.map(({ path, key, icon, tab }) => (
          <article key={path} className="feature card feature-leaf">
            <div className="feature-tab">
              <CuIcon id={icon} />
              <span>{t(tab)}</span>
            </div>
            <h2>{t(`${key}.label`)}</h2>
            <p>{t(`${key}.desc`)}</p>
            <a className="text-btn" href={path} onPointerDown={() => prefetchPath(path)} onClick={open(path)}>
              {t(`${key}.cta`)} ↗
            </a>
          </article>
        ))}
      </div>
    </PracticeFrame>
  );
}
