import { stopSample } from './src/audio/playSample';
/**
 * Bé Cu Tít — Bản làm thử React Native
 *
 * @format
 */

import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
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
import { ChatScreen } from './src/chat';
import { FriendsScreen } from './src/friends';
import {
  LessonScreen,
  ReviewScreen,
  getCurrentStreak,
  getTotalXp,
  useLearningState,
} from './src/lesson';
import { moreRoutes } from './src/more';
import { PracticeScreen } from './src/practice/PracticeScreen';
import { ProfileScreen } from './src/profile/ProfileScreen';
import { CallScreen } from './src/screens/CallScreen';
import { HomeScreen, type SubScreen } from './src/screens/HomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { RecordScreen } from './src/screens/RecordScreen';
import { RemoteScreen } from './src/screens/RemoteScreen';
import { TabBar, type TabId } from './src/shell/TabBar';
import { TabStudyBar } from './src/shell/TabStudyBar';
import { theme } from './src/theme';

const SCREEN_TITLES: Record<SubScreen, string> = {
  login: 'Đăng nhập',
  remote: 'Bài tập nạp động',
  record: 'Ghi âm',
  call: 'Gọi thử',
};

const TAB_ROUTES: Record<string, TabId> = {
  '/': 'hoc',
  '/luyen-tap-chung': 'luyen-tap',
  '/cu-tit': 'cu-tit',
  '/ban-be': 'ban-be',
  '/ho-so': 'ho-so',
};

const MORE_ROUTE_TABS: Record<string, TabId> = {
  '/cai-dat': 'ho-so',
  '/tien-do': 'ho-so',
  '/tro-giup': 'ho-so',
  '/luyen-tap': 'luyen-tap',
  '/ghep-cau': 'luyen-tap',
  '/phuong-ngu': 'luyen-tap',
  '/xung-ho': 'luyen-tap',
  '/van-hoa': 'luyen-tap',
  '/nhap-vai': 'cu-tit',
  '/phong-thanh': 'luyen-tap',
  '/phat-am': 'luyen-tap',
};

const ROUTE_TITLES: Record<string, string> = {
  '/luyen-tap': 'Luyện tập theo câu',
  '/ghep-cau': 'Ghép câu',
  '/cai-dat': 'Cài đặt',
  '/tien-do': 'Tiến độ học',
  '/tro-giup': 'Trợ giúp & góp ý',
  '/phat-am': 'Phát âm',
  '/phong-thanh': 'Phòng thanh điệu',
  '/phuong-ngu': 'Phương ngữ',
  '/xung-ho': 'Cách xưng hô',
  '/van-hoa': 'Cẩm nang văn hóa',
  '/nhap-vai': 'Nhập vai',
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
  const learning = useLearningState();
  const [activeTab, setActiveTab] = useState<TabId>('hoc');
  const [subScreen, setSubScreen] = useState<SubScreen | null>(null);
  const [routeStack, setRouteStack] = useState<string[]>([]);

  const activeRoute = routeStack.length > 0 ? routeStack[routeStack.length - 1] : null;
  const totalXp = getTotalXp(learning.xpByDay);
  const streak = getCurrentStreak(learning.xpByDay);

  const popRoute = useCallback(() => {
    setRouteStack(prev => (prev.length > 0 ? prev.slice(0, -1) : prev));
  }, []);

  const openRoute = useCallback((route: string) => {
    const tabTarget = TAB_ROUTES[route];
    if (tabTarget) {
      setRouteStack([]);
      setSubScreen(null);
      setActiveTab(tabTarget);
      return;
    }
    if (
      route.startsWith('/bai-hoc/') ||
      route === '/on-tap' ||
      Object.prototype.hasOwnProperty.call(moreRoutes, route)
    ) {
      setSubScreen(null);
      setRouteStack(prev => (prev[prev.length - 1] === route ? prev : [...prev, route]));
      return;
    }
    const label = ROUTE_TITLES[route] ?? route;
    Alert.alert(
      label,
      `Màn “${label}” đang được chuyển sang bản React Native.`,
      [{ text: 'Đóng' }],
    );
  }, []);

  useEffect(() => {
    applyDarkStatusBar();
    const timer = setTimeout(applyDarkStatusBar, 150);
    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        applyDarkStatusBar();
      } else {
        stopSample();
      }
    });
    return () => {
      stopSample();
      clearTimeout(timer);
      appStateSub.remove();
    };
  }, [activeTab, subScreen, activeRoute]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (routeStack.length > 0) {
          setRouteStack(prev => prev.slice(0, -1));
          return true;
        }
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
  }, [activeTab, subScreen, routeStack.length]);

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
        return (
          <HomeScreen
            onOpenRoute={openRoute}
            onAskCuTit={() => setActiveTab('cu-tit')}
          />
        );
      case 'luyen-tap':
        return <PracticeScreen onOpenRoute={openRoute} />;
      case 'cu-tit':
        return <ChatScreen onCall={() => setSubScreen('call')} />;
      case 'ban-be':
        return <FriendsScreen onOpenProfile={() => setActiveTab('ho-so')} />;
      case 'ho-so':
        return <ProfileScreen onOpen={setSubScreen} onOpenRoute={openRoute} />;
    }
  };

  if (activeRoute !== null) {
    if (activeRoute.startsWith('/bai-hoc/')) {
      const lessonId = decodeURIComponent(activeRoute.slice('/bai-hoc/'.length));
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
          <LessonScreen
            key={lessonId}
            lessonId={lessonId}
            topInset={safeAreaInsets.top}
            bottomInset={safeAreaInsets.bottom}
            onBack={popRoute}
            onOpen={openRoute}
          />
        </View>
      );
    }

    if (activeRoute === '/on-tap') {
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
          <View style={styles.tabContent}>
            <ReviewScreen
              topInset={safeAreaInsets.top}
              onBack={() => {
                setRouteStack(prev => prev.slice(0, -1));
                setActiveTab('luyen-tap');
              }}
              onOpen={openRoute}
            />
          </View>
          <TabBar
            active="luyen-tap"
            onSelect={tab => {
              setRouteStack([]);
              setSubScreen(null);
              setActiveTab(tab);
            }}
            bottomInset={safeAreaInsets.bottom}
          />
        </View>
      );
    }

    const MoreComponent = moreRoutes[activeRoute];
    if (MoreComponent) {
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
            <MoreComponent onBack={popRoute} open={openRoute} />
          </View>
          <TabBar
            active={MORE_ROUTE_TABS[activeRoute] ?? activeTab}
            onSelect={tab => {
              setRouteStack([]);
              setSubScreen(null);
              setActiveTab(tab);
            }}
            bottomInset={safeAreaInsets.bottom}
          />
        </View>
      );
    }
  }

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
      <TabStudyBar streak={streak} xp={totalXp} topInset={safeAreaInsets.top} />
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
