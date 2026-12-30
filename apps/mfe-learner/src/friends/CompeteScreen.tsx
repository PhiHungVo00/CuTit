/// <reference types="vite/client" />
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FriendsResponse } from '@vietlearning/contracts/api';
import { dayKey, defineMessages } from '@vietlearning/state';
import { EmptyState } from '@vietlearning/ui';
import { CuIcon, CuSocialScreen } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-social.css';
import { gatewayApi, type FriendsApi } from './FriendsPanel';

const ChallengePanel = lazy(() => import('./ChallengePanel'));
const PrivateEventsPanel = lazy(() => import('./PrivateEventsPanel'));
const VerifiedXpPanel = lazy(() => import('./VerifiedXpPanel'));
const DiligencePanel = lazy(() => import('./DiligencePanel'));

/** Giữ trùng tên sự kiện với FriendsPanel.tsx và mfe-social/src/friends/Discovery.tsx */
const CHANGED = 'becutit:friends-changed';

const { useT } = defineMessages(
  {
    eyebrow: 'Trò chơi và xếp hạng',
    title: 'Thi đua',
    backFriends: 'Bạn bè',
    loading: 'Đang tải…',
    offline: 'Phần thi đua cần mạng. Hãy thử lại khi có mạng.',
    failed: 'Chưa tải được, hãy thử lại.',
    retry: 'Thử lại',
    nameSetup: 'Đặt tên hiển thị trong Hồ sơ để tham gia thử thách và xếp hạng cùng bạn.',
    nameSetupLink: 'Mở Hồ sơ để đặt tên',
    emptyTitle: 'Chưa có bạn để thi đua',
    emptyBody: 'Kết bạn trước để cùng thử thách từ vựng, giữ chuỗi ngày và so XP đã xác minh.',
    findFriends: 'Tìm và kết bạn',
    allOffTitle: 'Thi đua tạm đóng',
    allOffBody: 'Các hoạt động thi đua hiện chưa mở cho phiên bản này. Bạn vẫn có thể học cùng bạn ở màn Bạn bè.',
    challengeTitle: 'Thử thách từ vựng',
    howChallenge: 'Mời một bạn cùng trả lời 5 câu từ vựng giống nhau trong 24 giờ, chỉ hai bạn thấy điểm sau khi cả hai nộp.',
    eventsTitle: 'Sự kiện nhóm',
    howEvents: 'Tham gia sự kiện mở trong nhóm chat của bạn, làm 5 câu 1 lượt và xem bảng điểm khi sự kiện kết thúc.',
    openMessages: 'Mở Tin nhắn nhóm',
    xpTitle: 'Chăm chỉ',
    howXp: 'Cùng bật chia sẻ để so XP tuần và chuỗi đã xác minh từ bài học trực tuyến với bạn bè.',
    openLesson: 'Học để tích XP',
    streakTitle: 'Chuỗi cùng bạn',
    howStreak: 'Mời bạn cùng hoàn tất ít nhất một bài thường trực tuyến mỗi ngày để nối chuỗi chung.',
  },
  {
    eyebrow: 'Games and rankings',
    title: 'Compete',
    backFriends: 'Friends',
    loading: 'Loading…',
    offline: 'Compete needs the internet. Please try again when you are online.',
    failed: 'Couldn’t load, please try again.',
    retry: 'Try again',
    nameSetup: 'Set your display name in Profile to join challenges and rankings with friends.',
    nameSetupLink: 'Open Profile to set a name',
    emptyTitle: 'No friends to compete with yet',
    emptyBody: 'Add a friend first to play vocabulary challenges, keep a shared streak and compare verified XP.',
    findFriends: 'Find and add friends',
    allOffTitle: 'Compete is not available yet',
    allOffBody: 'Competitive activities are currently turned off in this build. You can still study together in Friends.',
    challengeTitle: 'Vocabulary challenge',
    howChallenge: 'Invite a friend to answer the same 5 vocabulary questions within 24 hours; only you two see the scores after both submit.',
    eventsTitle: 'Group events',
    howEvents: 'Join open events from your chat groups, play one 5-question round and view standings after the event ends.',
    openMessages: 'Open group messages',
    xpTitle: 'Study habits',
    howXp: 'Opt in together to compare weekly verified XP and streaks from online lessons with friends.',
    openLesson: 'Study to earn XP',
    streakTitle: 'Friend Streak',
    howStreak: 'Invite a friend to each finish one regular online lesson on the same day to grow a shared streak.',
  }
);

/**
 * Màn riêng "Thi đua" (/thi-dua): ghép lại 4 khối sẵn có (ChallengePanel, PrivateEventsPanel,
 * VerifiedXpPanel, DiligencePanel), giữ nguyên logic và cờ VITE_*. Không lồng thẻ trong thẻ.
 */
export function CompeteScreen({ api = gatewayApi, messagingEnabled = false }: { api?: FriendsApi; messagingEnabled?: boolean }) {
  const t = useT();
  const challengeOn = messagingEnabled && import.meta.env.VITE_FRIEND_CHALLENGES_ENABLED === 'true';
  const eventsOn = messagingEnabled && import.meta.env.VITE_PRIVATE_EVENTS_ENABLED === 'true';
  const diligenceOn = messagingEnabled && import.meta.env.VITE_CHAT_ENABLED === 'true' &&
    import.meta.env.VITE_DILIGENCE_ENABLED === 'true';

  const [data, setData] = useState<FriendsResponse | null>(null);
  const [load, setLoad] = useState<'loading' | 'ok' | 'error'>('loading');
  const [loadOffline, setLoadOffline] = useState(false);
  const alive = useRef(true);

  const refresh = async () => {
    try {
      const d = await api.list(dayKey(new Date()));
      if (!alive.current) return;
      setData(d);
      setLoad('ok');
    } catch (e) {
      if (!alive.current) return;
      const x = e as { kind?: string };
      setLoadOffline(x?.kind === 'offline' || x?.kind === 'timeout');
      setLoad('error');
    }
  };

  useEffect(() => {
    alive.current = true;
    void refresh();
    const changed = () => void refresh();
    window.addEventListener(CHANGED, changed);
    return () => {
      alive.current = false;
      window.removeEventListener(CHANGED, changed);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  const back = (
    <Link to="/ban-be" className="quiet detail-back">
      <CuIcon id="back" className="size-5" />
      {t('backFriends')}
    </Link>
  );

  const anyFlagOn = challengeOn || eventsOn || diligenceOn;
  const showVerifiedXp = diligenceOn || data?.verifiedXpShared === true;
  const showDiligence = diligenceOn || data?.diligenceShared === true;
  const anyEnabled = anyFlagOn || showVerifiedXp || showDiligence;

  return (
    <CuSocialScreen zone="friends" eyebrow={t('eyebrow')} title={t('title')}>
      {back}
      {load === 'loading' && <EmptyState mood="suy-nghi" size={80} title={t('loading')} />}
      {load === 'error' && (
        <EmptyState
          mood={loadOffline ? 'ngu' : 'buon'}
          tone="error"
          size={80}
          title={t(loadOffline ? 'offline' : 'failed')}
          action={
            <button type="button" className="quiet block" onClick={() => (setLoad('loading'), void refresh())}>
              {t('retry')}
            </button>
          }
        />
      )}
      {load === 'ok' && data && !data.displayName && (
        <section className="card stack">
          <p className="note">{t('nameSetup')}</p>
          <Link className="cta" to="/ho-so/ten-hien-thi" state={{ returnTo: '/thi-dua' }}>{t('nameSetupLink')}</Link>
        </section>
      )}
      {load === 'ok' && data && data.displayName && !anyEnabled && (
        <EmptyState
          mood="suy-nghi"
          size={112}
          title={t('allOffTitle')}
          body={t('allOffBody')}
          action={<Link to="/ban-be" className="cta">{t('backFriends')}</Link>}
        />
      )}
      {load === 'ok' && data && data.displayName && anyEnabled && (
        <div className="stack">
          {anyFlagOn && data.friends.length === 0 && (
            <EmptyState
              mood="chao"
              size={112}
              title={t('emptyTitle')}
              body={t('emptyBody')}
              action={<Link to="/ban-be/tim" className="cta">{t('findFriends')}</Link>}
            />
          )}

          {challengeOn && (
            data.friends.length > 0 ? (
              <div className="stack" data-testid="compete-challenge">
                <p className="note m-0">{t('howChallenge')}</p>
                <Suspense fallback={null}>
                  <ChallengePanel friends={data.friends} />
                </Suspense>
              </div>
            ) : (
              <section className="card stack" aria-label={t('challengeTitle')}>
                <h2 className="m-0">{t('challengeTitle')}</h2>
                <p className="note m-0">{t('howChallenge')}</p>
                <Link to="/ban-be/tim" className="quiet block">{t('findFriends')}</Link>
              </section>
            )
          )}

          {eventsOn && (
            data.friends.length > 0 ? (
              <div className="stack" data-testid="compete-events">
                <p className="note m-0">{t('howEvents')}</p>
                <Suspense fallback={null}>
                  <PrivateEventsPanel />
                </Suspense>
                <Link to="/tin-nhan" className="quiet block">{t('openMessages')}</Link>
              </div>
            ) : (
              <section className="card stack" aria-label={t('eventsTitle')}>
                <h2 className="m-0">{t('eventsTitle')}</h2>
                <p className="note m-0">{t('howEvents')}</p>
                <Link to="/tin-nhan" className="quiet block">{t('openMessages')}</Link>
              </section>
            )
          )}

          {showVerifiedXp && (
            diligenceOn && data.friends.length > 0 ? (
              <div className="stack" data-testid="compete-verified-xp">
                <p className="note m-0">{t('howXp')}</p>
                <Suspense fallback={null}>
                  <VerifiedXpPanel name={data.displayName} friends={data.friends} enabled />
                </Suspense>
              </div>
            ) : data.verifiedXpShared ? (
              <div className="stack" data-testid="compete-verified-xp">
                {diligenceOn && <p className="note m-0">{t('howXp')}</p>}
                <Suspense fallback={null}>
                  <VerifiedXpPanel name={data.displayName} friends={data.friends} enabled={diligenceOn} />
                </Suspense>
              </div>
            ) : (
              <section className="card stack" aria-label={t('xpTitle')}>
                <h2 className="m-0">{t('xpTitle')}</h2>
                <p className="note m-0">{t('howXp')}</p>
                <Link to="/" className="quiet block">{t('openLesson')}</Link>
              </section>
            )
          )}

          {showDiligence && (
            diligenceOn && data.friends.length > 0 ? (
              <div className="stack" data-testid="compete-diligence">
                <p className="note m-0">{t('howStreak')}</p>
                <Suspense fallback={null}>
                  <DiligencePanel friends={data.friends} enabled />
                </Suspense>
              </div>
            ) : data.diligenceShared && data.friends.length > 0 ? (
              <div className="stack" data-testid="compete-diligence">
                <Suspense fallback={null}>
                  <DiligencePanel friends={data.friends} enabled={false} />
                </Suspense>
              </div>
            ) : diligenceOn ? (
              <section className="card stack" aria-label={t('streakTitle')}>
                <h2 className="m-0">{t('streakTitle')}</h2>
                <p className="note m-0">{t('howStreak')}</p>
                <Link to="/ban-be/tim" className="quiet block">{t('findFriends')}</Link>
              </section>
            ) : null
          )}
        </div>
      )}
    </CuSocialScreen>
  );
}

export default CompeteScreen;
