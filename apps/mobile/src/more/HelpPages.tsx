import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAppPageText } from '../content/useAppPageText';
import { gatewayBaseUrl } from '@vietlearning/api-client';
import { session } from '../auth/session';
import { useUiLanguage } from '../i18n';
import { DAILY_QUEST_PREVIEW } from '../lesson/DailyQuestReview';
import { useSocialChatAvailable } from '../friends/SocialRoutes';
import { isOnlineNow } from '../shell/networkStatus';
import {
  deleteAccountMessages,
  guideMessages,
  helpMessages,
  pagesMessages,
  privacyMessages,
} from '../i18n/help';
import { CuIcon } from '../ui/CuIcon';
import { theme } from '../theme';
import { DetailPage } from './DetailParts';
import { QuietButton, WebMockCard } from './WebControls';
import { checkStatus, type Status } from './statusCheck';
import type { SubRouteProps } from './index';

type GuideKey = Parameters<ReturnType<typeof guideMessages.useT>>[0];
type GuideTopic = {
  key: Extract<GuideKey, `topic${string}`>;
  to?: string;
  replay?: true | 'home';
  requiresChat?: boolean;
  dailyQuestPreview?: boolean;
};

// Khớp apps/host-shell/src/screens/ho-so/LearnerGuideRoute.tsx
const GUIDE_GROUPS: ReadonlyArray<{ title: GuideKey; topics: readonly GuideTopic[] }> = [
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

function foldGuide(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

export function GuidePage({ onBack, open, previousRoute, replace, route }: SubRouteProps) {
  const t = useAppPageText('page-guide', guideMessages.useT());
  const lang = useUiLanguage();
  const query = route?.split('?')[1] ?? '';
  const firstVisit = /(?:^|&)fromWelcome=1(?:&|$)/.test(query);
  const fromHelp = /(?:^|&)fromHelp=1(?:&|$)/.test(query);
  const backRoute = fromHelp ? '/tro-giup' : '/cai-dat';
  const goBack = () => {
    if (previousRoute?.split('?')[0] === backRoute) {
      onBack();
    } else if (replace) {
      replace(backRoute);
    } else {
      open(backRoute);
    }
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [openGroups, setOpenGroups] = useState<Partial<Record<GuideKey, boolean>>>({});
  const [openTopics, setOpenTopics] = useState<Partial<Record<string, boolean>>>({});
  const [hasSession, setHasSession] = useState(false);
  useEffect(() => {
    let active = true;
    void session
      .info()
      .then(info => {
        if (active && info) setHasSession(true);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  const chatEnabled = useSocialChatAvailable(hasSession) === true;

  const terms = foldGuide(searchQuery).trim().split(/\s+/).filter(Boolean);
  const searching = terms.length > 0;
  const groups = GUIDE_GROUPS.map(group => {
    const label = t(group.title);
    const topics = group.topics.flatMap(topic => {
      if (topic.dailyQuestPreview && !DAILY_QUEST_PREVIEW) return [];
      const copy = t(topic.key);
      const haystack = foldGuide(`${label} ${copy}`);
      if (!terms.every(term => haystack.includes(term))) return [];
      const [name, ...steps] = copy.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      return [{ ...topic, name: name ?? '', steps }];
    });
    return { ...group, label, topics };
  }).filter(group => group.topics.length > 0);
  const tours = groups.flatMap(({ topics }) => topics.filter(topic => topic.replay));
  const reference = groups
    .map(group => ({ ...group, topics: group.topics.filter(topic => !topic.replay) }))
    .filter(group => group.topics.length > 0);

  return (
    <DetailPage
      title={t('title')}
      eyebrow=""
      back={`← ${t(fromHelp ? 'backHelp' : 'backSettings')}`}
      hideBack={firstVisit}
      withArrowIcon={false}
      zone="passport"
      backTestID="guide-back"
      onBack={goBack}
    >
      <View style={styles.guideSearchWrap}>
        <Text style={styles.guideSearchLabel}>{t('search')}</Text>
        <View style={styles.guideField}>
          <TextInput
            testID="guide-search"
            accessibilityLabel={t('search')}
            style={[styles.guideSearchInput, searchFocused && styles.guideSearchFocused]}
            value={searchQuery}
            onChangeText={value => {
              if (Boolean(value.trim()) !== searching) {
                setOpenGroups({});
                setOpenTopics({});
              }
              setSearchQuery(value);
            }}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
          />
          {searchQuery.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={lang === 'en' ? 'Clear search' : 'Xóa tìm kiếm'}
              onPress={() => { setOpenGroups({}); setOpenTopics({}); setSearchQuery(''); }}
              style={styles.guideClear}
            >
              <Text style={styles.guideClearText}>×</Text>
            </Pressable>
          )}
        </View>
      </View>

      <View style={styles.guideList}>
        {tours.length > 0 ? (
          <View testID="guide-tours" style={styles.guideTours}>
            <Text accessibilityRole="header" style={styles.guideToursTitle}>
              {t('tourList')}
            </Text>
            {tours.map(({ key, name, to, replay }) => (
              <Pressable
                key={key}
                testID={`guide-tour-${key}`}
                accessibilityRole="button"
                accessibilityLabel={key === 'topicInvite' ? t('friends') : name}
                onPress={() => open(replay === 'home' ? '/?learnerTour=1' : `${to ?? '/'}?screenTour=1`)}
                style={({ pressed }) => [styles.guideTourRow, pressed && styles.pressed]}
              >
                <Text style={styles.guideTourLabel}>
                  {key === 'topicInvite' ? t('friends') : name}
                </Text>
                <View style={styles.guideOpenArrow}>
                  <CuIcon id="back" size={16} color={theme.colors.ink} />
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}
        {reference.map(({ title, label, topics }) => {
          const expanded = openGroups[title] ?? searching;
          return (
            <View key={`${title}:${searching}`} style={styles.guideGroup}>
              <Pressable
                testID={`guide-group-${title}`}
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                onPress={() => setOpenGroups(prev => ({ ...prev, [title]: !(prev[title] ?? searching) }))}
                style={({ pressed }) => [styles.guideSummary, pressed && styles.pressed]}
              >
                <Text style={styles.guideArrow}>{expanded ? '▼' : '▶'}</Text>
                <Text style={styles.guideSummaryText}>{label}</Text>
              </Pressable>
              {expanded ? (
                <View style={styles.guideTopics}>
                  {!chatEnabled && topics.some(topic => topic.requiresChat) ? (
                    <Text style={styles.guideInsetNote}>{t('chatUnavailable')}</Text>
                  ) : null}
                  {topics.map(({ key, name, steps, to, requiresChat }) => {
                    const topicExpanded = openTopics[key] ?? searching;
                    return (
                      <View key={key} testID={`guide-topic-${key}`} style={styles.guideTopic}>
                        <Pressable
                          testID={`guide-topic-toggle-${key}`}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: topicExpanded }}
                          onPress={() =>
                            setOpenTopics(prev => ({ ...prev, [key]: !(prev[key] ?? searching) }))
                          }
                          style={({ pressed }) => [styles.guideTopicSummary, pressed && styles.pressed]}
                        >
                          <Text style={styles.guideArrow}>{topicExpanded ? '▼' : '▶'}</Text>
                          <Text accessibilityRole="header" style={styles.guideTopicTitle}>{name}</Text>
                        </Pressable>
                        {topicExpanded ? (
                          <>
                            {steps.map((step, index) => (
                              <View key={index} style={styles.guideStepRow}>
                                <Text style={styles.guideStepNum}>{index + 1}.</Text>
                                <Text style={styles.guideStepText}>{step}</Text>
                              </View>
                            ))}
                            {to ? (
                              <Pressable
                                testID={`guide-open-${key}`}
                                accessibilityRole="link"
                                accessibilityLabel={`${t('open')} · ${name}`}
                                onPress={() => open(requiresChat && !chatEnabled ? '/ban-be' : to)}
                                style={({ pressed }) => [styles.guideOpenLink, pressed && styles.pressed]}
                              >
                                <Text style={styles.guideOpenText}>{t('open')}</Text>
                                <View style={styles.guideOpenArrow}>
                                  <CuIcon id="back" size={16} color={theme.colors.ink} />
                                </View>
                              </Pressable>
                            ) : null}
                          </>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>
          );
        })}
        {groups.length === 0 ? (
          <Text testID="guide-no-results" accessibilityLiveRegion="polite" style={styles.guideNoResults}>
            {t('noResults')}
          </Text>
        ) : null}
      </View>

      <View style={styles.row}>
        <Pressable
          testID="guide-start"
          accessibilityRole="button"
          onPress={() => open('/')}
          style={({ pressed }) => [styles.leadPrimary, pressed && styles.leadPrimaryPressed]}
        >
          <Text style={styles.leadPrimaryText}>{t('start')}</Text>
        </Pressable>
      </View>
    </DetailPage>
  );
}

type LegalContent = {
  title: string;
  eyebrow: string;
  copy: string;
  updated: string;
  hero?: string;
  intro?: string;
  hideBack?: boolean;
  sections: { title: string; items: string[]; ordered?: boolean }[];
};

function LegalPage({
  content,
  onBack,
  backLabel,
  actions,
}: {
  content: LegalContent;
  onBack(): void;
  backLabel?: string;
  actions?: React.ReactNode;
}) {
  return (
    <DetailPage
      title={content.title}
      eyebrow={content.eyebrow}
      back={backLabel}
      hideBack={content.hideBack}
      withArrowIcon
      onBack={onBack}
    >
      <WebMockCard
        eyebrow={content.eyebrow}
        title={content.hero ?? content.title}
        copy={content.copy}
        prop="card-book-prop"
        actions={actions}
      >
        {content.intro ? <Text style={styles.legalIntro}>{content.intro}</Text> : null}
        {content.sections.map(section => (
          <LegalSection key={section.title} section={section} />
        ))}
        <Text style={styles.legalUpdated}>{content.updated}</Text>
      </WebMockCard>
    </DetailPage>
  );
}

function LegalSection({ section }: { section: LegalContent['sections'][number] }) {
  const [expanded, setExpanded] = useState(true);
  return (
    <View style={styles.section}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(value => !value)}
        style={styles.sectionSummary}
      >
        <Text style={styles.sectionHeading}>{section.title}</Text>
      </Pressable>
      {expanded ? (
        <View style={styles.sectionItems}>
          {section.items.map((item, i) => (
            <View key={item} style={styles.bulletRow}>
              <Text style={styles.bulletMark}>{section.ordered ? `${i + 1}.` : '•'}</Text>
              <Text style={styles.bulletText}>{item}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function TermsPage({ onBack, open }: SubRouteProps) {
  const t = useAppPageText('page-terms', pagesMessages.useT());
  const content: LegalContent = {
    title: t('termsTitle'),
    eyebrow: t('termsEyebrow'),
    copy: t('termsHero'),
    updated: t('updated'),
    sections: [
      { title: t('aboutTitle'), items: [t('about1'), t('about2')] },
      { title: t('aiTitle'), items: [t('ai1')] },
      { title: t('conductTitle'), items: [t('conduct1'), t('conduct2')] },
      { title: t('lockTitle'), items: [t('lock1'), t('lock2')] },
      { title: t('dataTitle'), items: [t('data1'), t('data2')] },
      { title: t('contactTitle'), items: [t('contact1')] },
    ],
  };
  return (
    <LegalPage
      content={content}
      backLabel={t('back')}
      onBack={onBack}
      actions={<QuietButton label={t('privacy')} onPress={() => open('/quyen-rieng-tu')} />}
    />
  );
}

export function PrivacyPage({ onBack }: SubRouteProps) {
  const t = useAppPageText('page-privacy', privacyMessages.useT());
  const content: LegalContent = {
    title: t('title'),
    eyebrow: t('eyebrow'),
    hero: t('heroTitle'),
    copy: t('heroCopy'),
    intro: t('intro'),
    updated: t('updated'),
    sections: [
      { title: t('lawTitle'), items: [t('law1'), t('law2'), t('law3'), t('law4')] },
      {
        title: t('collectTitle'),
        items: [
          t('collect1'),
          t('collectGoogle'),
          t('collectEmail'),
          t('collectPush'),
          t('collect2'),
          t('collect3'),
          t('collect4'),
          t('collect5'),
          t('collect7'),
          t('collect6'),
          t('collect8'),
        ],
      },
      {
        title: t('aiTitle'),
        items: [
          t('ai1'),
          t('aiGemini'),
          t('aiGroq'),
          t('aiOpenRouter'),
          t('ai2'),
          t('ai3'),
          t('ai4'),
        ],
      },
      { title: t('liveTitle'), items: [t('live1'), t('live2'), t('live3')] },
      { title: t('rightsTitle'), items: [t('rights1'), t('rights2'), t('rights3'), t('rights4'), t('rights5')] },
      { title: t('sellTitle'), items: [t('sell1'), t('sell2'), t('sell3')] },
      { title: t('childTitle'), items: [t('child1')] },
      { title: t('deleteTitle'), items: [t('delete1'), t('delete2'), t('delete3')] },
      { title: t('contactTitle'), items: [t('contact1')] },
    ],
  };
  return <LegalPage content={content} backLabel={t('back')} onBack={onBack} />;
}

export function DeleteAccountPage({ onBack, open }: SubRouteProps) {
  const t = useAppPageText('page-delete-account', deleteAccountMessages.useT());
  const content: LegalContent = {
    title: t('title'),
    eyebrow: t('eyebrow'),
    hero: t('heroTitle'),
    copy: t('heroCopy'),
    intro: t('intro'),
    updated: t('updated'),
    sections: [
      { title: t('howTitle'), items: [t('how1'), t('how2'), t('how3')], ordered: true },
      { title: t('graceTitle'), items: [t('grace1'), t('grace2'), t('grace3')] },
      { title: t('nowTitle'), items: [t('now1')] },
      { title: t('deletedTitle'), items: [t('deleted1'), t('deleted2'), t('deleted3'), t('deleted4')] },
      { title: t('keptTitle'), items: [t('kept1'), t('kept2'), t('kept3'), t('kept4')] },
      { title: t('helpTitle'), items: [t('help1')] },
    ],
  };
  const tp = pagesMessages.useT();
  return (
    <LegalPage
      content={content}
      backLabel={tp('back')}
      onBack={onBack}
      actions={
        <>
          <QuietButton label={t('privacy')} onPress={() => open('/quyen-rieng-tu')} />
          <QuietButton label={t('signIn')} onPress={() => open('/dang-nhap')} />
        </>
      }
    />
  );
}

// Hermes không theo giờ của máy khi thiếu locale: luôn hiện 24 giờ như web.
const clockTime = (at: Date) => [at.getHours(), at.getMinutes(), at.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');

export function StatusPage({ onBack }: SubRouteProps) {
  const t = pagesMessages.useT();
  const th = helpMessages.useT();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ status: Status | null; at: Date }>();
  useEffect(() => {
    let active = true;
    const run = async () => {
      const status = !isOnlineNow() ? null : await checkStatus(gatewayBaseUrl());
      if (active) setResult({ status, at: new Date() });
    };
    void run();
    return () => {
      active = false;
    };
  }, [revision]);
  const status = result?.status;
  const rows = [
    ['statusWeb', result ? 'up' : null],
    ['statusServer', result ? (status?.server ?? 'unknown') : null],
    ['statusData', result ? (status?.db ?? 'unknown') : null],
  ] as const;
  const states = rows.map(([, s]) => s);
  const overall = !result
    ? 'checking'
    : states.includes('down')
      ? 'someDown'
      : states.every(s => s === 'up')
        ? 'allUp'
        : 'partial';
  const bannerStyle =
    overall === 'allUp'
      ? styles.bannerGood
      : overall === 'someDown'
        ? styles.bannerBad
        : styles.bannerNeutral;
  const bannerTextStyle =
    overall === 'allUp'
      ? styles.toneGoodText
      : overall === 'someDown'
        ? styles.toneBadText
        : styles.toneNeutralText;

  return (
    <DetailPage
      title={t('statusTitle')}
      eyebrow={t('eyebrow')}
      back={t('back')}
      withArrowIcon
      onBack={onBack}
    >
      <View accessibilityLiveRegion="polite" style={[styles.statusBanner, bannerStyle]}>
        <View style={styles.statusCircle} accessible={false}>
          <Text style={[styles.statusGlyph, bannerTextStyle]}>
            {overall === 'allUp' ? '✓' : overall === 'someDown' ? '!' : '…'}
          </Text>
        </View>
        <Text style={[styles.statusBannerText, bannerTextStyle]}>
          {t(overall)}
        </Text>
      </View>

      <View style={styles.statusCard}>
        {rows.map(([name, state]) => {
          const pillStyle =
            state === 'up'
              ? styles.pillGood
              : state === 'down'
                ? styles.pillBad
                : styles.pillNeutral;
          const pillText =
            state === 'up'
              ? styles.toneGoodText
              : state === 'down'
                ? styles.toneBadText
                : styles.toneNeutralText;
          return (
            <View key={name} style={styles.statusRow}>
              <Text style={styles.statusLabel}>{t(name)}</Text>
              <View style={[styles.statusPill, pillStyle]}>
                <Text style={[styles.statusPillText, pillText]}>
                  {t(state ?? 'checking')}
                </Text>
              </View>
            </View>
          );
        })}
        {result && !result.status ? (
          <Text style={styles.statusNote}>{t('offline')}</Text>
        ) : result ? (
          <Text style={styles.statusNote}>
            {t('checkedAt', { time: clockTime(result.at) })}
          </Text>
        ) : (
          <Text style={styles.statusNote}>{th('status')}</Text>
        )}
      </View>

      <QuietButton
        label={t('recheck')}
        disabled={!result}
        onPress={() => {
          setResult(undefined);
          setRevision(value => value + 1);
        }}
      />
    </DetailPage>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingBottom: 3 },
  pressed: { opacity: 0.7 },
  guideLeadBlock: { gap: 10, marginBottom: 2 },
  leadPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 46,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
  },
  leadPrimaryPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  leadPrimaryText: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 19,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  leadQuiet: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  leadQuietPressed: {
    backgroundColor: theme.colors.surface2,
  },
  leadQuietText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 17,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  guideSearchWrap: { gap: 8, marginBottom: 4 },
  guideSearchLabel: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 23.25,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  guideField: { position: 'relative' },
  guideSearchFocused: { outlineWidth: 2, outlineColor: theme.colors.accentText, outlineOffset: 2 },
  guideClear: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 44, alignItems: 'center', justifyContent: 'center' },
  guideClearText: { color: '#315e9a', fontSize: 20, fontWeight: '700' },
  guideSearchInput: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: theme.colors.inkMuted,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    paddingLeft: 12,
    paddingRight: 44,
    paddingVertical: 8,
    fontFamily: theme.fonts.body,
    fontSize: 16,
    lineHeight: 24,
    includeFontPadding: false,
    color: theme.colors.ink,
  },
  guideList: { gap: 0 },
  guideTours: { marginBottom: 16 },
  guideToursTitle: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 15,
    lineHeight: 23.25,
    color: theme.colors.ink,
    marginBottom: 8,
    includeFontPadding: false,
  },
  guideTourRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
  },
  guideTourLabel: {
    flex: 1,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  guideGroup: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
  },
  guideSummary: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 12,
  },
  guideArrow: {
    fontSize: 11,
    color: theme.colors.ink,
    width: 11,
  },
  guideSummaryText: {
    flex: 1,
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 15,
    lineHeight: 23.25,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  guideTopics: { gap: 0 },
  guideInsetNote: {
    paddingLeft: 12,
    paddingVertical: 8,
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkSoft,
  },
  guideTopic: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
    paddingLeft: 12,
    paddingVertical: 8,
    gap: 4,
  },
  guideTopicSummary: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  guideTopicTitle: {
    flex: 1,
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 23,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  guideStepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
    paddingLeft: 4,
  },
  guideStepNum: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 23.25,
    color: theme.colors.ink,
    minWidth: 18,
    flexShrink: 0,
    includeFontPadding: false,
  },
  guideStepText: {
    flex: 1,
    includeFontPadding: false,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 23.25,
    color: theme.colors.ink,
  },
  guideOpenLink: {
    alignSelf: 'flex-start',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
  },
  guideOpenText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
    textDecorationLine: 'underline',
  },
  guideOpenArrow: { transform: [{ rotate: '180deg' }] },
  guideNoResults: {
    paddingVertical: 12,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.inkSoft,
  },
  legalIntro: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22.5,
    color: theme.colors.ink,
  },
  section: {
    backgroundColor: theme.colors.canvas,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 7,
  },
  sectionSummary: {
    minHeight: 28,
    justifyContent: 'center',
  },
  sectionHeading: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 21.5,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  sectionItems: { gap: 6 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  bulletMark: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 21.5,
    color: theme.colors.ink,
    width: 14,
  },
  bulletText: {
    flex: 1,
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 21.5,
    color: theme.colors.ink,
  },
  legalUpdated: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 16,
  },
  bannerGood: { backgroundColor: theme.colors.accentSoft },
  bannerBad: { backgroundColor: theme.colors.dangerSoft },
  bannerNeutral: { backgroundColor: theme.colors.sunken },
  statusCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  statusGlyph: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 22,
    lineHeight: 26,
  },
  statusBannerText: {
    flex: 1,
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 20,
    lineHeight: 26,
  },
  toneGoodText: { color: theme.colors.accent },
  toneBadText: { color: theme.colors.dangerInk },
  toneNeutralText: { color: theme.colors.ink },
  statusCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 16,
    gap: 12,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  statusLabel: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    color: theme.colors.ink,
  },
  statusPill: {
    borderRadius: theme.radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  pillGood: { backgroundColor: theme.colors.accentSoft },
  pillBad: { backgroundColor: theme.colors.dangerSoft },
  pillNeutral: { backgroundColor: theme.colors.sunken },
  statusPillText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 19,
  },
  statusNote: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 20,
    color: theme.colors.inkMuted,
  },
});
