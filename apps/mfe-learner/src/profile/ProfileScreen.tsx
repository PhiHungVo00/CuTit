import { useMemo, type MouseEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { computeStreak, useLearner } from '@vietlearning/state';
import { useProgress } from '@vietlearning/state/progress';
import { CuIcon, CuSprite } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-learn.css';
import '@vietlearning/ui/cu-profile.css';
import { useT } from '../settings/i18n';
import { SignInInvite } from '../account/SignInInvite';
import { useFeedbackUnread } from '../feedback/useFeedbackUnread';
import { useChatUnread } from './useChatUnread';
import { AvatarEditor } from './AvatarEditor';

/** Thẻ "đã thuộc": đã lặp đúng từ 3 lần (SM-2 repetitions >= 3) */
const MASTERED_REPS = 3;

function Stat({ icon, label, value }: { icon: string; label: string; value: string }) {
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

/** Hồ sơ theo bản thiết kế "hộ chiếu": đầu trang + thẻ hộ chiếu (4 số liệu, lối vào). Dữ liệu offline trên máy. */
/** `messagesEnabled`: Host bật dòng Tin nhắn (Dự án 4); mfe-learner không biết gì về mfe-social, chỉ đi tới /tin-nhan. */
export function ProfileScreen({ messagesEnabled = false, avatarSaved = false }: { messagesEnabled?: boolean; avatarSaved?: boolean } = {}) {
  const t = useT();
  const navigate = useNavigate();
  const profile = useLearner((s) => s.profile);
  const activity = useLearner((s) => s.activity);
  const srs = useLearner((s) => s.srs);
  const { count: unread } = useFeedbackUnread();
  const chatUnread = useChatUnread();
  const badgeCount = useProgress((s) => Object.keys(s.badges).length);

  const streak = computeStreak(activity);
  const streakText = t(streak === 1 ? 'daysOne' : 'daysN', { n: streak });
  const minutes = useMemo(() => Math.round(Object.values(activity).reduce((a, b) => a + b, 0) / 60), [activity]);
  const words = useMemo(() => Object.values(srs).filter((c) => c.repetitions >= MASTERED_REPS).length, [srs]);

  const go = (to: string) => (e: MouseEvent<HTMLElement>) => {
    // Giữ href thật (mở tab mới/chuột giữa vẫn chạy); chạm thường thì điều hướng trong app
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  const row = (label: string, to: string, dot?: ReactNode) => (
    <Link className="quiet" to={to} onClick={go(to)}>
      {label}
      {dot}
    </Link>
  );
  // Chấm: có tin chưa đọc. Có chữ ẩn cho trình đọc màn hình, không chỉ báo bằng màu
  const dotOf = (on: boolean, label: string) =>
    on ? (
      <>
        <span aria-hidden="true" className="dot" />
        <span className="sr-only">{label}</span>
      </>
    ) : undefined;

  return (
    <div className="cu cu-screen">
      <CuSprite />
      <div className="workspace" data-zone="passport" data-screen="profile">
        <header className="app-head">
          <div>
            <p className="eyebrow">{t('profileEyebrow')}</p>
            <h1 id="view-title">{t('profileTitle')}</h1>
          </div>
          <Link className="pill amber streak-button" style={{ minHeight: 44 }} to="/tien-do" onClick={go('/tien-do')}>
            <CuIcon id="flag" />
            <span>{streakText}</span>
          </Link>
        </header>
        <SignInInvite always />
        <AvatarEditor saved={avatarSaved} />
        <section className="card profile-passport" aria-label={t('statsLabel')}>
          <header className="passport-head">
            <div className="profile-meta">
              <span className="avatar" aria-hidden="true">{t('passportInitials')}</span>
              <div>
                <p className="eyebrow">{t('passportEyebrow')}</p>
                <h2>{t('passportName')}</h2>
              </div>
            </div>
            <span className="seal" aria-hidden="true">
              <CuIcon id="stamp" />
            </span>
          </header>
          <ul aria-label={t('statsLabel')} className="passport-metrics">
            <Stat icon="flag" label={t('statStreak')} value={streakText} />
            <Stat icon="sun" label={t('statMinutes')} value={t('minutesN', { n: minutes })} />
            <Stat icon="checkmark" label={t('statWords')} value={String(words)} />
            <Stat icon="sparkle" label={t('statBadges')} value={String(badgeCount)} />
          </ul>
          <div className="replies profile-links">
            {row(t('rowProgress'), '/tien-do')}
            {row(t('rowFriends'), '/ban-be')}
            {row(profile.onboarded ? t('rowPlacementRedo') : t('rowPlacementDo'), '/bat-dau')}
            {messagesEnabled && row(t('rowMessages'), '/tin-nhan', dotOf(chatUnread > 0, t('rowMessagesDot')))}
            {row(t('rowFeedback'), '/gop-y', dotOf(unread > 0, t('rowFeedbackDot')))}
            {row(t('rowSettings'), '/cai-dat')}
          </div>
        </section>
      </div>
    </div>
  );
}
