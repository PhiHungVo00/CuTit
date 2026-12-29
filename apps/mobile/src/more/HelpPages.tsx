import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppPageText } from '../content/useAppPageText';
import { gatewayBaseUrl } from '@vietlearning/api-client';
import { session } from '../auth/session';
import { useSocialChatAvailable } from '../friends/SocialRoutes';
import {
  deleteAccountMessages,
  guideMessages,
  helpMessages,
  pagesMessages,
  privacyMessages,
} from '../i18n/help';
import { CuIcon, type CuIconId } from '../ui/CuIcon';
import { theme } from '../theme';
import { DetailPage } from './DetailParts';
import { MoreIcon } from './MoreParts';
import { QuietButton, WebMockCard } from './WebControls';
import { checkStatus, type Status } from './statusCheck';
import type { SubRouteProps } from './index';

const topics = [
  ['book', 'learn', 'learnText', []],
  [
    'repeat',
    'practice',
    'practiceText',
    [
      ['/luyen-tap-chung', 'drills'],
      ['/on-tap', 'review'],
      ['/phat-am', 'tones'],
    ],
  ],
  ['chat', 'helper', 'helperText', [['/hoi-thoai', 'ask']]],
  ['people', 'friends', 'friendsText', [['/ban-be', 'friendsOpen']]],
  [
    'user',
    'profile',
    'profileText',
    [
      ['/ho-so', 'profileOpen'],
      ['/cai-dat', 'settings'],
      ['/gop-y', 'feedback'],
    ],
  ],
] as const;

export function GuidePage({ onBack, open, previousRoute, route }: SubRouteProps) {
  const t = useAppPageText('page-guide', guideMessages.useT());
  const query = route?.split('?')[1] ?? '';
  const firstVisit = /(?:^|&)fromWelcome=1(?:&|$)/.test(query);
  const fromHelp =
    !firstVisit &&
    (/(?:^|&)fromHelp=1(?:&|$)/.test(query) ||
      previousRoute?.split('?')[0] === '/tro-giup');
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
  return (
    <DetailPage
      title={t('title')}
      eyebrow={t('eyebrow').toUpperCase()}
      back={`← ${t(fromHelp ? 'backHelp' : 'backSettings')}`}
      hideBack={firstVisit}
      withArrowIcon={false}
      zone="trail"
      onBack={onBack}
    >
      <View style={styles.guideLeadBlock}>
        <Text style={styles.guideLead}>{t('lead')}</Text>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            onPress={() => open('/')}
            style={({ pressed }) => [styles.leadPrimary, pressed && styles.leadPrimaryPressed]}
          >
            <Text style={styles.leadPrimaryText}>{t('start')}</Text>
            <MoreIcon id="arrow-right" size={16} color={theme.colors.accentInk} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => open('/?learnerTour=1')}
            style={({ pressed }) => [styles.leadQuiet, pressed && styles.leadQuietPressed]}
          >
            <Text style={styles.leadQuietText}>{t('tour')}</Text>
          </Pressable>
        </View>
      </View>

      {topics.map(([icon, titleKey, bodyKey, links]) => (
        <View key={titleKey} style={styles.topicCard}>
          <View style={styles.topicHead}>
            <CuIcon id={icon as CuIconId} size={24} />
            <Text style={styles.topicTitle}>{t(titleKey)}</Text>
          </View>
          <Text style={styles.topicBody}>{t(bodyKey)}</Text>
          {titleKey === 'friends' && chatEnabled ? (
            <Text testID="guide-messages" style={styles.topicBody}>
              {t('messaging')}
            </Text>
          ) : null}
          {links.length > 0 ? (
            <View style={styles.linkList}>
              {links.map(([route, labelKey]) => (
                <Pressable
                  key={route}
                  accessibilityRole="link"
                  onPress={() => open(route)}
                  style={({ pressed }) => [styles.topicLink, pressed && styles.pressed]}
                >
                  <Text style={styles.topicLinkText}>{t(labelKey)}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      ))}
      <Text style={styles.guideRepeat}>{t('repeat')}</Text>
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
    hideBack: true,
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
    hideBack: true,
    sections: [
      { title: t('howTitle'), items: [t('how1'), t('how2'), t('how3')], ordered: true },
      { title: t('graceTitle'), items: [t('grace1'), t('grace2'), t('grace3')] },
      { title: t('nowTitle'), items: [t('now1')] },
      { title: t('deletedTitle'), items: [t('deleted1'), t('deleted2'), t('deleted3'), t('deleted4')] },
      { title: t('keptTitle'), items: [t('kept1'), t('kept2'), t('kept3'), t('kept4')] },
      { title: t('helpTitle'), items: [t('help1')] },
    ],
  };
  return (
    <LegalPage
      content={content}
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
  const [result, setResult] = useState<{ status: Status; at: Date }>();
  useEffect(() => {
    let active = true;
    void checkStatus(gatewayBaseUrl()).then(status => {
      if (active) setResult({ status, at: new Date() });
    });
    return () => {
      active = false;
    };
  }, [revision]);
  const status = result?.status;
  const rows = [
    ['statusWeb', result ? 'up' : null],
    ['statusServer', status ? status.server : null],
    ['statusData', status ? status.db : null],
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
        {result ? (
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
  guideLead: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22.5,
    color: theme.colors.inkSoft,
  },
  topicCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 8,
  },
  topicHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topicTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 26,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  topicBody: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22.5,
    color: theme.colors.ink,
  },
  linkList: { gap: 0 },
  topicLink: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
  },
  topicLinkText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
    textDecorationLine: 'underline',
    textDecorationStyle: 'solid',
    textDecorationColor: theme.colors.ink,
  },
  guideRepeat: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 20,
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
