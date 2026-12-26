import { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { gatewayBaseUrl } from '@vietlearning/api-client';
import { deleteAccountMessages, guideMessages, helpMessages, pagesMessages, privacyMessages } from '../i18n/help';
import { CuIcon, type CuIconId } from '../ui/CuIcon';
import { theme } from '../theme';
import { DetailButton, DetailCard, DetailPage, DetailText } from './DetailParts';
import { checkStatus, type Status } from './statusCheck';
import type { SubRouteProps } from './index';

const topics = [
  ['book', 'learn', 'learnText', []],
  ['repeat', 'practice', 'practiceText', [['/luyen-tap-chung', 'drills'], ['/on-tap', 'review'], ['/phat-am', 'tones']]],
  ['chat', 'helper', 'helperText', [['/hoi-thoai', 'ask']]],
  ['people', 'friends', 'friendsText', [['/ban-be', 'friendsOpen']]],
  ['user', 'profile', 'profileText', [['/ho-so', 'profileOpen'], ['/cai-dat', 'settings'], ['/gop-y', 'feedback']]],
] as const;

export function GuidePage({ onBack, open }: SubRouteProps) {
  const t = guideMessages.useT();
  return <DetailPage title={t('title')} eyebrow={t('eyebrow')} onBack={onBack}>
    <DetailText>{t('lead')}</DetailText>
    <View style={styles.row}>
      <DetailButton primary label={t('start')} onPress={() => open('/')} />
      <DetailButton label={t('tour')} onPress={() => open('/?learnerTour=1')} />
    </View>
    {topics.map(([icon, titleKey, bodyKey, links]) => <DetailCard key={titleKey}>
      <View style={styles.row}><CuIcon id={icon as CuIconId} size={24} /><DetailText title>{t(titleKey)}</DetailText></View>
      <DetailText>{t(bodyKey)}</DetailText>
      {links.map(([route, labelKey]) => <DetailButton key={route} label={t(labelKey)} onPress={() => open(route)} />)}
    </DetailCard>)}
    <DetailText>{t('repeat')}</DetailText>
  </DetailPage>;
}

type LegalContent = {
  title: string; eyebrow: string; copy: string; updated: string;
  hero?: string; intro?: string;
  sections: { title: string; items: string[]; ordered?: boolean }[];
};

function LegalPage({ content, onBack, children }: { content: LegalContent; onBack(): void; children?: React.ReactNode }) {
  return <DetailPage title={content.title} eyebrow={content.eyebrow} onBack={onBack}>
    <DetailCard>
      <View style={styles.hero}>
        <CuIcon id="book" size={42} />
        <View style={styles.heroText}><DetailText title>{content.hero ?? content.title}</DetailText><DetailText>{content.copy}</DetailText></View>
      </View>
      {content.intro && <DetailText>{content.intro}</DetailText>}
      {content.sections.map(section => <LegalSection key={section.title} section={section} />)}
      <DetailText>{content.updated}</DetailText>
      {children}
    </DetailCard>
  </DetailPage>;
}

function LegalSection({ section }: { section: LegalContent['sections'][number] }) {
  const [expanded, setExpanded] = useState(true);
  return <View style={styles.section}>
    <DetailButton label={section.title} onPress={() => setExpanded(value => !value)} />
    {expanded && section.items.map((item, i) => <DetailText key={item}>{section.ordered ? `${i + 1}.` : '•'} {item}</DetailText>)}
  </View>;
}

export function TermsPage({ onBack, open }: SubRouteProps) {
  const t = pagesMessages.useT();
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
  return <LegalPage content={content} onBack={onBack}>
    <DetailButton label={t('privacy')} onPress={() => open('/quyen-rieng-tu')} />
  </LegalPage>;
}
export function PrivacyPage({ onBack }: SubRouteProps) {
  const t = privacyMessages.useT();
  const content: LegalContent = {
    title: t('title'),
    eyebrow: t('eyebrow'),
    hero: t('heroTitle'),
    copy: t('heroCopy'),
    intro: t('intro'),
    updated: t('updated'),
    sections: [
      { title: t('lawTitle'), items: [t('law1'), t('law2'), t('law3'), t('law4')] },
      { title: t('collectTitle'), items: [
        t('collect1'), t('collectGoogle'), t('collectEmail'), t('collectPush'),
        t('collect2'), t('collect3'), t('collect4'), t('collect5'),
        t('collect7'), t('collect6'), t('collect8'),
      ] },
      { title: t('aiTitle'), items: [
        t('ai1'), t('aiGemini'), t('aiGroq'), t('aiOpenRouter'),
        t('ai2'), t('ai3'), t('ai4'),
      ] },
      { title: t('liveTitle'), items: [t('live1'), t('live2'), t('live3')] },
      { title: t('rightsTitle'), items: [t('rights1'), t('rights2'), t('rights3'), t('rights4'), t('rights5')] },
      { title: t('sellTitle'), items: [t('sell1'), t('sell2'), t('sell3')] },
      { title: t('childTitle'), items: [t('child1')] },
      { title: t('deleteTitle'), items: [t('delete1'), t('delete2'), t('delete3')] },
      { title: t('contactTitle'), items: [t('contact1')] },
    ],
  };
  return <LegalPage content={content} onBack={onBack} />;
}
export function DeleteAccountPage({ onBack, open }: SubRouteProps) {
  const t = deleteAccountMessages.useT();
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
  return <LegalPage content={content} onBack={onBack}>
    <DetailButton label={t('privacy')} onPress={() => open('/quyen-rieng-tu')} />
    <DetailButton label={t('signIn')} onPress={() => open('/dang-nhap')} />
  </LegalPage>;
}

export function StatusPage({ onBack }: SubRouteProps) {
  const t = pagesMessages.useT();
  const th = helpMessages.useT();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ status: Status; at: Date }>();
  useEffect(() => {
    let active = true;
    void checkStatus(gatewayBaseUrl()).then(status => { if (active) setResult({ status, at: new Date() }); });
    return () => { active = false; };
  }, [revision]);
  const status = result?.status;
  const overall = !status ? t('checking')
    : status.server === 'down' || status.db === 'down' ? t('someDown')
    : status.server === 'up' && status.db === 'up' ? t('allUp') : t('partial');
  return <DetailPage title={t('statusTitle')} back={th('title')} onBack={onBack}>
    <DetailCard><DetailText title>{overall}</DetailText></DetailCard>
    <DetailCard>
      <View style={styles.between}><DetailText>{t('statusServer')}</DetailText><DetailText>{status ? t(status.server) : t('checking')}</DetailText></View>
      <View style={styles.between}><DetailText>{t('statusData')}</DetailText><DetailText>{status ? t(status.db) : t('checking')}</DetailText></View>
      {result && <DetailText>{t('checkedAt', { time: result.at.toLocaleTimeString() })}</DetailText>}
    </DetailCard>
    <DetailButton label={t('recheck')} disabled={!result} onPress={() => { setResult(undefined); setRevision(value => value + 1); }} />
  </DetailPage>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  hero: { flexDirection: 'row-reverse', alignItems: 'center', gap: 10, padding: 12, backgroundColor: theme.colors.zonePassport, borderRadius: theme.radius.md },
  heroText: { flex: 1 },
  section: { borderWidth: 1, borderStyle: 'dashed', borderColor: theme.colors.line, borderRadius: 9, padding: 10, gap: 6 },
});
