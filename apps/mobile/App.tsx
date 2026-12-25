/**
 * Bé Cu Tít — Bản làm thử React Native
 *
 * @format
 */

import { useEffect, useState } from 'react';
import {
  BackHandler,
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
import { CallScreen } from './src/screens/CallScreen';
import { HomeScreen, type SubScreen } from './src/screens/HomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { RecordScreen } from './src/screens/RecordScreen';
import { RemoteScreen } from './src/screens/RemoteScreen';
import { theme } from './src/theme';

type Screen = 'home' | SubScreen;

const SCREEN_TITLES: Record<SubScreen, string> = {
  login: 'Đăng nhập',
  remote: 'Bài tập nạp động',
  record: 'Ghi âm',
  call: 'Gọi thử',
};

function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <AppContent />
    </SafeAreaProvider>
  );
}

function AppContent() {
  const safeAreaInsets = useSafeAreaInsets();
  const [screen, setScreen] = useState<Screen>('home');

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (screen !== 'home') {
          setScreen('home');
          return true;
        }
        return false;
      },
    );

    return () => subscription.remove();
  }, [screen]);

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
      {screen === 'home' ? (
        <HomeScreen onOpen={setScreen} />
      ) : (
        <View style={styles.subScreenWrapper}>
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
              testID="nav-back"
              onPress={() => setScreen('home')}
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.backButtonPressed,
              ]}
            >
              <Text style={styles.backText}>‹ Quay lại</Text>
            </Pressable>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {SCREEN_TITLES[screen]}
            </Text>
            <View style={styles.headerSpacer} />
          </View>
          {renderSubScreen(screen)}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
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
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.accentText,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.heading,
  },
  headerSpacer: {
    minWidth: theme.spacing.touchMin,
  },
});

export default App;
