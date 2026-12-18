import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useLearner } from '@vietlearning/state';
import { streakWithFreezes, useProgress } from '@vietlearning/state/progress';
import { CuIcon, CuSprite } from '@vietlearning/ui/cu';
import { LinkRow, Rows } from '../settings/parts';
import '@vietlearning/ui/cu-profile.css';
import { useT } from '../settings/i18n';
import { SignInInvite } from '../account/SignInInvite';
import { useFeedbackUnread } from '../feedback/useFeedbackUnread';
import { AvatarEditor } from './AvatarEditor';
import { ProfileInsights } from './ProfileInsights';

/** Thẻ "đã thuộc": đã lặp đúng từ 3 lần (SM-2 repetitions >= 3) */
const MASTERED_REPS = 3;

function Stat({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <li>
      {icon === 'flame' || icon === 'clock' ? (
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          {icon === 'flame' ? <path d="M12 2c.6 4-3.4 5.8-3.4 9.1L6.8 8.6A7 7 0 1 0 17.6 9c-.4 2-1.2 2.8-2 3.2C16.2 7.8 14.4 4.7 12 2Z" /> :
            <path d="M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20Zm0-15v5l3 2" />}
        </svg>
      ) : <CuIcon id={icon} />}
      <span>
        <small>{label}</small>
        <b>{value}</b>
      </span>
    </li>
  );
}

export function ProfileScreen({ avatarSaved = false, nameSaved = false }: { avatarSaved?: boolean; nameSaved?: boolean } = {}) {
  const t = useT();
  const profile = useLearner((s) => s.profile);
  const activity = useLearner((s) => s.activity);
  const xpByDay = useProgress((s) => s.xpByDay);
  const frozenDays = useProgress((s) => s.frozenDays);
  const srs = useLearner((s) => s.srs);
  const { count: unread } = useFeedbackUnread();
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
          <Link className="quiet profile-settings" to="/cai-dat" aria-label={t('rowSettings')}>
            <CuIcon id="gear" />
          </Link>
        </header>
        <AvatarEditor saved={avatarSaved} nameSaved={nameSaved} />
        <ul aria-label={t('statsLabel')} className="passport-metrics">
          <Stat icon="flame" label={t('statStreak')} value={streakText} />
          <Stat icon="clock" label={t('statMinutes')} value={t('minutesN', { n: minutes })} />
          <Stat icon="book" label={t('statWords')} value={String(words)} />
          <Stat icon="stamp" label={t('statBadges')} value={String(Object.keys(badges).length)} />
        </ul>
        <SignInInvite always />
        <ProfileInsights badges={badges} xpByDay={xpByDay} />
        <div className="card">
          <Rows label={t('profileTitle')}>
            <LinkRow icon="flag" label={t('rowProgress')} to="/tien-do" />
            <LinkRow icon="user" label={t('rowFriends')} to="/ban-be" />
            <LinkRow icon="book" label={t(profile.onboarded ? 'rowPlacementRedo' : 'rowPlacementDo')} to="/bat-dau" />
            <LinkRow icon="lock" label={t('group.quyen-rieng-tu')} to="/cai-dat/quyen-rieng-tu" />
            <LinkRow icon="chat" label={t('rowFeedback')} to="/gop-y">
              {unread > 0 && <>
                <span aria-hidden="true" className="dot" />
                <span className="sr-only">{t('rowFeedbackDot')}</span>
              </>}
            </LinkRow>
            <LinkRow icon="gear" label={t('rowSettings')} to="/cai-dat" />
          </Rows>
        </div>
      </div>
    </div>
  );
}
