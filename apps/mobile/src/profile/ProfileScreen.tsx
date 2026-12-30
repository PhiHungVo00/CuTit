/**
 * Tab Hồ sơ — dựng theo web `ProfileRoute` / `ProfileScreen` / `AvatarEditor`
 * (`apps/mfe-learner/src/profile/`, `packages/ui/src/cu/cu-profile.css`)
 * và ảnh Web đã duyệt. Công cụ QA độc lập chỉ có trong bản Debug.
 */
import { useEffect, useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { request } from '@vietlearning/api-client';
import { FriendsResponseSchema } from '@vietlearning/contracts/api';
import { SocialMeSchema } from '@vietlearning/contracts/api/chat-social';
import { session, type AuthUser } from '../auth/session';
import { settingsMessages } from '../i18n/messages';
import { settingsFullMessages } from '../i18n/learner';
import { debugNetwork } from '../networkUrls';
import { useOnlineStatus } from '../shell/networkStatus';
import { useUiLanguage } from '../i18n';
import { getCurrentStreak, useLearningState } from '../lesson/learningStore';
import type { SubScreen } from '../screens/HomeScreen';
import { theme } from '../theme';
import { tourTarget, useTourScroll } from '../shell/tourTargets';
import { CuIcon, type CuIconId } from '../ui/CuIcon';
import { MoreIcon } from '../more/MoreParts';
import { ProfileInsights } from './ProfileInsights';
import { ProfileNotices } from './ProfileNotices';
import { ownAvatar } from './AvatarPage';
import { removeProfileAvatar, takeProfileSave } from './profileChanges';
import { useUnreadBadge } from '../push/useUnreadBadge';

const cutitWave = require('../assets/cutit/cutit-chao.webp');

interface StatItem {
  key: string;
  icon: CuIconId;
  label: string;
  value: string;
  bg: string;
}

interface TestMenuItem {
  key: SubScreen;
  title: string;
  subtitle: string;
  testID: string;
  marker: string;
  markerBg: string;
}

const TEST_ITEMS: readonly TestMenuItem[] = [
  {
    key: 'login',
    title: 'Đăng nhập',
    subtitle: 'Tài khoản khách và phiên làm việc',
    testID: 'nav-login',
    marker: '01',
    markerBg: theme.colors.zonePassport,
  },
  {
    key: 'remote',
    title: 'Bài tập nạp động',
    subtitle: 'Thử tải màn bài tập từ xa',
    testID: 'nav-remote',
    marker: '02',
    markerBg: theme.colors.zonePractice,
  },
  {
    key: 'record',
    title: 'Ghi âm',
    subtitle: 'Thử thu âm giọng nói trên máy',
    testID: 'nav-record',
    marker: '03',
    markerBg: theme.colors.zoneStory,
  },
  {
    key: 'call',
    title: 'Gọi thử',
    subtitle: 'Thử màn gọi với Bé Cu Tít',
    testID: 'nav-call',
    marker: '04',
    markerBg: theme.colors.zoneFriends,
  },
];

export interface ProfileScreenProps {
  onOpen: (screen: SubScreen) => void;
  onOpenRoute?: (route: string) => void;
}

export function ProfileScreen({ onOpen, onOpenRoute }: ProfileScreenProps) {
  const t = settingsMessages.useT();
  const tourScroll = useTourScroll(['profile-settings', 'profile-progress']);
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const { width } = useWindowDimensions();
  const titleSize = Math.max(23, Math.min(31, width * .065));
  const meadowWidth = Math.max(36, Math.min(104, width * .14));
  const learning = useLearningState();
  const online = useOnlineStatus();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [handle, setHandle] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<string>();
  const [editOpen, setEditOpen] = useState(false);
  const [saved, setSaved] = useState<ReturnType<typeof takeProfileSave>>();
  const [removeFailed, setRemoveFailed] = useState(false);
  const [removing, setRemoving] = useState(false);
  const removal = useRef<AbortController | null>(null);
  const [qaOpen, setQaOpen] = useState(false);
  const feedbackUnread = useUnreadBadge('feedback');
  const hasNotices = useUnreadBadge('notices');
  const [bannerSize, setBannerSize] = useState({ width: 0, height: 0 });

  const streak = getCurrentStreak(learning.xpByDay, new Date(), learning.frozenDays);
  const studyMinutes = Math.round(Object.values(learning.studySecondsByDay).reduce((sum, sec) => sum + sec, 0) / 60);
  const stats: StatItem[] = [
    { key: 'streak', icon: 'flag', label: t('statStreak'), value: t(streak === 1 ? 'daysOne' : 'daysN', { n: streak }), bg: theme.colors.metricStreakBg },
    { key: 'minutes', icon: 'clock', label: t('statMinutes'), value: t('minutesN', { n: studyMinutes }), bg: theme.colors.metricMinutesBg },
    { key: 'words', icon: 'book', label: t('statWords'), value: String(Object.values(learning.srs).filter(card => card.repetitions >= 3).length), bg: theme.colors.metricWordsBg },
    { key: 'badges', icon: 'stamp', label: t('statBadges'), value: String(learning.badges.length), bg: theme.colors.metricBadgesBg },
  ];

  useEffect(() => {
    let active = true;
    let firstLoad = true;
    let controller = new AbortController();
    const loadProfile = () => {
      controller.abort();
      controller = new AbortController();
      const { signal } = controller;
      void session.info()
        .then(info => {
          if (!active || signal.aborted) return;
          setUser(info);
          if (firstLoad) {
            firstLoad = false;
            setSaved(takeProfileSave(info?.userId));
          }
          if (!info) {
            setDisplayName(null);
            setHandle(null);
            setAvatar(undefined);
            return;
          }
          void request('/v1/friends', {
            schema: FriendsResponseSchema, signal,
            getToken: rejected => session.getUserToken(info, rejected),
          }).then(profile => { if (active && !signal.aborted) setDisplayName(profile.displayName); }).catch(() => undefined);
          if (info.kind === 'account') {
            void request('/v1/chat/settings', {
              schema: SocialMeSchema, signal,
              getToken: rejected => session.getUserToken(info, rejected),
            }).then(social => { if (active && !signal.aborted) setHandle(social.handle ?? null); }).catch(() => undefined);
            void ownAvatar(info, signal).then(image => { if (active && !signal.aborted) setAvatar(image); }).catch(() => undefined);
          } else {
            setHandle(null);
            setAvatar(undefined);
          }
        })
        .catch(() => undefined);
    };
    loadProfile();
    const offUser = session.onUserChange(() => {
      firstLoad = false;
      takeProfileSave(undefined);
      removal.current?.abort();
      removal.current = null;
      setRemoving(false);
      setRemoveFailed(false);
      setSaved(undefined);
      setDisplayName(null);
      setHandle(null);
      setAvatar(undefined);
      loadProfile();
    });
    return () => {
      active = false;
      offUser();
      controller.abort();
      removal.current?.abort();
    };
  }, []);

  const isGuest = user?.kind !== 'account';

  const openRoute = (route: string) => onOpenRoute?.(route);
  const removeAvatar = async () => {
    if (!avatar || user?.kind !== 'account' || !online || removal.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    removal.current = controller;
    setRemoving(true);
    setSaved(undefined);
    setRemoveFailed(false);
    try {
      await removeProfileAvatar(user.userId, signal);
      if (!signal.aborted) {
        setAvatar(undefined);
        setSaved('avatarSaved');
      }
    } catch {
      if (!signal.aborted) setRemoveFailed(true);
    } finally {
      if (removal.current === controller && !signal.aborted) {
        removal.current = null;
        setRemoving(false);
      }
    }
  };

  return (
    <ScrollView
      ref={tourScroll.scrollRef}
      onScroll={tourScroll.onScroll}
      scrollEventThrottle={32}
      testID="profile-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Đầu trang (.app-head) vùng passport */}
      <View style={styles.headShadow}>
        <View style={styles.head}>
          <Text accessibilityRole="header" style={[styles.title, { fontSize: titleSize, lineHeight: titleSize * 1.2 }]}>
            {t('profileTitle')}
          </Text>
          <Pressable
            ref={tourTarget('profile-settings')}
            accessibilityRole="button"
            accessibilityLabel={t('rowSettings')}
            onPress={() => openRoute('/cai-dat')}
            style={({ pressed }) => [
              styles.settingsBtn,
              pressed && styles.pressedSoft,
            ]}
          >
            <CuIcon id="gear" size={20} color={theme.colors.ink} />
          </Pressable>
        </View>
      </View>

      {/* Lời nhắc về ảnh, tên (.profile-notice), chỉ tải khi Gateway báo có */}
      {hasNotices && user && <ProfileNotices key={user.userId} user={user} onOpenRoute={openRoute} />}

      {/* Thẻ danh tính (.card.profile-identity) */}
      <View style={styles.identityCard}>
        <View
          style={styles.identityBanner}
          onLayout={event => {
            const { width, height } = event.nativeEvent.layout;
            setBannerSize(prev =>
              prev.width === width && prev.height === height
                ? prev
                : { width, height },
            );
          }}
        >
          {bannerSize.width > 0 && bannerSize.height > 0 && (
            <Svg
              width={bannerSize.width}
              height={bannerSize.height}
              style={styles.bannerBg}
              pointerEvents="none"
            >
              <Defs>
                <LinearGradient
                  id="passportGrad"
                  x1="0%"
                  y1="0%"
                  x2="96.6%"
                  y2="25.9%"
                >
                  <Stop
                    offset="55%"
                    stopColor={theme.colors.passportBannerStart}
                  />
                  <Stop
                    offset="100%"
                    stopColor={theme.colors.passportBannerEnd}
                  />
                </LinearGradient>
              </Defs>
              <Rect
                x={0}
                y={0}
                width={bannerSize.width}
                height={bannerSize.height}
                rx={12}
                ry={12}
                fill="url(#passportGrad)"
              />
            </Svg>
          )}

          <View style={styles.identityBannerInner}>
            <Image
              source={avatar ? { uri: avatar } : cutitWave}
              style={styles.avatar}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
            />

            <View style={styles.identityText}>
              <Text style={styles.profileName}>{displayName ?? t('passportName')}</Text>
              {isGuest ? (
                <Text style={styles.profileStatus}>{t('profileGuest')}</Text>
              ) : handle ? (
                <Text testID="profile-handle" style={styles.profileStatus}>{`@${handle}`}</Text>
              ) : null}
            </View>

            <View style={[styles.meadowWrap, { width: meadowWidth, height: meadowWidth * .82 }]} pointerEvents="none">
              <CuIcon id="village-prop" width={meadowWidth} height={meadowWidth * .82} />
            </View>
          </View>
        </View>

        {isGuest && (
          <View style={styles.authRow}>
            <Pressable
              testID="profile-register"
              accessibilityRole="button"
              accessibilityLabel={t('profileRegister')}
              onPress={() => openRoute('/dang-nhap?tab=dang-ky')}
              style={({ pressed }) => [
                styles.authPrimary,
                pressed && styles.authPrimaryPressed,
              ]}
            >
              <Text style={styles.authPrimaryText}>{t('profileRegister')}</Text>
            </Pressable>
            <Pressable
              testID="profile-signin"
              accessibilityRole="button"
              accessibilityLabel={t('profileSignIn')}
              onPress={() => openRoute('/dang-nhap')}
              style={({ pressed }) => [
                styles.authQuiet,
                pressed && styles.pressedSoft,
              ]}
            >
              <Text style={styles.authQuietText}>{t('profileSignIn')}</Text>
            </Pressable>
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: editOpen }}
          onPress={() => setEditOpen(prev => !prev)}
          style={({ pressed }) => [
            styles.editToggle,
            !isGuest && styles.editToggleBordered,
            pressed && styles.pressedSoft,
          ]}
        >
          <Text style={styles.editTriangle}>{editOpen ? '▼' : '▶'}</Text>
          <Text style={styles.editLabel}>{t('profileEdit')}</Text>
        </Pressable>

        {editOpen && (
          <View style={styles.editList}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('avatarCreate')}
              onPress={() => openRoute('/ho-so/nhan-vat')}
              style={({ pressed }) => [
                styles.linkRow,
                styles.linkRowBorder,
                pressed && styles.pressedSoft,
              ]}
            >
              <CuIcon id="user" size={20} />
              <Text style={styles.linkLabel}>{t('avatarCreate')}</Text>
              <Text style={styles.chev} accessible={false}>
                ›
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('rowDisplayName')}
              onPress={() => openRoute('/ho-so/ten-hien-thi')}
              style={({ pressed }) => [
                styles.linkRow,
                pressed && styles.pressedSoft,
              ]}
            >
              <CuIcon id="book" size={20} />
              <Text style={styles.linkLabel}>{t('rowDisplayName')}</Text>
              <Text style={styles.chev} accessible={false}>
                ›
              </Text>
            </Pressable>
            {!isGuest && avatar ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={ts(removing ? 'avatarBusy' : 'avatarRemove')}
                disabled={removing || !online}
                onPress={() => void removeAvatar()}
                style={({ pressed }) => [styles.editToggle, styles.editToggleBordered, pressed && styles.pressedSoft]}
              >
                <Text style={styles.editLabel}>{ts(removing ? 'avatarBusy' : 'avatarRemove')}</Text>
              </Pressable>
            ) : null}
          </View>
        )}
        {saved ? <Text accessibilityLiveRegion="polite" style={styles.linkLabel}>{ts(saved)}</Text> : null}
        {removeFailed ? <Text accessibilityRole="alert" style={styles.profileStatus}>{ts('avatarFail')}</Text> : null}
      </View>

      {/* Lưới số liệu 2×2 (.passport-metrics) */}
      <View ref={tourTarget('profile-progress')} collapsable={false} style={styles.metricsGrid} accessibilityLabel={t('statsLabel')}>
        {[0, 2].map(start => (
          <View key={start} style={styles.metricsRow}>
            {stats.slice(start, start + 2).map(stat => (
              <Pressable
                key={stat.key}
                accessibilityRole="button"
                accessibilityLabel={`${stat.label}: ${stat.value}`}
                onPress={() => openRoute('/tien-do')}
                style={({ pressed }) => [
                  styles.metricTile,
                  { backgroundColor: stat.bg },
                  pressed && styles.metricPressed,
                ]}
              >
                <CuIcon id={stat.icon} size={20} />
                <View style={styles.metricCopy}>
                  <Text style={styles.metricLabel}>{stat.label}</Text>
                  <Text style={styles.metricValue}>{stat.value}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        ))}
      </View>

      {/* Sổ huy hiệu + XP trong 7 ngày qua */}
      <ProfileInsights xpByDay={learning.xpByDay} badges={learning.badges} />

      {/* Thẻ lối vào (Tiến độ học, Trợ giúp & góp ý) */}
      <View style={styles.linksCard}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('rowProgress')}
          onPress={() => openRoute('/tien-do')}
          style={({ pressed }) => [
            styles.linkRow,
            styles.linkRowBorder,
            pressed && styles.pressedSoft,
          ]}
        >
          <CuIcon id="flag" size={20} />
          <Text style={styles.linkLabel}>{t('rowProgress')}</Text>
          <Text style={styles.chev} accessible={false}>
            ›
          </Text>
        </Pressable>
        <Pressable
          testID="profile-compete"
          accessibilityRole="button"
          accessibilityLabel={lang === 'en' ? 'Compete' : 'Thi đua'}
          onPress={() => openRoute('/thi-dua')}
          style={({ pressed }) => [
            styles.linkRow,
            styles.linkRowBorder,
            pressed && styles.pressedSoft,
          ]}
        >
          <MoreIcon id="sparkle" size={20} />
          <Text style={styles.linkLabel}>{lang === 'en' ? 'Compete' : 'Thi đua'}</Text>
          <Text style={styles.chev} accessible={false}>
            ›
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          testID="profile-help"
          accessibilityLabel={feedbackUnread ? `${t('rowHelp')}, ${ts('rowFeedbackDot')}` : t('rowHelp')}
          onPress={() => openRoute('/tro-giup')}
          style={({ pressed }) => [
            styles.linkRow,
            pressed && styles.pressedSoft,
          ]}
        >
          <CuIcon id="chat" size={20} />
          <View style={styles.helpLabel}>
            <Text style={styles.helpLabelText}>{t('rowHelp')}</Text>
            {feedbackUnread && <View testID="profile-feedback-unread" style={styles.unreadDot} accessible={false} />}
          </View>
          <Text style={styles.chev} accessible={false}>
            ›
          </Text>
        </Pressable>
      </View>

      {/* Bản phát hành không có mục QA. Debug có công cụ thật riêng, mặc định đóng. */}
      {debugNetwork && <View style={styles.section}>
        <Pressable
          testID="debug-qa-open"
          accessibilityRole="button"
          accessibilityLabel="Debug QA"
          accessibilityState={{ expanded: qaOpen }}
          onPress={() => setQaOpen(value => !value)}
          style={({ pressed }) => [styles.qaToggle, pressed && styles.pressedSoft]}
        >
          <CuIcon id="gear" size={20} />
          <Text style={styles.linkLabel}>Debug QA</Text>
          <Text style={styles.chev} accessible={false}>{qaOpen ? '⌃' : '›'}</Text>
        </Pressable>
        {qaOpen && <View style={styles.testList}>
          {TEST_ITEMS.map(item => {
            const title = lang === 'en' ? ({
              login: 'Sign in',
              remote: 'Dynamic exercise',
              record: 'Record audio',
              call: 'Test call',
            }[item.key]) : item.title;
            const subtitle = lang === 'en' ? ({
              login: 'Guest account and session',
              remote: 'Try loading a remote exercise screen',
              record: 'Try recording voice on this device',
              call: 'Try calling with Bé Cu Tít',
            }[item.key]) : item.subtitle;
            return (
            <Pressable
              key={item.key}
              testID={item.testID}
              accessibilityRole="button"
              accessibilityLabel={title}
              onPress={() => onOpen(item.key)}
              style={({ pressed }) => [
                styles.testCard,
                pressed && styles.testCardPressed,
              ]}
            >
              <View style={[styles.marker, { backgroundColor: item.markerBg }]}>
                <Text style={styles.markerText}>{item.marker}</Text>
              </View>
              <View style={styles.testCardBody}>
                <Text style={styles.testCardTitle}>{title}</Text>
                <Text style={styles.testCardSubtitle}>{subtitle}</Text>
              </View>
              <Text style={styles.testChevron} accessible={false}>
                ›
              </Text>
            </Pressable>
            );
          })}
        </View>}
      </View>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  content: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 640,
    paddingHorizontal: 13,
    paddingTop: 14,
    paddingBottom: 20,
  },
  // Đầu trang
  headShadow: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 2,
    marginBottom: 16,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: theme.colors.zonePassport,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 9,
    paddingVertical: 8,
  },
  title: {
    fontFamily: theme.fonts.display,
    flexShrink: 1,
    letterSpacing: -0.5,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  settingsBtn: {
    minWidth: 44,
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
  // Thẻ danh tính
  identityCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
    gap: 8,
  },
  identityBanner: {
    position: 'relative',
    minHeight: 104,
    borderRadius: 12,
    backgroundColor: theme.colors.passportBannerStart,
    overflow: 'hidden',
  },
  bannerBg: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  identityBannerInner: {
    minHeight: 104,
    padding: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: theme.colors.zonePassport,
    flexShrink: 0,
  },
  identityText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  profileName: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 27.5,
    letterSpacing: -0.3,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  profileStatus: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 23,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  meadowWrap: {
    alignSelf: 'flex-end',
    opacity: 0.35,
    flexShrink: 0,
    marginLeft: -4,
  },
  authRow: {
    flexDirection: 'row',
    gap: 8,
  },
  authPrimary: {
    flex: 1,
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 10,
    marginBottom: 3,
  },
  authPrimaryPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  authPrimaryText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 20,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  authQuiet: {
    flex: 1,
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  authQuietText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 17,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  editToggle: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  editToggleBordered: {
    borderColor: theme.colors.line,
  },
  editTriangle: {
    fontSize: 11,
    lineHeight: 14,
    color: theme.colors.ink,
  },
  editLabel: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 18,
    color: theme.colors.ink,
    textDecorationLine: 'underline',
    includeFontPadding: false,
  },
  editList: {
    paddingHorizontal: 4,
  },
  // Lưới 2×2 số liệu
  metricsGrid: {
    gap: 8,
    marginVertical: 16,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  metricTile: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  metricPressed: {
    opacity: 0.85,
  },
  metricCopy: {
    flex: 1,
    minWidth: 0,
  },
  metricLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  metricValue: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 25.3,
    color: theme.colors.ink,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  // Danh sách lối vào
  linksCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 13,
    paddingVertical: 13,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingVertical: 8,
  },
  linkRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  linkLabel: {
    flex: 1,
    minWidth: 0,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  helpLabel: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  helpLabelText: {
    flexShrink: 1,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.dangerInk,
  },
  chev: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  // Công cụ QA chỉ có ở bản Debug.
  section: {
    gap: 10,
    marginTop: 16,
  },
  qaToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  testList: {
    gap: 10,
  },
  testCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 72,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderBottomWidth: 3,
    borderBottomColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  testCardPressed: {
    backgroundColor: theme.colors.surface2,
    borderBottomWidth: 1,
    transform: [{ translateY: 2 }],
  },
  marker: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  markerText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    color: theme.colors.heading,
    includeFontPadding: false,
  },
  testCardBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  testCardTitle: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 16,
    lineHeight: 22,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  testCardSubtitle: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  testChevron: {
    fontFamily: theme.fonts.display,
    fontSize: 24,
    lineHeight: 24,
    color: theme.colors.accentText,
    paddingLeft: 4,
  },
});
