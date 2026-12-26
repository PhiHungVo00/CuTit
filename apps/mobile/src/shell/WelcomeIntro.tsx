import { Image, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { DetailButton, DetailText } from '../more/DetailParts';
import { theme } from '../theme';
import type { TabId } from './TabBar';

const coach = require('../assets/cutit/cutit-dong-vien.webp');

export const introSteps: readonly { tab: TabId; title: string; body: string }[] = [
  { tab: 'hoc', title: 'Học', body: 'Nút Học đưa bạn về lộ trình. Bản đồ cho biết bài nào đã xong và bài nào đang mở.' },
  { tab: 'luyen-tap', title: 'Luyện tập', body: 'Mở mục này để ôn thẻ đến hạn, luyện thanh điệu hoặc ghép câu mà không cần bắt đầu một bài mới.' },
  { tab: 'cu-tit', title: 'Cu Tít', body: 'Chạm Cu Tít để hỏi về tiếng Việt hoặc tìm chế độ nhập vai. Không có quyền nào được bật trong hướng dẫn.' },
  { tab: 'ban-be', title: 'Bạn bè', body: 'Tại đây bạn tìm bạn và xem mục tiêu học cùng nhau. Các chức năng khác tùy bản ứng dụng và tài khoản.' },
  { tab: 'ho-so', title: 'Hồ sơ', body: 'Xem tiến độ hoặc mở Cài đặt để đổi ngôn ngữ, âm thanh, quyền riêng tư. Mở Trợ giúp & góp ý để xem lại hướng dẫn.' },
  { tab: 'hoc', title: 'Học tiếp', body: 'Đây là chỗ bắt đầu hoặc tiếp tục bài đang mở. Bạn có thể học ngay mà chưa cần tạo tài khoản.' },
];

export function WelcomeSheet({ bottomInset, start, open }: {
  bottomInset: number; start(): void; open(path: string): void;
}) {
  return <Modal animationType="none" transparent visible onRequestClose={start} statusBarTranslucent navigationBarTranslucent>
    <View style={[styles.scrim, { paddingBottom: 12 + bottomInset }]}>
      <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetContent} bounces={false}>
        <Image source={coach} style={styles.mascot} />
        <DetailText title>Chào bạn mới!</DetailText>
        <DetailText>Bắt đầu bằng một bài tiếng Việt ngắn.</DetailText>
        <View style={styles.steps}>
          <DetailText>1　Học theo lộ trình</DetailText>
          <DetailText>2　Luyện phát âm và ôn bài</DetailText>
          <DetailText>3　Xem tiến độ trong Hồ sơ</DetailText>
        </View>
        <DetailButton primary label="Học thử, chưa cần tài khoản" onPress={start} />
        <DetailButton label="Xem hướng dẫn →" onPress={start} />
        <DetailText>Muốn giữ tiến độ trên nhiều máy?</DetailText>
        <View style={styles.controls}>
          <DetailButton label="Đăng nhập" onPress={() => open('/dang-nhap')} />
          <DetailButton label="Tạo tài khoản" onPress={() => open('/dang-nhap?tab=dang-ky')} />
        </View>
      </ScrollView>
    </View>
  </Modal>;
}

export function TourOverlay({ step, bottomInset, change, finish, open }: {
  step: number; bottomInset: number; change(step: number): void; finish(): void; open(path: string): void;
}) {
  const item = introSteps[step];
  const last = step + 1 === introSteps.length;
  return <View style={styles.tour} accessibilityViewIsModal>
    <View style={[styles.tourShade, { bottom: 60 + bottomInset }]} />
    <View style={[styles.tip, { bottom: 70 + bottomInset }]}>
      <DetailText>Bước {step + 1} / {introSteps.length}</DetailText>
      <DetailText title>{item.title}</DetailText>
      <DetailText>{item.body}</DetailText>
      <View style={styles.controls}>
        <DetailButton label="Bỏ qua" onPress={finish} />
        {step > 0 && <DetailButton label="Quay lại" onPress={() => change(step - 1)} />}
        <DetailButton primary label={last ? 'Xong' : 'Tiếp'} onPress={() => last ? finish() : change(step + 1)} />
      </View>
      {last && <DetailButton label="Xem sổ tay" onPress={() => open('/huong-dan')} />}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,.45)', paddingHorizontal: 12, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { flexGrow: 0, width: '100%', maxWidth: 420, maxHeight: '93%', borderRadius: 24,
    borderColor: theme.colors.line, borderWidth: 1, backgroundColor: theme.colors.surface },
  sheetContent: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8, gap: 6, alignItems: 'center' },
  mascot: { width: 66, height: 66, resizeMode: 'contain' },
  steps: { alignSelf: 'stretch', padding: 10, borderRadius: 13, borderColor: theme.colors.line,
    borderWidth: 1, backgroundColor: theme.colors.surface2, gap: 5 },
  tour: { ...StyleSheet.absoluteFill, zIndex: 10 },
  tourShade: { ...StyleSheet.absoluteFill, backgroundColor: '#101b16b8' },
  tip: { position: 'absolute', left: 10, right: 10, maxWidth: 330, alignSelf: 'center', gap: 6,
    padding: 12, borderRadius: 15, borderWidth: 1, borderColor: theme.colors.line, backgroundColor: theme.colors.surface },
  controls: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 4 },
});
