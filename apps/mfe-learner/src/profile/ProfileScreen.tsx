import { lazy, Suspense, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useLearner } from '@vietlearning/state';
import { streakWithFreezes, useProgress } from '@vietlearning/state/progress';
import { CuIcon, CuSprite } from '@vietlearning/ui/cu';
import { LinkRow, Rows } from '../settings/parts';
import '@vietlearning/ui/cu-profile.css';
import { useT } from '../settings/i18n';
import { useFeedbackUnread } from '../feedback/useFeedbackUnread';
import { AvatarEditor } from './AvatarEditor';
import { ProfileInsights } from './ProfileInsights';

const ProfileNotices = lazy(() => import('./ProfileNotices'));

/** Thẻ "đã thuộc": đã lặp đúng từ 3 lần (SM-2 repetitions >= 3) */
const MASTERED_REPS = 3;

function Stat({ icon, label, value }: { icon: 'flag' | 'clock' | 'book' | 'stamp'; label: string; value: string }) {
  return (
    <li>
      <CuIcon id={icon} />
      <span>
        <small>{label}</small>
        <b>{value}</b>
      </span>
    </li>
  );
}

export function ProfileScreen({ avatarSaved = false, nameSaved = false }: { avatarSaved?: boolean; nameSaved?: boolean } = {}) {
  const t = useT();
  const activity = useLearner((s) => s.activity);
  const xpByDay = useProgress((s) => s.xpByDay);
  const frozenDays = useProgress((s) => s.frozenDays);
  const srs = useLearner((s) => s.srs);
  const { count: unread, profile, refresh } = useFeedbackUnread();
  const badges = useProgress((s) => s.badges);

  const streak = streakWithFreezes(activity, xpByDay, frozenDays);
  const streakText = t(streak === 1 ? 'daysOne' : 'daysN', { n: streak });
  const minutes = useMemo(() => Math.round(Object.values(activity).reduce((a, b) => a + b, 0) / 60), [activity]);
  const words = useMemo(() => Object.values(srs).filter((c) => c.repetitions >= MASTERED_REPS).length, [srs]);

  return (
    <div className="cu cu-screen">
      <CuSprite />
      <div className="workspace" data-zone="passport" data-screen="profile">
        <header className="app-head">
          <h1 id="view-title">{t('profileTitle')}</h1>
          <Link data-tour="profile-settings" className="quiet profile-settings" to="/cai-dat" aria-label={t('rowSettings')}>
            <CuIcon id="gear" />
          </Link>
        </header>
        {profile > 0 && <Suspense fallback={null}><ProfileNotices key={profile} onChange={refresh} /></Suspense>}
        <AvatarEditor saved={avatarSaved} nameSaved={nameSaved} onPhoto={refresh} />
        <Link data-tour="profile-progress" to="/tien-do" className="passport-metrics-link block rounded-xl">
          <span className="sr-only">{t('statsProgress')}</span>
          <ul aria-label={t('statsLabel')} className="passport-metrics">
            <Stat icon="flag" label={t('statStreak')} value={streakText} />
            <Stat icon="clock" label={t('statMinutes')} value={t('minutesN', { n: minutes })} />
            <Stat icon="book" label={t('statWords')} value={String(words)} />
            <Stat icon="stamp" label={t('statBadges')} value={String(Object.keys(badges).length)} />
          </ul>
        </Link>
        <ProfileInsights badges={badges} xpByDay={xpByDay} />
        <div className="card">
          <Rows label={t('profileTitle')}>
            <LinkRow icon="flag" label={t('rowProgress')} to="/tien-do" />
            <LinkRow icon="sparkle" label={t('rowCompete')} to="/thi-dua" />
            <LinkRow icon="chat" label={t('rowHelp')} to="/tro-giup">
              {unread > 0 && <>
                <span aria-hidden="true" className="dot" />
                <span className="sr-only">{t('rowFeedbackDot')}</span>
              </>}
            </LinkRow>
          </Rows>
        </div>
      </div>
    </div>
  );
}
