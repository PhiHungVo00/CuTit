import { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { gatewayBaseUrl } from '@vietlearning/api-client';
import { CuIcon, type CuIconId } from '../ui/CuIcon';
import { theme } from '../theme';
import { DetailButton, DetailCard, DetailPage, DetailText } from './DetailParts';
import { deleteAccount, guide, privacy, terms } from './helpContent';
import { checkStatus, type Status } from './statusCheck';
import type { SubRouteProps } from './index';

const topics = [
  ['book', guide.learn, guide.learnText, []],
  ['repeat', guide.practice, guide.practiceText, [['/luyen-tap-chung', guide.drills], ['/on-tap', guide.review], ['/phat-am', guide.tones]]],
  ['chat', guide.helper, guide.helperText, [['/hoi-thoai', guide.ask]]],
  ['people', guide.friends, guide.friendsText, [['/ban-be', guide.friendsOpen]]],
  ['user', guide.profile, guide.profileText, [['/ho-so', guide.profileOpen], ['/cai-dat', guide.settings], ['/gop-y', guide.feedback]]],
] as const;

export function GuidePage({ onBack, open }: SubRouteProps) {
  return <DetailPage title={guide.title} eyebrow={guide.eyebrow} onBack={onBack}>
    <DetailText>{guide.lead}</DetailText>
    <View style={styles.row}>
      <DetailButton primary label={guide.start} onPress={() => open('/')} />
      <DetailButton label={guide.tour} onPress={() => open('/?learnerTour=1')} />
    </View>
    {topics.map(([icon, title, body, links]) => <DetailCard key={title}>
      <View style={styles.row}><CuIcon id={icon as CuIconId} size={24} /><DetailText title>{title}</DetailText></View>
      <DetailText>{body}</DetailText>
      {links.map(([route, label]) => <DetailButton key={route} label={label} onPress={() => open(route)} />)}
    </DetailCard>)}
    <DetailText>{guide.repeat}</DetailText>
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
  return <LegalPage content={terms} onBack={onBack}>
    <DetailButton label="Chính sách quyền riêng tư" onPress={() => open('/quyen-rieng-tu')} />
  </LegalPage>;
}
export function PrivacyPage({ onBack }: SubRouteProps) {
  return <LegalPage content={privacy} onBack={onBack} />;
}
export function DeleteAccountPage({ onBack, open }: SubRouteProps) {
  return <LegalPage content={deleteAccount} onBack={onBack}>
    <DetailButton label="Chính sách quyền riêng tư" onPress={() => open('/quyen-rieng-tu')} />
    <DetailButton label="Đăng nhập" onPress={() => open('/dang-nhap')} />
  </LegalPage>;
}

const states = { up: 'Hoạt động', down: 'Đang lỗi', unknown: 'Chưa rõ' } as const;

export function StatusPage({ onBack }: SubRouteProps) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ status: Status; at: Date }>();
  useEffect(() => {
    let active = true;
    void checkStatus(gatewayBaseUrl()).then(status => { if (active) setResult({ status, at: new Date() }); });
    return () => { active = false; };
  }, [revision]);
  const status = result?.status;
  const overall = !status ? 'Đang kiểm…'
    : status.server === 'down' || status.db === 'down' ? 'Đang có lỗi'
    : status.server === 'up' && status.db === 'up' ? 'Mọi thứ đang hoạt động' : 'Chưa kiểm được đầy đủ';
  return <DetailPage title="Tình trạng dịch vụ" back="Trợ giúp & góp ý" onBack={onBack}>
    <DetailCard><DetailText title>{overall}</DetailText></DetailCard>
    <DetailCard>
      <View style={styles.between}><DetailText>Máy chủ</DetailText><DetailText>{status ? states[status.server] : 'Đang kiểm…'}</DetailText></View>
      <View style={styles.between}><DetailText>Dữ liệu</DetailText><DetailText>{status ? states[status.db] : 'Đang kiểm…'}</DetailText></View>
      {result && <DetailText>Kiểm lúc {result.at.toLocaleTimeString()}. Tình trạng dữ liệu có thể cũ tới 3 giờ.</DetailText>}
    </DetailCard>
    <DetailButton label="Kiểm lại" disabled={!result} onPress={() => { setResult(undefined); setRevision(value => value + 1); }} />
  </DetailPage>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  hero: { flexDirection: 'row-reverse', alignItems: 'center', gap: 10, padding: 12, backgroundColor: theme.colors.zonePassport, borderRadius: theme.radius.md },
  heroText: { flex: 1 },
  section: { borderWidth: 1, borderStyle: 'dashed', borderColor: theme.colors.line, borderRadius: 9, padding: 10, gap: 6 },
});
