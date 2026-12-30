/**
 * Bong bóng Cu Tít nổi góc dưới phải trên thanh tab.
 * Khớp `apps/host-shell/src/shell/BubbleIntro.tsx` và `.bubble-intro` trong `global.css`.
 */
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { bubbleIntroMessages } from '../i18n/shell';
import { theme } from '../theme';

const cutitPortrait = require('../assets/cutit/cutit-chan-dung.webp');

export interface BubbleIntroProps {
  /** Lời nhắc mỗi ngày; không có thì là lời giới thiệu lần đầu. */
  reminder?: boolean;
  onClose: () => void;
  onAsk?: () => void;
}

export function BubbleIntro({ reminder, onClose, onAsk }: BubbleIntroProps) {
  const t = bubbleIntroMessages.useT();
  const { width } = useWindowDimensions();
  const bubbleWidth = Math.min(296, Math.max(220, width - 24));

  return (
    <View style={[styles.bubble, { width: bubbleWidth }]} testID="bubble-intro">
      <Text style={styles.text} accessibilityLiveRegion="polite">
        {t(reminder ? 'reminder' : 'intro')}
      </Text>
      <View style={styles.footer}>
        <Pressable
          testID="bubble-dismiss"
          accessibilityRole="button"
          accessibilityLabel={t('ok')}
          onPress={onClose}
          style={({ pressed }) => [styles.okBtn, pressed && styles.okBtnPressed]}
        >
          <Text style={styles.okText}>{t('ok')}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('ask')}
          onPress={onAsk ?? onClose}
          style={styles.avatarBtn}
        >
          <Image
            source={cutitPortrait}
            style={styles.avatar}
            resizeMode="contain"
          />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 6,
  },
  text: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  okBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  okBtnPressed: {
    opacity: 0.9,
    transform: [{ translateY: 1 }],
  },
  okText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.accentInk,
  },
  avatarBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 44,
    height: 44,
  },
});
