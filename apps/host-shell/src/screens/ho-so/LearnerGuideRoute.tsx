import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAppPageText } from '../../content/useAppPageText';
import { CuFrame, CuIcon } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import { useChatEnabled } from '../../social/chatAvailability';
import { isNativeApp } from '../../native/platform';
import './learner-guide.css';

type Key = Parameters<ReturnType<typeof useAppPageText<'page-guide'>>>[0];
type Topic = {
  key: Extract<Key, `topic${string}`>;
  to?: string;
  replay?: true | 'home';
  requiresChat?: boolean;
  dailyQuestPreview?: boolean;
};

const GROUPS: ReadonlyArray<{ title: Key; topics: readonly Topic[] }> = [
  { title: 'learn', topics: [
    { key: 'topicPath', to: '/', replay: 'home' },
    { key: 'topicLesson', to: '/bai-hoc/u0al1', replay: true },
    { key: 'topicTestOut', to: '/' },
    { key: 'topicPlacement', to: '/bat-dau' },
    { key: 'topicProgress', to: '/tien-do' },
    { key: 'topicDailyQuest', to: '/on-tap/nhiem-vu', dailyQuestPreview: true },
  ] },
  { title: 'practice', topics: [
    { key: 'topicPracticeHub', to: '/luyen-tap-chung', replay: true },
    { key: 'topicReview', to: '/on-tap', replay: true },
    { key: 'topicToneLab', to: '/phat-am', replay: true },
    { key: 'topicToneGym', to: '/phong-thanh' },
    { key: 'topicSentence', to: '/ghep-cau', replay: true },
    { key: 'topicDrill', to: '/luyen-tap' },
  ] },
  { title: 'groupLookup', topics: [
    { key: 'topicDialect', to: '/phuong-ngu' },
    { key: 'topicHonorific', to: '/xung-ho', replay: true },
    { key: 'topicCulture', to: '/van-hoa' },
  ] },
  { title: 'helper', topics: [
    { key: 'topicChat', to: '/hoi-thoai', replay: true },
    { key: 'topicRoleplay', to: '/nhap-vai', replay: true },
    { key: 'topicVoice', to: '/hoi-thoai' },
    { key: 'topicVideo', to: '/hoi-thoai' },
    { key: 'topicPhoto', to: '/hoi-thoai' },
  ] },
  { title: 'friends', topics: [
    { key: 'topicInvite', to: '/ban-be', replay: true },
    { key: 'topicFind', to: '/ban-be/tim' },
    { key: 'topicEnterCode', to: '/moi' },
    { key: 'topicMessages', to: '/tin-nhan', requiresChat: true },
    { key: 'topicGroups', to: '/tin-nhan/moi', requiresChat: true },
    { key: 'topicFriendCall', to: '/tin-nhan', requiresChat: true },
    { key: 'topicSafety', to: '/tin-nhan', requiresChat: true },
    { key: 'topicCompete', to: '/thi-dua' },
    { key: 'topicChallenge', to: '/ban-be' },
    { key: 'topicFriendProgress', to: '/ban-be' },
    { key: 'topicEvents', to: '/ban-be' },
  ] },
  { title: 'profile', topics: [
    { key: 'topicProfile', to: '/ho-so', replay: true },
    { key: 'topicAvatar', to: '/ho-so/nhan-vat' },
    { key: 'topicName', to: '/ho-so/ten-hien-thi' },
    { key: 'topicSignIn', to: '/dang-nhap' },
    { key: 'topicBackup', to: '/cai-dat/tai-khoan' },
    { key: 'topicSettings', to: '/cai-dat' },
    { key: 'topicLanguage', to: '/cai-dat/ngon-ngu' },
    { key: 'topicStudySettings', to: '/cai-dat/hoc' },
    { key: 'topicAppearance', to: '/cai-dat/giao-dien' },
    { key: 'topicSound', to: '/cai-dat/am-thanh' },
    { key: 'topicMotion', to: '/cai-dat/chuyen-dong' },
    { key: 'topicReminders', to: '/' },
    { key: 'topicNotifications', to: '/cai-dat/quyen-rieng-tu' },
    { key: 'topicUpdate', to: '/cai-dat' },
  ] },
  { title: 'groupHelp', topics: [
    { key: 'topicHelp', to: '/tro-giup' },
    { key: 'topicFeedback', to: '/gop-y' },
    { key: 'topicFeedbackHistory', to: '/gop-y/cua-toi' },
    { key: 'topicInbox', to: '/thong-bao' },
    { key: 'topicPrivacy', to: '/quyen-rieng-tu' },
    { key: 'topicDelete', to: '/xoa-tai-khoan' },
    { key: 'topicTerms', to: '/dieu-khoan' },
    { key: 'topicStatus', to: '/tinh-trang' },
    { key: 'topicLocked' },
  ] },
];

function fold(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

export default function LearnerGuideRoute() {
  const chatEnabled = useChatEnabled();
  const t = useAppPageText('page-guide');
  const { state } = useLocation();
  const [query, setQuery] = useState('');
  const firstVisit = state?.fromWelcome === true;
  const fromHelp = state?.fromHelp === true;
  const back = firstVisit ? undefined : (
    <Link className="quiet detail-back inline-flex items-center" to={fromHelp ? '/tro-giup' : '/cai-dat'}>
      <span aria-hidden="true">← </span>{t(fromHelp ? 'backHelp' : 'backSettings')}
    </Link>
  );
  const terms = fold(query).trim().split(/\s+/).filter(Boolean);
  const searching = terms.length > 0;
  const groups = GROUPS.map((group) => {
    const title = t(group.title);
    const topics = group.topics.flatMap((topic) => {
      if (topic.dailyQuestPreview && import.meta.env.VITE_DAILY_QUEST_PREVIEW !== 'true') return [];
      const copy = t(topic.key);
      const haystack = fold(`${title} ${copy}`);
      if (!terms.every((term) => haystack.includes(term))) return [];
      const [name, ...steps] = copy.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      return [{ ...topic, name, steps, replay: isNativeApp && topic.replay !== 'home' ? undefined : topic.replay }];
    });
    return { ...group, label: title, topics };
  }).filter((group) => group.topics.length > 0);
  const tours = groups.flatMap(({ topics }) => topics.filter((topic) => topic.replay));
  const reference = groups.map((group) => ({ ...group, topics: group.topics.filter((topic) => !topic.replay) }))
    .filter((group) => group.topics.length > 0);

  return (
    <div className="learner-guide">
      <CuFrame zone="passport" title={t('title')} back={back} steadyPanel>
        <div className="mb-4 grid min-w-0 gap-2">
          <label htmlFor="guide-search" className="font-bold">{t('search')}</label>
          <input id="guide-search" type="search" className="min-h-11 min-w-0 border px-3 py-2" value={query}
            onChange={(event) => setQuery(event.currentTarget.value)} />
        </div>
        <div className="wrap-anywhere">
          {!!tours.length && <section className="guide-tours mb-4" aria-labelledby="guide-tours-title">
            <h2 id="guide-tours-title" className="mb-2 font-extrabold">{t('tourList')}</h2>
            <ul>
              {tours.map(({ key, name, to, replay }) => (
                <li className="guide-rule border-t" key={key}>
                  <Link className="flex min-h-12 items-center justify-between gap-2 px-2 font-bold" to={to!}
                    state={replay === 'home' ? { learnerTour: true } : { screenTour: true }}>
                    {key === 'topicInvite' ? t('friends') : name}<CuIcon id="back" className="size-4 rotate-180" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>}
          {reference.map(({ title, label, topics }) => (
            <details className="guide-rule border-t" key={`${title}:${searching}`} open={searching || undefined}>
              <summary className="min-h-12 cursor-pointer py-3 font-extrabold">{label}</summary>
              {!chatEnabled && topics.some((topic) => topic.requiresChat) && (
                <p className="guide-inset py-2">{t('chatUnavailable')}</p>
              )}
              <ul>
                {topics.map(({ key, name, steps, to, requiresChat }) => (
                  <li className="guide-inset guide-rule border-t py-2" key={key}>
                    <details>
                      <summary className="min-h-11 cursor-pointer py-2">{name}</summary>
                      <ol className="mt-1">{steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
                      {to && (
                        <Link className="inline-flex min-h-11 items-center gap-2 px-2 font-bold underline" to={requiresChat && !chatEnabled ? '/ban-be' : to}
                          aria-label={`${t('open')} · ${name}`}>
                          {t('open')}
                          <CuIcon id="back" className="size-4 rotate-180" />
                        </Link>
                      )}
                    </details>
                  </li>
                ))}
              </ul>
            </details>
          ))}
          {groups.length === 0 && <p role="status">{t('noResults')}</p>}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link id="guide-start" className="cta" to="/" replace={firstVisit}>{t('start')}</Link>
        </div>
      </CuFrame>
    </div>
  );
}
