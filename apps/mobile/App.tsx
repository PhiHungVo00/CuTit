import { playSfx, startAppAudio, triggerHaptic } from './src/audio/appAudio';
import { stopSample } from './src/audio/playSample';
import { useContentRelease } from './src/content/useContentRelease';
import { startAccountSync } from './src/sync/syncEngine';
/**
 * Bé Cu Tít — Bản làm thử React Native
 *
 * @format
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { CallCtl, CallStage } from './src/call/CallStage';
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
import { useHomeIntro } from './src/shell/useHomeIntro';
import { PracticeScreen } from './src/practice/PracticeScreen';
import { ProfileScreen } from './src/profile/ProfileScreen';
import { CallScreen } from './src/screens/CallScreen';
import { TutorCallScreen } from './src/screens/TutorCallScreen';
import { CameraStudyPage } from './src/more/CameraStudyPage';
import { isDeletingAccount, resumeDeleteCleanup } from './src/auth/deleteAccount';
import { HomeScreen, type SubScreen } from './src/screens/HomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { RecordScreen } from './src/screens/RecordScreen';
import { RemoteScreen } from './src/screens/RemoteScreen';
import { deepLinkRoute } from './src/shell/deepLink';
import { isStudyGoalHash, isStudyGoalLink, splitRouteHash } from './src/shell/studyGoalLink';
import { PushBanner } from './src/push/PushPromptCard';
import { openAnnouncementFromDeepLink, startPushWiring } from './src/push/pushWiring';
import { AccountNotice, useAccountNotice } from './src/shell/AccountNotice';
import { ScreenErrorBoundary } from './src/shell/ScreenErrorBoundary';
import { recordRoute } from './src/shell/routeTrail';
import { ServiceNotice } from './src/shell/ServiceNotice';
import { setUpdatePath, startUpdates } from './src/update/start';
import { UpdateLayer } from './src/update/UpdateLayer';
import { TabBar, type TabId } from './src/shell/TabBar';
import { TabStudyBar } from './src/shell/TabStudyBar';
import { HomeTour, PageTour, WelcomeSheet } from './src/shell/WelcomeIntro';
import { pageTourId, type PageTourId } from './src/shell/pageTourId';
import { dismissActiveTour } from './src/shell/tourTargets';
import { socialCallMessages } from './src/i18n/social';
import { spotlightMessages } from './src/i18n/shell';
import { useUiLanguage } from './src/i18n';
import { theme } from './src/theme';
import { AppAlertHost } from './src/ui/AppAlertHost';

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
  '/thong-bao': 'ho-so',
  '/thi-dua': 'ban-be',
};

/** Bọc riêng để lỗi khi dựng màn rơi vào ScreenErrorBoundary, không làm tắt app. */
function ScreenView({ render }: { render: () => ReactNode }) {
  return render();
}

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
        <ServiceNotice>
          <UpdateLayer><AppContent /></UpdateLayer>
        </ServiceNotice>
      </View>
    </SafeAreaProvider>
  );
}

function AppContent() {
  const screenInsets = useSafeAreaInsets();
  const { notice, clear: clearNotice, banner } = useAccountNotice();
  const safeAreaInsets = banner ? { ...screenInsets, top: 0 } : screenInsets;
  const tsp = spotlightMessages.useT();
  const tc = socialCallMessages.useT();
  const lang = useUiLanguage();
  const learning = useLearningState();
  const learningReady = useLearningReady();
  const [photoStudy, setPhotoStudy] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('hoc');
  const [initialLinkReady, setInitialLinkReady] = useState(false);
  const [chatTarget, setChatTarget] = useState<{ scenarioId?: string; conversationId?: string }>({});
  const [subScreen, setSubScreen] = useState<SubScreen | null>(null);
  const [routeStack, setRouteStack] = useState<string[]>([]);
  const [homeHash, setHomeHash] = useState<string>();
  const clearHomeHash = useCallback(() => setHomeHash(undefined), []);
  const [tourReplay, setTourReplay] = useState<{ id: PageTourId; nonce: number } | null>(null);
  const replaySeqRef = useRef(0);

  const activeRoute = routeStack.length > 0 ? routeStack[routeStack.length - 1] : null;
  const currentRoutePath = activeRoute ?? (activeTab === 'hoc' ? '/' : activeTab === 'luyen-tap' ? '/luyen-tap-chung' : activeTab === 'cu-tit' ? '/hoi-thoai' : activeTab === 'ban-be' ? '/ban-be' : '/ho-so');
  const currentRouteRef = useRef('/');
  currentRouteRef.current = currentRoutePath;
  useEffect(() => {
    setUpdatePath(currentRoutePath);
    recordRoute(currentRoutePath);
  }, [currentRoutePath]);
  const onCallRoute = Boolean(activeRoute?.startsWith('/goi/') || activeRoute?.startsWith('/goi-thoai'));
  const incoming = useIncomingCall(!photoStudy && !onCallRoute && subScreen !== 'call');
  useContentRelease(activeRoute, photoStudy || subScreen === 'call' || subScreen === 'record' || Boolean(incoming.invite));
  const totalXp = getTotalXp(learning.xpByDay);
  const streak = getCurrentStreak(learning.xpByDay, new Date(), learning.frozenDays);

  const { welcome, tour, autoPageTour, bubble, setTour, startTour, replayTour, leaveWelcome, finishTour, closeBubble } = useHomeIntro({
    ready: learningReady && initialLinkReady,
    hasProgress: Boolean(learning.lessonsDone || learning.attempts.length || totalXp),
    onHome: activeTab === 'hoc' && !activeRoute && !subScreen && !homeHash,
    routeKey: currentRoutePath,
  });

  const activePageTourId = onCallRoute || subScreen !== null ? undefined : pageTourId(currentRoutePath);
  const tourPaused =
    photoStudy ||
    Boolean(incoming.invite) ||
    Boolean(notice) ||
    onCallRoute ||
    subScreen !== null ||
    currentRoutePath.split('?')[0] === '/dang-nhap' ||
    currentRoutePath.split('?')[0] === '/bat-dau' ||
    currentRoutePath.startsWith('/kiem-tra/');

  const popRoute = useCallback(() => {
    if (isDeletingAccount()) return;
    setTourReplay(null);
    setRouteStack(prev => (prev.length > 0 ? prev.slice(0, -1) : prev));
  }, []);

  const openRoute = useCallback((route: string) => {
    if (isDeletingAccount()) return;
    const [routeWithoutHash, hash] = splitRouteHash(route);
    const [rawPath, rawQuery] = routeWithoutHash.split('?');
    const normalized = rawPath.replace(/\/+$/, '') || '/';
    const path = LEGACY_ROUTES[normalized] ?? normalized;
    const queryParams = rawQuery ? new URLSearchParams(rawQuery) : null;
    const replayScreen = queryParams?.get('screenTour') === '1';
    const replayLearner = path === '/' && queryParams?.get('learnerTour') === '1';
    queryParams?.delete('screenTour');
    const query = queryParams?.toString() ?? '';
    route = query ? `${path}?${query}` : path;
    const targetTourId = pageTourId(path);
    setTourReplay(replayScreen && targetTourId ? { id: targetTourId, nonce: ++replaySeqRef.current } : null);
    if (path === '/' && isStudyGoalHash(hash)) {
      setHomeHash(hash);
      setPhotoStudy(false);
    } else {
      clearHomeHash();
    }
    const tabTarget = TAB_ROUTES[path];
    if (tabTarget) {
      if (replayLearner) replayTour();
      if (tabTarget === 'cu-tit') {
        setChatTarget({
          scenarioId: queryParams?.get('tinh-huong') ?? undefined,
          conversationId: queryParams?.get('cuoc') ?? undefined,
        });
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
  }, [clearHomeHash, replayTour]);

  useEffect(() => {
    let active = true;
    const follow = (url: string | null | undefined) => {
      const route = url ? deepLinkRoute(url) : null;
      if (!active || !route) return;
      setPhotoStudy(false);
      if (!isStudyGoalLink(route) && /^becutit:\/\/app(\/|$)/i.test(url ?? '')) {
        openAnnouncementFromDeepLink(route);
      } else {
        openRoute(route);
      }
    };
    const subscription = Linking.addEventListener('url', ({ url }) => follow(url));
    void Linking.getInitialURL().then(follow).catch(() => undefined).finally(() => {
      if (active) setInitialLinkReady(true);
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [openRoute]);

  const replaceRoute = useCallback((route: string) => {
    setRouteStack(previous => [...previous.slice(0, -1), route]);
  }, []);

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
    const stopUpdates = startUpdates();
    return () => {
      alive = false;
      stopSync?.();
      stopAudio();
      stopUpdates();
      stopReminders?.();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    let stopPush: (() => void) | undefined;
    void resumeDeleteCleanup().catch(() => undefined).then(() => {
      if (!alive) return;
      stopPush = startPushWiring(openRoute, () => currentRouteRef.current);
    });
    return () => {
      alive = false;
      stopPush?.();
    };
  }, [openRoute]);

  const selectTab = useCallback((tab: TabId) => {
    playSfx('chuyen_tab');
    triggerHaptic(10);
    setTourReplay(null);
    clearHomeHash();
    setActiveTab(tab);
  }, [clearHomeHash]);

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
        if (dismissActiveTour()) return true;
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
            hash={homeHash}
            onGoalDismissed={clearHomeHash}
            bubble={bubble}
            onDismissBubble={closeBubble}
            onOpenRoute={openRoute}
            onAskCuTit={() => setActiveTab('cu-tit')}
          />
        );
      case 'luyen-tap':
        return <PracticeScreen onOpenRoute={openRoute} />;
      case 'cu-tit':
        return <ChatScreen scenarioId={chatTarget.scenarioId} initialConversationId={chatTarget.conversationId}
          onRoleplay={() => openRoute('/nhap-vai')} onOpenRoute={openRoute}
          capturePhoto={canPickStudyPhoto ? signal => pickStudyPhoto(true, signal) : undefined}
          onPhotoStudy={canPickStudyPhoto ? () => setPhotoStudy(true) : undefined}
          onCall={video => openRoute(`/goi-thoai?video=${video ? 1 : 0}`)} />;
      case 'ban-be':
        return <FriendsScreen onOpenProfile={() => openRoute('/ho-so/ten-hien-thi')}
          onOpenFind={() => openRoute('/ban-be/tim')}
          onOpenMessages={() => openRoute('/tin-nhan')}
          onOpenCompete={() => openRoute('/thi-dua')}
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
      return <View style={[styles.container, path === '/goi-thoai' && { paddingTop: safeAreaInsets.top, paddingBottom: safeAreaInsets.bottom }]}>
        {path === '/goi-thoai' ? <TutorCallScreen key={activeRoute} video={video} onBack={popRoute} onHome={() => openRoute('/')} onOpenRoute={openRoute} />
          : <CallScreen key={activeRoute} onBack={popRoute} insets={safeAreaInsets}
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
                <LoginScreen key={activeRoute} open={openRoute} onBack={popRoute} onDone={() => openRoute('/ho-so')}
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
      <TabStudyBar
        streak={streak}
        xp={totalXp}
        topInset={safeAreaInsets.top}
        refreshKey={activeTab}
        onOpenProgress={() => openRoute('/tien-do')}
        onOpenNotifications={() => openRoute('/thong-bao')}
      />
      <View style={styles.tabContent}>{renderTabContent()}</View>
      <TabBar
        active={activeTab}
        onSelect={selectTab}
        bottomInset={safeAreaInsets.bottom}
      />
      {welcome && <WelcomeSheet bottomInset={safeAreaInsets.bottom} start={startTour}
        open={path => { leaveWelcome(); openRoute(path); }} />}
      {tour !== undefined && <HomeTour step={tour} topInset={safeAreaInsets.top} bottomInset={safeAreaInsets.bottom}
        paused={tourPaused} onStepChange={setTour}
        onClose={finishTour} open={path => { finishTour(); openRoute(path); }} />}
    </View>
  );
  };

  return <>
    <AccountNotice notice={notice} clear={clearNotice} path={currentRoutePath} open={openRoute} topInset={screenInsets.top} />
    <ScreenErrorBoundary resetKey={currentRoutePath} onReport={() => openRoute('/gop-y?loai=loi')}>
      <ScreenView render={renderScreen} />
    </ScreenErrorBoundary>
    <PushBanner topInset={safeAreaInsets.top} onOpen={openRoute} />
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
      <CallStage
        accessibilityRole="alert"
        accessibilityLabel={tc('call.incoming')}
        title={incoming.invite.from.displayName}
        status={incoming.invite.kind === 'video' ? tc('call.incomingKindVideo') : tc('call.incomingKindVoice')}
        avatar={incoming.invite.from.displayName}
        avatarId={incoming.invite.from.id}
        blue
        ring
        topInset={safeAreaInsets.top}
        bottomInset={safeAreaInsets.bottom}
        leftInset={safeAreaInsets.left}
        rightInset={safeAreaInsets.right}
        bar={
          <>
            <CallCtl
              testID="call-decline"
              tone="no"
              icon="phone"
              hang
              caption={tc('call.decline')}
              accessibilityLabel={tc('call.decline')}
              onPress={() => {
                const invite = incoming.invite;
                incoming.clear();
                if (invite) void social.declineCall(invite.callId).catch(() => undefined);
              }}
            />
            <CallCtl
              testID="call-accept"
              tone="go"
              icon="phone"
              caption={tc('call.accept')}
              accessibilityLabel={tc('call.accept')}
              onPress={() => {
                const invite = incoming.invite;
                if (!invite) return;
                incoming.clear();
                openRoute(`/goi/${invite.callId}?video=${invite.kind === 'video' ? 1 : 0}&accept=1`);
              }}
            />
          </>
        }
      />
    </Modal>}
    <AppAlertHost open={route => { setPhotoStudy(false); openRoute(route); }} />
    {activePageTourId && (autoPageTour || tourReplay?.id === activePageTourId) && (
      <PageTour
        key={currentRoutePath.split('?')[0]}
        id={activePageTourId}
        automatic={autoPageTour}
        replay={tourReplay?.id === activePageTourId ? tourReplay.nonce : 0}
        topInset={safeAreaInsets.top}
        bottomInset={safeAreaInsets.bottom}
        paused={tourPaused}
        open={openRoute}
        onClose={() => setTourReplay(current => (current?.id === activePageTourId ? null : current))}
      />
    )}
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
