/**
 * Bé Cu Tít — Bản làm thử React Native
 *
 * @format
 */

import { useEffect, useState } from 'react';
import {
  AppState,
  BackHandler,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { PracticeScreen } from './src/practice/PracticeScreen';
import { ProfileScreen } from './src/profile/ProfileScreen';
import { CallScreen } from './src/screens/CallScreen';
import { HomeScreen, type SubScreen } from './src/screens/HomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { RecordScreen } from './src/screens/RecordScreen';
import { RemoteScreen } from './src/screens/RemoteScreen';
import { PlaceholderTab } from './src/shell/PlaceholderTab';
import { TabBar, type TabId } from './src/shell/TabBar';
import { TabStudyBar } from './src/shell/TabStudyBar';
import { theme } from './src/theme';

const SCREEN_TITLES: Record<SubScreen, string> = {
  login: 'Đăng nhập',
  remote: 'Bài tập nạp động',
  record: 'Ghi âm',
  call: 'Gọi thử',
};

function applyDarkStatusBar() {
  if (Platform.OS === 'android') {
    StatusBar.setBarStyle('dark-content', false);
  }
}

function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" hidden={false} />
      <AppContent />
    </SafeAreaProvider>
  );
}

function AppContent() {
  const safeAreaInsets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<TabId>('hoc');
  const [subScreen, setSubScreen] = useState<SubScreen | null>(null);

  useEffect(() => {
    applyDarkStatusBar();
    const timer = setTimeout(applyDarkStatusBar, 150);
    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        applyDarkStatusBar();
      }
    });
    return () => {
      clearTimeout(timer);
      appStateSub.remove();
    };
  }, [activeTab, subScreen]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (subScreen !== null) {
          setSubScreen(null);
          return true;
        }
        if (activeTab !== 'hoc') {
          setActiveTab('hoc');
          return true;
        }
        return false;
      },
    );

    return () => subscription.remove();
  }, [activeTab, subScreen]);

  const renderSubScreen = (current: SubScreen) => {
    switch (current) {
      case 'login':
        return <LoginScreen />;
      case 'remote':
        return <RemoteScreen />;
      case 'record':
        return <RecordScreen />;
      case 'call':
        return <CallScreen />;
    }
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'hoc':
        return <HomeScreen onAskCuTit={() => setActiveTab('cu-tit')} />;
      case 'luyen-tap':
        return <PracticeScreen />;
      case 'cu-tit':
        return (
          <PlaceholderTab
            eyebrow="Góc trò chuyện"
            title="Nói chuyện với Bé Cu Tít"
            zoneColor={theme.colors.zoneStory}
          />
        );
      case 'ban-be':
        return (
          <PlaceholderTab
            eyebrow="Bảng tin của xóm"
            title="Bạn bè"
            zoneColor={theme.colors.zoneFriends}
          />
        );
      case 'ho-so':
        return <ProfileScreen onOpen={setSubScreen} />;
    }
  };

  if (subScreen === 'login') {
    return (
      <View
        style={[
          styles.container,
          {
            paddingTop: safeAreaInsets.top,
            paddingLeft: safeAreaInsets.left,
            paddingRight: safeAreaInsets.right,
          },
        ]}
      >
        <View style={styles.tabContent}>
          <LoginScreen />
        </View>
        <TabBar
          active="ho-so"
          onSelect={tab => {
            setSubScreen(null);
            setActiveTab(tab);
          }}
          bottomInset={safeAreaInsets.bottom}
        />
      </View>
    );
  }

  if (subScreen !== null) {
    return (
      <View
        style={[
          styles.container,
          {
            paddingTop: safeAreaInsets.top,
            paddingBottom: safeAreaInsets.bottom,
            paddingLeft: safeAreaInsets.left,
            paddingRight: safeAreaInsets.right,
          },
        ]}
      >
        <View style={styles.subScreenWrapper}>
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
              testID="nav-back"
              onPress={() => setSubScreen(null)}
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.backButtonPressed,
              ]}
            >
              <Text style={styles.backText}>‹ Quay lại</Text>
            </Pressable>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {SCREEN_TITLES[subScreen]}
            </Text>
            <View style={styles.headerSpacer} />
          </View>
          {renderSubScreen(subScreen)}
        </View>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        {
          paddingLeft: safeAreaInsets.left,
          paddingRight: safeAreaInsets.right,
        },
      ]}
    >
      <TabStudyBar streak={0} xp={0} topInset={safeAreaInsets.top} />
      <View style={styles.tabContent}>{renderTabContent()}</View>
      <TabBar
        active={activeTab}
        onSelect={setActiveTab}
        bottomInset={safeAreaInsets.bottom}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  tabContent: {
    flex: 1,
  },
  subScreenWrapper: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingHorizontal: theme.spacing.sm,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
    gap: theme.spacing.sm,
  },
  backButton: {
    minWidth: theme.spacing.touchMin,
    minHeight: theme.spacing.touchMin,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonPressed: {
    backgroundColor: theme.colors.surface2,
  },
  backText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    color: theme.colors.accentText,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontFamily: theme.fonts.display,
    fontSize: 18,
    color: theme.colors.heading,
  },
  headerSpacer: {
    minWidth: theme.spacing.touchMin,
  },
});

export default App;
