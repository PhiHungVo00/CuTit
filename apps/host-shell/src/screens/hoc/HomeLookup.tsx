import { Link } from 'react-router-dom';
import { ListRow } from '@vietlearning/ui';
import { defineMessages } from '@vietlearning/state';
import { prefetchPath } from '../../routes';
import { useTransitionNavigate } from '../../shell/useTransitionNavigate';

const { useT } = defineMessages(
  {
    lookup: 'Tra cứu',
    xungHo: 'Ma trận xưng hô',
    vanHoa: 'Cẩm nang văn hóa',
    phuongNgu: 'Phương ngữ 3 miền',
    onboardTitle: 'Lần đầu học cùng Cu Tít?',
    onboardBody: 'Làm quen 1 phút và xếp lớp để bài học vừa sức bạn.'
  },
  {
    lookup: 'Look up',
    xungHo: 'Pronoun matrix',
    vanHoa: 'Culture guide',
    phuongNgu: 'Dialects of 3 regions',
    onboardTitle: 'New to Cu Tít?',
    onboardBody: 'Take a 1-minute intro and placement test so lessons match your level.'
  }
);

const LOOKUPS = [
  { path: '/xung-ho', key: 'xungHo' },
  { path: '/van-hoa', key: 'vanHoa' },
  { path: '/phuong-ngu', key: 'phuongNgu' }
] as const;

const ONBOARDING = '/bat-dau';
const prefetchOnboarding = () => prefetchPath(ONBOARDING);

/** Lời mời làm quen và lối vào tra cứu ở cuối tab Học. Chung khối chờ với lộ trình. */
export default function HomeLookup({ showOnboarding }: { showOnboarding: boolean }) {
  const t = useT();
  const go = useTransitionNavigate();
  return (
    <>
      {showOnboarding && (
        <Link className="onboard-banner" to={ONBOARDING} onPointerDown={prefetchOnboarding} onFocus={prefetchOnboarding}>
          <span aria-hidden="true">🌱</span>
          <span>
            <strong>{t('onboardTitle')}</strong>
            <br />
            {t('onboardBody')}
          </span>
        </Link>
      )}
      <h2 className="lookup-title">{t('lookup')}</h2>
      <div className="list-card">
        {LOOKUPS.map(({ path, key }) => (
          <div key={path} onPointerDown={() => prefetchPath(path)}>
            <ListRow
              icon="hoc"
              label={t(key)}
              to={path}
              onClick={(e) => {
                e.preventDefault();
                go(path);
              }}
            />
          </div>
        ))}
      </div>
    </>
  );
}
