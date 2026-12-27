import { playSfx, startAppAudio, triggerHaptic } from './src/audio/appAudio';
import { stopSample } from './src/audio/playSample';
import { startAccountSync } from './src/sync/syncEngine';
/**
 * Bé Cu Tít — Bản làm thử React Native
 *
 * @format
 */

import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AppState,
  BackHandler,
  Linking,
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { ChatScreen } from './src/chat';
import { canPickStudyPhoto, pickStudyPhoto } from './src/chat/studyPhoto';
import { FriendsScreen } from './src/friends';
import { isSocialRoute, social, SocialRoutes } from './src/friends/SocialRoutes';
import { useIncomingCall } from './src/friends/useIncomingCall';
import {
  LessonScreen,
  ReviewScreen,
  getCurrentStreak,
  getTotalXp,
  useLearningState,
} from './src/lesson';
import { moreRoutes } from './src/more';
import { TestOutScreen } from './src/lesson/TestOutScreen';
import { startStudyReminders } from './src/lesson/studyReminders';
import { useStudyTimer } from './src/lesson/useStudyTimer';
import { useLearningReady } from './src/lesson/learningStore';
import { PracticeScreen } from './src/practice/PracticeScreen';
import { ProfileScreen } from './src/profile/ProfileScreen';
import { CallScreen } from './src/screens/CallScreen';
import { TutorCallScreen } from './src/screens/TutorCallScreen';
import { CameraStudyPage } from './src/more/CameraStudyPage';
import { isDeletingAccount, resumeDeleteCleanup } from './src/auth/deleteAccount';
import { onAccountLocked } from './src/auth/session';
import { HomeScreen, type SubScreen } from './src/screens/HomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { RecordScreen } from './src/screens/RecordScreen';
import { RemoteScreen } from './src/screens/RemoteScreen';
import { deepLinkRoute } from './src/shell/deepLink';
import { TabBar, type TabId } from './src/shell/TabBar';
import { TabStudyBar } from './src/shell/TabStudyBar';
import { introSteps, TourOverlay, WelcomeSheet } from './src/shell/WelcomeIntro';
import { socialCallMessages } from './src/i18n/social';
import { spotlightMessages } from './src/i18n/shell';
import { useUiLanguage } from './src/i18n';
import { theme } from './src/theme';

const WELCOME_KEY = 'cutit_rn_welcome_seen';
const LEGACY_ROUTES: Record<string, string> = {
  '/tuy-chinh': '/cai-dat',
  '/kham-pha': '/luyen-tap-chung',
  '/camera': '/hoi-thoai',
};

const SCREEN_TITLES: Record<SubScreen, { vi: string; en: string }> = {
  login: { vi: 'Đăng nhập', en: 'Sign in' },
  remote: { vi: 'Bài tập nạp động', en: 'Dynamic exercise' },
  record: { vi: 'Ghi âm', en: 'Record audio' },
  call: { vi: 'Gọi thử', en: 'Call' },
};

const CALL_PHONE_PATH =
  'M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.6 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.6 3.6a1 1 0 0 1-.25 1z';

function incomingAvatarLetter(name: string | null | undefined): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/);
  return (parts[parts.length - 1] ?? trimmed).charAt(0).toUpperCase();
}

const TAB_ROUTES: Record<string, TabId> = {
  '/': 'hoc',
  '/luyen-tap-chung': 'luyen-tap',
  '/cu-tit': 'cu-tit',
  '/hoi-thoai': 'cu-tit',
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
  '/hoc/them': 'hoc',
  '/muc-tieu': 'hoc',
  '/xoa-tai-khoan': 'ho-so',
  '/phong-thanh': 'luyen-tap',
  '/phat-am': 'luyen-tap',
  '/on-tap/nhiem-vu': 'luyen-tap',
};

function applyDarkStatusBar() {
  if (Platform.OS === 'android') {
    StatusBar.setBarStyle('dark-content', false);
  }
}

function App() {
  const touch = useStudyTimer();
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" hidden={false} />
      <View style={styles.container} onTouchStart={touch}>
        <AppContent />
      </View>
    </SafeAreaProvider>
  );
}

function AppContent() {
  const safeAreaInsets = useSafeAreaInsets();
  const tsp = spotlightMessages.useT();
  const tc = socialCallMessages.useT();
  const lang = useUiLanguage();
  const learning = useLearningState();
  const learningReady = useLearningReady();
  const [photoStudy, setPhotoStudy] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('hoc');
  const [subScreen, setSubScreen] = useState<SubScreen | null>(null);
  const [routeStack, setRouteStack] = useState<string[]>([]);
  const [tour, setTour] = useState<number>();
  const [welcome, setWelcome] = useState(false);
  const [welcomeSeen, setWelcomeSeen] = useState<boolean>();
  const [bubbleDismissed, setBubbleDismissed] = useState(false);

  const activeRoute = routeStack.length > 0 ? routeStack[routeStack.length - 1] : null;
  const onCallRoute = Boolean(activeRoute?.startsWith('/goi/') || activeRoute?.startsWith('/goi-thoai'));
  const incoming = useIncomingCall(!photoStudy && !onCallRoute && subScreen !== 'call');
  const totalXp = getTotalXp(learning.xpByDay);
  const streak = getCurrentStreak(learning.xpByDay);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(WELCOME_KEY).then(value => {
      if (active) setWelcomeSeen(Boolean(value));
    }).catch(() => { if (active) setWelcomeSeen(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (learningReady && welcomeSeen === false && bubbleDismissed && !learning.lessonsDone && !learning.attempts.length &&
        !totalXp && activeTab === 'hoc' && !activeRoute && !subScreen) {
      setWelcome(true);
    }
  }, [learningReady, welcomeSeen, bubbleDismissed, learning.lessonsDone, learning.attempts.length, totalXp, activeTab, activeRoute, subScreen]);

  const markWelcome = useCallback(() => {
    setWelcome(false);
    setWelcomeSeen(true);
    setBubbleDismissed(true);
    void AsyncStorage.setItem(WELCOME_KEY, '1').catch(() => undefined);
  }, []);

  const popRoute = useCallback(() => {
    if (isDeletingAccount()) return;
    setRouteStack(prev => (prev.length > 0 ? prev.slice(0, -1) : prev));
  }, []);

  const openRoute = useCallback((route: string) => {
    if (isDeletingAccount()) return;
    const [rawPath, query] = route.split('?');
    const normalized = rawPath.replace(/\/+$/, '') || '/';
    const path = LEGACY_ROUTES[normalized] ?? normalized;
    route = query ? `${path}?${query}` : path;
    const tabTarget = TAB_ROUTES[path];
    if (tabTarget) {
      if (route === '/?learnerTour=1') {
        markWelcome();
        setTour(0);
      }
      setRouteStack([]);
      setSubScreen(null);
      setActiveTab(tabTarget);
      return;
    }
    if (
      path.startsWith('/bai-hoc/') ||
      path.startsWith('/kiem-tra/') ||
      path === '/on-tap' ||
      path === '/goi-thoai' ||
      /^\/goi\/(moi|[0-9a-f-]+)$/i.test(path) ||
      path === '/dang-nhap' ||
      isSocialRoute(path) ||
      Object.prototype.hasOwnProperty.call(moreRoutes, path)
    ) {
      setSubScreen(null);
      setRouteStack(prev => (prev[prev.length - 1] === route ? prev : [...prev, route]));
      return;
    }
    if (path.startsWith('/cai-dat/')) {
      setSubScreen(null);
      setRouteStack(previous => previous.at(-1) === '/cai-dat' ? previous : [...previous, '/cai-dat']);
    }
  }, [markWelcome]);

  useEffect(() => {
    let active = true;
    const follow = (url: string | null | undefined) => {
      const route = url ? deepLinkRoute(url) : null;
      if (active && route) {
        setPhotoStudy(false);
        openRoute(route);
      }
    };
    const subscription = Linking.addEventListener('url', ({ url }) => follow(url));
    void Linking.getInitialURL().then(follow).catch(() => undefined);
    return () => {
      active = false;
      subscription.remove();
    };
  }, [openRoute]);

  const replaceRoute = useCallback((route: string) => {
    setRouteStack(previous => [...previous.slice(0, -1), route]);
  }, []);

  useEffect(() => onAccountLocked(() => openRoute('/tai-khoan-bi-khoa')), [openRoute]);

  useEffect(() => {
    let alive = true;
    let stopSync: (() => void) | undefined;
    let stopReminders: (() => void) | undefined;
    void resumeDeleteCleanup().catch(() => undefined).then(() => {
      if (!alive) return;
      stopSync = startAccountSync();
      stopReminders = startStudyReminders();
    });
    const stopAudio = startAppAudio();
    return () => {
      alive = false;
      stopSync?.();
      stopAudio();
      stopReminders?.();
    };
  }, []);

  const selectTab = useCallback((tab: TabId) => {
    playSfx('chuyen_tab');
    triggerHaptic(10);
    setActiveTab(tab);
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
        if (isDeletingAccount()) return true;
        if (tour !== undefined) {
          setTour(undefined);
          return true;
        }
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
  }, [activeTab, subScreen, routeStack.length, tour]);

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
            showBubble={!bubbleDismissed && welcomeSeen !== true}
            onDismissBubble={() => setBubbleDismissed(true)}
            onOpenRoute={openRoute}
            onAskCuTit={() => setActiveTab('cu-tit')}
          />
        );
      case 'luyen-tap':
        return <PracticeScreen onOpenRoute={openRoute} />;
      case 'cu-tit':
        return <ChatScreen onRoleplay={() => openRoute('/nhap-vai')}
          capturePhoto={canPickStudyPhoto ? signal => pickStudyPhoto(true, signal) : undefined}
          onPhotoStudy={canPickStudyPhoto ? () => setPhotoStudy(true) : undefined}
          onCall={video => openRoute(`/goi-thoai?video=${video ? 1 : 0}`)} />;
      case 'ban-be':
        return <FriendsScreen onOpenProfile={() => openRoute('/ho-so/ten-hien-thi')}
          onOpenFind={() => openRoute('/ban-be/tim')}
          onOpenMessages={() => openRoute('/tin-nhan')}
          onMessageFriend={id => openRoute(`/tin-nhan/ban-be/${id}`)} />;
      case 'ho-so':
        return <ProfileScreen onOpen={setSubScreen} onOpenRoute={openRoute} />;
    }
  };

  const renderScreen = () => {
  if (activeRoute !== null) {
    if (onCallRoute) {
      const [path, query = ''] = activeRoute.split('?');
      const video = /(?:^|&)video=1(?:&|$)/.test(query);
      const cid = /(?:^|&)cid=([0-9a-f-]+)(?:&|$)/i.exec(query)?.[1];
      return <View style={[styles.container, { paddingTop: safeAreaInsets.top, paddingBottom: safeAreaInsets.bottom }]}>
        {path === '/goi-thoai' ? <TutorCallScreen key={activeRoute} video={video} onBack={popRoute} />
          : <CallScreen key={activeRoute} onBack={popRoute}
            target={path === '/goi/moi' ? { conversationId: cid, video }
              : { callId: path.slice(5), video, accept: /(?:^|&)accept=1(?:&|$)/.test(query) }} />}
      </View>;
    }
    if (activeRoute.startsWith('/kiem-tra/')) {
      const unitId = activeRoute.split('?')[0].slice('/kiem-tra/'.length);
      return (
        <View style={[styles.container, {
          paddingTop: safeAreaInsets.top,
          paddingBottom: safeAreaInsets.bottom,
          paddingLeft: safeAreaInsets.left,
          paddingRight: safeAreaInsets.right,
        }]}>
          <TestOutScreen key={unitId} unitId={unitId} onBack={popRoute} onOpen={openRoute} />
        </View>
      );
    }
    if (activeRoute.startsWith('/bai-hoc/')) {
      const lessonId = activeRoute.split('?')[0].slice('/bai-hoc/'.length);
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
              if (isDeletingAccount()) return;
              setRouteStack([]);
              setSubScreen(null);
              setActiveTab(tab);
            }}
            bottomInset={safeAreaInsets.bottom}
          />
        </View>
      );
    }

    const path = activeRoute.split('?')[0];
    const MoreComponent = moreRoutes[path];
    const socialRoute = isSocialRoute(path);
    const focused = path === '/nhap-vai' || path === '/ho-so/nhan-vat' ||
      /^\/tin-nhan\/(?!moi$)[0-9a-f-]+$/i.test(path);
    if (MoreComponent || socialRoute || path === '/dang-nhap') {
      const routeProps = { onBack: popRoute, open: openRoute, replace: replaceRoute,
        previousRoute: routeStack[routeStack.length - 2], route: activeRoute };
      return (
        <View
          style={[
            styles.container,
            {
              paddingTop: safeAreaInsets.top,
              paddingLeft: safeAreaInsets.left,
              paddingRight: safeAreaInsets.right,
              paddingBottom: focused ? safeAreaInsets.bottom : 0,
            },
          ]}
        >
          <View style={styles.tabContent}>
            {MoreComponent ? <MoreComponent key={activeRoute} {...routeProps} /> :
              socialRoute ? <SocialRoutes key={path} {...routeProps} route={path} /> :
                <LoginScreen key={activeRoute} open={openRoute} onBack={popRoute}
                  initialTab={activeRoute.endsWith('tab=dang-ky') ? 'register' : 'login'} />}
          </View>
          {!focused && <TabBar
            active={socialRoute ? 'ban-be' : MORE_ROUTE_TABS[path] ?? activeTab}
            onSelect={tab => {
              if (isDeletingAccount()) return;
              setRouteStack([]);
              setSubScreen(null);
              setActiveTab(tab);
            }}
            bottomInset={safeAreaInsets.bottom}
          />}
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
          <LoginScreen open={openRoute} onBack={() => setSubScreen(null)} />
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
              accessibilityLabel={tsp('back')}
              testID="nav-back"
              onPress={() => setSubScreen(null)}
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.backButtonPressed,
              ]}
            >
              <Text style={styles.backText}>‹ {tsp('back')}</Text>
            </Pressable>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {subScreen === 'call' && lang === 'en' ? tc('call.title') : SCREEN_TITLES[subScreen][lang]}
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
        onSelect={selectTab}
        bottomInset={safeAreaInsets.bottom}
        highlightedTab={tour === undefined ? undefined : introSteps[tour].tab}
      />
      {welcome && <WelcomeSheet bottomInset={safeAreaInsets.bottom} start={() => { markWelcome(); setTour(0); }}
        open={path => { markWelcome(); openRoute(path); }} />}
      {tour !== undefined && <TourOverlay step={tour} bottomInset={safeAreaInsets.bottom} change={setTour}
        finish={() => setTour(undefined)} open={path => { setTour(undefined); openRoute(path); }} />}
    </View>
  );
  };

  return <>
    {renderScreen()}
    {photoStudy && <Modal visible animationType="none" onRequestClose={() => setPhotoStudy(false)}>
      <View style={[styles.container, { paddingTop: safeAreaInsets.top, paddingBottom: safeAreaInsets.bottom }]}>
        <CameraStudyPage
          onBack={() => setPhotoStudy(false)}
          open={path => {
            setPhotoStudy(false);
            openRoute(path);
          }}
        />
      </View>
    </Modal>}
    {incoming.invite && <Modal animationType="none" visible onRequestClose={incoming.clear}>
      <View
        accessibilityRole="alert"
        accessibilityLabel={tc('call.incoming')}
        style={[styles.incomingStage, { paddingTop: safeAreaInsets.top + 84, paddingBottom: safeAreaInsets.bottom + 26 }]}
      >
        <View style={styles.incomingHeader}>
          <Text accessibilityRole="header" style={styles.incomingName} numberOfLines={2}>
            {incoming.invite.from.displayName}
          </Text>
          <Text style={styles.incomingStatus}>
            {incoming.invite.kind === 'video' ? tc('call.incomingKindVideo') : tc('call.incomingKindVoice')}
          </Text>
        </View>
        <View style={styles.incomingAvWrap}>
          <View style={styles.incomingAv}>
            <Text style={styles.incomingAvText}>
              {incomingAvatarLetter(incoming.invite.from.displayName)}
            </Text>
          </View>
        </View>
        <View style={styles.incomingBar}>
          <View style={styles.incomingCtl}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tc('call.decline')}
              onPress={() => {
                const invite = incoming.invite;
                incoming.clear();
                if (invite) void social.declineCall(invite.callId).catch(() => undefined);
              }}
              style={({ pressed }) => [styles.incomingBtn, styles.incomingNo, pressed && styles.incomingBtnPressed]}
            >
              <Svg width={44} height={44} viewBox="0 0 24 24" accessible={false}>
                <Path d={CALL_PHONE_PATH} fill="#fff" transform="rotate(135 12 12)" />
              </Svg>
            </Pressable>
            <Text style={styles.incomingCaption} accessible={false}>{tc('call.decline')}</Text>
          </View>
          <View style={styles.incomingCtl}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tc('call.accept')}
              onPress={() => {
                const invite = incoming.invite;
                if (!invite) return;
                incoming.clear();
                openRoute(`/goi/${invite.callId}?video=${invite.kind === 'video' ? 1 : 0}&accept=1`);
              }}
              style={({ pressed }) => [styles.incomingBtn, styles.incomingGo, pressed && styles.incomingBtnPressed]}
            >
              <Svg width={44} height={44} viewBox="0 0 24 24" accessible={false}>
                <Path d={CALL_PHONE_PATH} fill="#fff" />
              </Svg>
            </Pressable>
            <Text style={styles.incomingCaption} accessible={false}>{tc('call.accept')}</Text>
          </View>
        </View>
      </View>
    </Modal>}
  </>;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  tabContent: {
    flex: 1,
  },
  incomingStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 18,
    paddingHorizontal: 18,
    backgroundColor: theme.colors.canvas,
  },
  incomingHeader: { alignItems: 'center', gap: 8 },
  incomingName: {
    fontFamily: theme.fonts.display,
    fontSize: 34,
    lineHeight: 38,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  incomingStatus: {
    fontFamily: theme.fonts.body,
    fontSize: 20,
    lineHeight: 26,
    color: theme.colors.inkMuted,
    textAlign: 'center',
  },
  incomingAvWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  incomingAv: {
    width: 200,
    height: 200,
    borderRadius: 100,
    borderWidth: 5,
    borderColor: '#fff',
    backgroundColor: theme.colors.zoneFriends,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 2px 12px rgba(22, 70, 46, 0.12)',
  },
  incomingAvText: {
    fontFamily: theme.fonts.display,
    fontSize: 88,
    lineHeight: 96,
    color: theme.colors.accentText,
  },
  incomingBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: 36,
    width: '100%',
  },
  incomingCtl: { alignItems: 'center', gap: 8 },
  incomingBtn: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  incomingNo: { backgroundColor: '#d8453b' },
  incomingGo: { backgroundColor: theme.colors.accent },
  incomingBtnPressed: { opacity: 0.85, transform: [{ scale: 0.96 }] },
  incomingCaption: {
    fontFamily: theme.fonts.body,
    fontSize: 19,
    color: theme.colors.ink,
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
