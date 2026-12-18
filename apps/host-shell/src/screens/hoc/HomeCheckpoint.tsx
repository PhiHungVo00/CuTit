import { useSyncExternalStore, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '@vietlearning/ui';
import { CU_CAST, CuIcon } from '@vietlearning/ui/cu';
import { defineMessages } from '@vietlearning/state';

const { useT } = defineMessages(
  { station: 'TRẠM CU TÍT', progress: 'Xem tiến độ', subtitle: 'Thời gian học và kỹ năng', newcomer: 'Mới đến xóm?', placement: 'Xếp lớp' },
  { station: 'CU TÍT’S CHECKPOINT', progress: 'Study progress', subtitle: 'Study time and skills', newcomer: 'New to the village?', placement: 'Find your level' }
);

/** Only the wide three-column shell has room for the separate illustration and placement branch. */
const WIDE = '(min-width: 1041px)';
const subscribe = (notify: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};
const desktop = () => window.matchMedia(WIDE).matches;
const serverDesktop = () => false;

function Prop({ id, style }: { id: string; style: CSSProperties }) {
  return <svg viewBox="0 0 100 82" aria-hidden="true" focusable="false" style={style}><use href={'#cu-' + id + '-prop'} /></svg>;
}

export default function HomeCheckpoint({ showPlacement }: { showPlacement: boolean }) {
  const t = useT();
  const wide = useSyncExternalStore(subscribe, desktop, serverDesktop);
  return (
    <div data-tram-cu-tit>
      <div aria-hidden="true" style={{ width: 10, height: 16, margin: wide ? '0 0 0 58px' : '0 0 0 24px', borderRight: '2px dashed #9b815c' }} />
      <div style={{
        position: 'relative', isolation: 'isolate', display: 'grid', alignItems: 'center', gap: wide ? 16 : 4,
        gridTemplateColumns: wide ? (showPlacement ? '145px minmax(0, 1fr) auto' : '145px minmax(0, 1fr)') : 'minmax(0, 1fr)',
        background: '#f4ecd4', border: '1px solid #b9be9d', borderRadius: 17, padding: wide ? 12 : 9, boxShadow: '0 3px #ddd1ad'
      }}>
        <span aria-hidden="true" style={{ position: 'absolute', top: -5, left: wide ? 62 : 27, width: 10, height: 10, borderRadius: '50%', background: '#52846a', border: '2px solid #fff8e9' }} />
        <span aria-hidden="true" style={{ position: 'absolute', inset: 4, border: '1px dashed #c7b48d', borderRadius: 13, zIndex: -1 }} />
        {wide && (
          <div aria-hidden="true" style={{ position: 'relative', height: 82 }}>
            <Prop id="village" style={{ position: 'absolute', width: 78, height: 67, bottom: 4, left: 5 }} />
            <Prop id="lotus" style={{ position: 'absolute', width: 42, height: 35, bottom: -2, left: 0 }} />
            <img src={CU_CAST.coach} loading="lazy" decoding="async" alt="" width={72} height={72} style={{ position: 'absolute', bottom: 0, left: 63, objectFit: 'contain' }} />
          </div>
        )}
        {!wide && showPlacement && <Prop id="lotus" style={{ position: 'absolute', width: 50, height: 42, bottom: 1, right: 8, opacity: 0.5, zIndex: -1 }} />}
        <Link to="/tien-do" aria-label={t('progress')} style={{
          display: 'grid', alignItems: 'center', gap: 9, gridTemplateColumns: '43px minmax(0, 1fr) 32px',
          minHeight: wide ? 77 : 70, borderRadius: 12, padding: '8px 9px', background: '#fff8e9',
          border: '1px solid #b4a779', color: '#244737', textDecoration: 'none', boxShadow: '0 3px #decfa8'
        }}>
          <span aria-hidden="true" style={{ display: 'grid', placeItems: 'center', width: 43, height: 43, background: '#f6e2a4', border: '1px solid #cbb47d', borderRadius: 13, boxShadow: '0 2px #cfb882' }}>
            <Prop id="card-book" style={{ width: 31, height: 31 }} />
          </span>
          <span>
            <span style={{ display: 'block', color: '#42604a', fontSize: 9, letterSpacing: '0.09em', fontWeight: 800 }}>{t('station')}</span>
            <strong style={{ display: 'block', fontFamily: 'var(--display)', fontSize: wide ? 25 : 22, lineHeight: 1.1, letterSpacing: '-0.02em' }}>{t('progress')}</strong>
            <span style={{ display: 'block', color: '#4f5c48', fontSize: 10, marginTop: 3 }}>{t('subtitle')}</span>
          </span>
          <span aria-hidden="true" style={{ width: 32, height: 32, display: 'grid', placeItems: 'center', borderRadius: 11, color: '#fff8ed', background: '#286344' }}>
            <Icon name="mui-ten-phai" size={21} />
          </span>
        </Link>
        {showPlacement && (
          <div style={{ display: 'flex', flexDirection: wide ? 'column' : 'row', alignItems: wide ? 'flex-start' : 'center', gap: wide ? 0 : 5,
            paddingLeft: wide ? 12 : 6, borderLeft: wide ? '1px dashed #a48b63' : undefined, color: '#405641', fontSize: 11 }}>
            <span>{t('newcomer')}</span>
            <Link to="/bat-dau" className="inline-flex min-h-11 items-center font-bold underline" style={{ color: '#286344' }}>
              {t('placement')} <CuIcon id="back" viewBox="0 0 24 24" className="ml-1 size-[1em]! rotate-180" />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
