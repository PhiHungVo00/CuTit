/**
 * Thanh 5 tab dưới cùng giống `apps/host-shell/src/shell/TabBar.tsx` + `cu-base.css`:
 * Học · Luyện tập · Cu Tít · Bạn bè · Hồ sơ.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';
import { CuIcon, type CuIconId } from '../ui/CuIcon';

export type TabId = 'hoc' | 'luyen-tap' | 'cu-tit' | 'ban-be' | 'ho-so';

interface TabItem {
  id: TabId;
  label: string;
  icon: CuIconId;
  testID: string;
}

const TABS: readonly TabItem[] = [
  { id: 'hoc', label: 'Học', icon: 'book', testID: 'tab-learn' },
  { id: 'luyen-tap', label: 'Luyện tập', icon: 'repeat', testID: 'tab-practice' },
  { id: 'cu-tit', label: 'Cu Tít', icon: 'chat', testID: 'tab-cutit' },
  { id: 'ban-be', label: 'Bạn bè', icon: 'people', testID: 'tab-friends' },
  { id: 'ho-so', label: 'Hồ sơ', icon: 'user', testID: 'tab-profile' },
];

export interface TabBarProps {
  active: TabId;
  onSelect: (tab: TabId) => void;
  bottomInset?: number;
  highlightedTab?: TabId;
}

export function TabBar({ active, onSelect, bottomInset = 0, highlightedTab }: TabBarProps) {
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.rail, { paddingBottom: 6 + bottomInset }]}
    >
      <View style={styles.nav}>
        {TABS.map(tab => {
          const isActive = active === tab.id;
          return (
            <Pressable
              key={tab.id}
              testID={tab.testID}
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              accessibilityState={{ selected: isActive }}
              onPress={() => onSelect(tab.id)}
              style={({ pressed }) => [
                styles.navBtn,
                isActive ? styles.navBtnActive : styles.navBtnInactive,
                pressed && !isActive && styles.navBtnPressed,
                highlightedTab === tab.id && styles.highlighted,
              ]}
            >
              <View style={styles.iconWrap}>
                <CuIcon id={tab.icon} size={23} />
              </View>
              <Text
                style={[styles.label, isActive && styles.labelActive]}
                numberOfLines={1}
              >
                {tab.label}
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
    gap: 2,
  },
  navBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    paddingVertical: 4,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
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
  highlighted: {
    borderColor: theme.colors.gold,
    borderWidth: 2,
    backgroundColor: theme.colors.surface2,
  },
  iconWrap: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontFamily: theme.fonts.display,
    fontSize: 10.5,
    lineHeight: 13,
    letterSpacing: 0.02,
    color: theme.colors.inkMuted,
    textAlign: 'center',
  },
  labelActive: {
    color: theme.colors.ink,
  },
});
