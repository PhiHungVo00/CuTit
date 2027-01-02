/**
 * Thanh 5 tab dưới cùng giống `apps/host-shell/src/shell/TabBar.tsx` + `cu-base.css`:
 * Học · Luyện tập · Cu Tít · Bạn bè · Hồ sơ.
 */
import { useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { shellMessages } from '../i18n/messages';
import { useUiLanguage } from '../i18n';
import { useUnreadBadge } from '../push/useUnreadBadge';
import { theme } from '../theme';
import { tourTarget } from './tourTargets';
import { CuIcon, type CuIconId } from '../ui/CuIcon';

export type TabId = 'hoc' | 'luyen-tap' | 'cu-tit' | 'ban-be' | 'ho-so';

interface TabItem {
  id: TabId;
  labelKey: 'learn' | 'tabPractice' | 'tabCuTit' | 'tabFriends' | 'tabProfile';
  icon: CuIconId;
  testID: string;
}

const TABS: readonly TabItem[] = [
  { id: 'hoc', labelKey: 'learn', icon: 'book', testID: 'tab-learn' },
  { id: 'luyen-tap', labelKey: 'tabPractice', icon: 'repeat', testID: 'tab-practice' },
  { id: 'cu-tit', labelKey: 'tabCuTit', icon: 'chat', testID: 'tab-cutit' },
  { id: 'ban-be', labelKey: 'tabFriends', icon: 'people', testID: 'tab-friends' },
  { id: 'ho-so', labelKey: 'tabProfile', icon: 'user', testID: 'tab-profile' },
];

export interface TabBarProps {
  active: TabId;
  onSelect: (tab: TabId) => void;
  bottomInset?: number;
}

function useAndroidKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (Platform?.OS !== 'android' || typeof Keyboard?.addListener !== 'function') {
      return;
    }
    const showSub = Keyboard.addListener('keyboardDidShow', () => setVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setVisible(false));
    return () => {
      showSub?.remove?.();
      hideSub?.remove?.();
    };
  }, []);

  return Platform?.OS === 'android' && visible;
}

export function TabBar({ active, onSelect, bottomInset = 0 }: TabBarProps) {
  const t = shellMessages.useT();
  const lang = useUiLanguage();
  const feedbackUnread = useUnreadBadge('profile', true, active === 'ho-so' ? 'profile' : undefined);
  const keyboardVisible = useAndroidKeyboardVisible();
  if (keyboardVisible) return null;
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.rail, { paddingBottom: 5 + bottomInset }]}
    >
      <View style={styles.nav}>
        {TABS.map(tab => {
          const isActive = active === tab.id;
          const label = t(tab.labelKey);
          const unread = tab.id === 'ho-so' && feedbackUnread;
          return (
            <Pressable
              key={tab.id}
              ref={tourTarget(`tab:${tab.id}`)}
              testID={tab.testID}
              // Native iOS không ánh xạ role tab sang trait tương tác; giữ selected trên nút.
              accessibilityRole={Platform?.OS === 'ios' ? 'button' : 'tab'}
              accessibilityLabel={unread ? `${label}, ${lang === 'en' ? 'New message' : 'Có tin mới'}` : label}
              accessibilityState={{ selected: isActive }}
              onPress={() => onSelect(tab.id)}
              style={({ pressed }) => [
                styles.navBtn,
                isActive ? styles.navBtnActive : styles.navBtnInactive,
                pressed && !isActive && styles.navBtnPressed,
              ]}
            >
              <View style={styles.iconWrap}>
                <CuIcon id={tab.icon} size={23} />
                {unread ? <View testID="tab-profile-feedback-unread" style={styles.unreadDot} accessible={false} /> : null}
              </View>
              <Text
                style={[styles.label, isActive && styles.labelActive]}
                numberOfLines={1}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rail: {
    backgroundColor: theme.colors.surface,
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
    paddingTop: 5,
    paddingHorizontal: 4,
  },
  nav: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  navBtn: {
    flex: 1,
    minHeight: 56,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    paddingVertical: 3,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  navBtnActive: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.line,
  },
  navBtnInactive: {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
  },
  navBtnPressed: {
    backgroundColor: theme.colors.surface2,
  },
  iconWrap: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: 0,
    right: -3,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#C0553A', // Chấm phản hồi của Web FeedbackDot.
  },
  label: {
    fontFamily: theme.fonts.display,
    fontSize: 10,
    lineHeight: 15.5,
    letterSpacing: 0.02,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    includeFontPadding: false,
  },
  labelActive: {
    color: theme.colors.ink,
  },
});
