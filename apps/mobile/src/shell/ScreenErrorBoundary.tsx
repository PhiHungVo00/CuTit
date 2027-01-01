import { Component, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { shellFullMessages } from '../i18n/shell';
import { theme } from '../theme';
import { UpdateAction } from '../update/UpdateDialog';
import { reportError } from '../monitoring';
import { captureScreenError } from './routeTrail';

interface Props {
  children: ReactNode;
  /** Đổi khi sang màn khác để tự xóa lỗi cũ. */
  resetKey: string;
  onReport: () => void;
}

/** Một màn hỏng không làm tắt cả app, giống `ScreenErrorBoundary` của web. */
export class ScreenErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    captureScreenError(error);
    reportError(error, 'screen');
  }

  componentDidUpdate(previous: Props) {
    if (previous.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <ScreenError retry={() => this.setState({ failed: false })} report={this.props.onReport} />;
  }
}

function ScreenError({ retry, report }: { retry: () => void; report: () => void }) {
  const t = shellFullMessages.useT();
  return <View testID="screen-error" accessibilityRole="alert" style={styles.box}>
    <Text style={styles.text}>{t('screenError')}</Text>
    <UpdateAction label={t('retry')} run={retry} />
    <UpdateAction secondary label={t('reportBug')} run={report} />
  </View>;
}

const styles = StyleSheet.create({
  box: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, backgroundColor: theme.colors.canvas },
  text: { color: theme.colors.inkMuted, fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 23, textAlign: 'center' },
});
