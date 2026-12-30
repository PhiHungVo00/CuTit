/**
 * Màn Thông báo (`/thong-bao`) — khớp `apps/host-shell/src/screens/thong-bao/NotificationsRoute.tsx`
 * và `notifications.css`.
 */
import { useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { defineMessages, useUiLanguage } from '../i18n';
import type { SubRouteProps } from '../more';
import { MoreIcon } from '../more/MoreParts';
import { theme } from '../theme';
import type { InboxItem } from './inbox';
import { markAllInboxItemsRead, markInboxItemRead, useInbox } from './useInbox';

const cutitWave = require('../assets/cutit/cutit-chao.webp');
const cutitThink = require('../assets/cutit/cutit-suy-nghi.webp');
const cutitHappy = require('../assets/cutit/cutit-an-mung.webp');

type FilterKey = 'all' | 'friend' | 'profile' | 'feedback' | 'announcement';
const FILTER_ORDER: Exclude<FilterKey, 'all'>[] = ['friend', 'profile', 'feedback', 'announcement'];

const notificationsMessages = defineMessages(
  {
    title: 'Thông báo',
    unreadCount: 'chưa đọc',
    allCaughtUp: 'Đã xem hết rồi!',
    offlineBadge: 'Ngoại tuyến',
    markAll: 'Đánh dấu đã xem',
    groupNew: 'Mới',
    groupSeen: 'Đã xem',
    filterLabel: 'Lọc thông báo theo loại',
    filterAll: 'Tất cả',
    filterFriend: 'Kết bạn',
    filterProfile: 'Hồ sơ',
    filterFeedback: 'Góp ý',
    filterAnnouncement: 'Bản tin',
    tagFriend: 'Kết bạn',
    tagProfile: 'Hồ sơ',
    tagFeedback: 'Góp ý',
    tagAnnouncement: 'Bản tin',
    actionFriend: 'Xem lời mời',
    actionAvatar: 'Đổi ảnh',
    actionName: 'Đổi tên',
    actionFeedback: 'Xem trả lời',
    actionAnnouncement: 'Mở ngay',
    loading: 'Đang tải thông báo…',
    offline: 'Kết nối mạng để xem thông báo.',
    offlineHint: 'Khi có mạng trở lại, Cu Tít sẽ đưa thư mới cho bạn.',
    retry: 'Thử lại',
    failed: 'Chưa tải được thông báo.',
    failedHint: 'Bạn thử lại sau một chút nhé.',
    empty: 'Bạn chưa có thông báo nào.',
    emptyHint: 'Khi có tin mới, Cu Tít sẽ mang thư tới ngay. Giờ học thêm một bài nhé!',
    emptyCta: 'Học bài ngay',
    friend: '{name} gửi lời mời kết bạn',
    avatar: 'Lời nhắc về ảnh đại diện',
    name: 'Lời nhắc về tên hiển thị',
    feedback: 'Góp ý của bạn đã được trả lời',
    unread: 'Chưa đọc',
  },
  {
    title: 'Notifications',
    unreadCount: 'unread',
    allCaughtUp: 'All caught up!',
    offlineBadge: 'Offline',
    markAll: 'Mark all read',
    groupNew: 'New',
    groupSeen: 'Seen',
    filterLabel: 'Filter notifications by type',
    filterAll: 'All',
    filterFriend: 'Friends',
    filterProfile: 'Profile',
    filterFeedback: 'Feedback',
    filterAnnouncement: 'News',
    tagFriend: 'Friend',
    tagProfile: 'Profile',
    tagFeedback: 'Feedback',
    tagAnnouncement: 'News',
    actionFriend: 'View request',
    actionAvatar: 'Change photo',
    actionName: 'Change name',
    actionFeedback: 'View reply',
    actionAnnouncement: 'Open now',
    loading: 'Loading notifications…',
    offline: 'Connect to the internet to see notifications.',
    offlineHint: 'Once you are back online, Cu Tit will deliver your latest mail.',
    retry: 'Try again',
    failed: 'Could not load notifications.',
    failedHint: 'Please try again in a moment.',
    empty: 'You have no notifications yet.',
    emptyHint: 'Cu Tit will bring mail as soon as there is news. Ready for a quick lesson?',
    emptyCta: 'Start learning',
    friend: '{name} sent you a friend request',
    avatar: 'Reminder about your profile picture',
    name: 'Reminder about your display name',
    feedback: 'Your feedback has a reply',
    unread: 'Unread',
  },
);

const FILTER_LABEL_KEY = {
  all: 'filterAll',
  friend: 'filterFriend',
  profile: 'filterProfile',
  feedback: 'filterFeedback',
  announcement: 'filterAnnouncement',
} as const;

const TAG_KEY = {
  friend: 'tagFriend',
  profile: 'tagProfile',
  feedback: 'tagFeedback',
  announcement: 'tagAnnouncement',
} as const;

const ACTION_KEY = {
  friend: 'actionFriend',
  avatar: 'actionAvatar',
  name: 'actionName',
  feedback: 'actionFeedback',
  announcement: 'actionAnnouncement',
} as const;

const KIND_COLORS: Record<InboxItem['kind'], { bg: string; line: string; ink: string }> = {
  friend: { bg: '#e3eff5', line: '#9dc5dc', ink: '#1d5a7a' },
  avatar: { bg: '#fbede6', line: '#eab4a0', ink: '#8f331f' },
  name: { bg: '#fbede6', line: '#eab4a0', ink: '#8f331f' },
  feedback: { bg: '#ede7f7', line: '#c4b0e0', ink: '#55327d' },
  announcement: { bg: '#fdf1cf', line: '#e5c166', ink: '#6b4208' },
};

function categoryOf(item: InboxItem): Exclude<FilterKey, 'all'> {
  return item.kind === 'avatar' || item.kind === 'name' ? 'profile' : item.kind;
}

function formatDate(iso: string, lang: 'vi' | 'en'): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  try {
    return new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en-US', {
      day: '2-digit',
      month: '2-digit',
    }).format(ts);
  } catch {
    const d = new Date(ts);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return lang === 'vi' ? `${dd}/${mm}` : `${mm}/${dd}`;
  }
}

function KindIcon({ kind, color, size }: { kind: InboxItem['kind']; color: string; size: number }) {
  if (kind === 'friend') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Circle cx={9} cy={8.5} r={3.2} />
        <Path d="M3.5 19c.6-3.3 2.7-5 5.5-5s4.9 1.7 5.5 5" />
        <Path d="M18 8v6m-3-3h6" />
      </Svg>
    );
  }
  if (kind === 'avatar') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M4 8.5h3l1.5-2h7L17 8.5h3a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5Z" />
        <Circle cx={12} cy={13.5} r={3.2} />
      </Svg>
    );
  }
  if (kind === 'name') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M4 20h4.5L19 9.5a2 2 0 0 0-2.8-2.8L5.7 17.2 4 20Z" />
        <Path d="M13.5 9.5 16.5 12.5" />
      </Svg>
    );
  }
  if (kind === 'feedback') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8A2.5 2.5 0 0 1 17.5 17H10l-4.5 3.5V17h0A2.5 2.5 0 0 1 4 14.5v-8Z" />
        <Path d="m8.5 10.5 2.4 2.3 4.6-4.6" />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 13v-2a1 1 0 0 1 1-1h3l8-4v12l-8-4H5a1 1 0 0 1-1-1Z" />
      <Path d="M8 14.5 9.5 19" />
      <Path d="M19 9.5a3.5 3.5 0 0 1 0 5" />
    </Svg>
  );
}

export function NotificationsScreen({ open }: SubRouteProps) {
  const t = notificationsMessages.useT();
  const lang = useUiLanguage();
  const { width } = useWindowDimensions();
  const narrow = Math.min(width, 720) - 26 <= 380;
  const titleSize = Math.min(38, Math.max(26, width * 0.065));
  const letterWidth = narrow ? 34 : Math.min(52, Math.max(38, width * 0.11));
  const [reloadTick, setReloadTick] = useState(0);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [heroSize, setHeroSize] = useState({ width: 0, height: 0 });
  const { userId, items, status } = useInbox(reloadTick > 0 ? String(reloadTick) : undefined);

  const totalUnread = items.filter(item => item.unread).length;
  const markableUnread = items.filter(item => item.unread && item.kind !== 'feedback').length;

  const countsByCategory = items.reduce<Partial<Record<Exclude<FilterKey, 'all'>, number>>>((acc, item) => {
    const cat = categoryOf(item);
    acc[cat] = (acc[cat] ?? 0) + 1;
    return acc;
  }, {});
  const presentCategories = FILTER_ORDER.filter(cat => (countsByCategory[cat] ?? 0) > 0);
  const activeFilter: FilterKey = filter === 'all' || (countsByCategory[filter] ?? 0) > 0 ? filter : 'all';

  const visibleItems = activeFilter === 'all' ? items : items.filter(item => categoryOf(item) === activeFilter);
  const newItems = visibleItems.filter(item => item.unread);
  const seenItems = visibleItems.filter(item => !item.unread);

  const renderCard = (item: InboxItem) => {
    const cat = categoryOf(item);
    const colors = KIND_COLORS[item.kind];
    const [title, body] =
      item.kind === 'announcement'
        ? item[lang]
        : [
            item.kind === 'friend' ? t('friend', { name: item.name }) : t(item.kind),
            item.kind === 'feedback' ? item.body : '',
          ];
    const dateText = formatDate(item.at, lang);

    return (
      <Pressable
        key={item.id}
        testID={`notif-card-${item.kind}`}
        accessibilityRole="link"
        onPress={() => {
          markInboxItemRead(userId, item);
          open(item.to);
        }}
        style={({ pressed }) => [
          styles.card,
          narrow && styles.cardNarrow,
          item.unread && styles.cardUnread,
          pressed && styles.cardPressed,
        ]}
      >
        <View
          style={[
            styles.iconBox,
            narrow && styles.iconBoxNarrow,
            { backgroundColor: colors.bg, borderColor: colors.line },
            !item.unread && styles.iconBoxSeen,
          ]}
        >
          <KindIcon kind={item.kind} color={colors.ink} size={narrow ? 21 : 24} />
          {item.unread ? <View style={styles.iconDot} accessible={false} /> : null}
        </View>
        <View style={styles.cardBody}>
          <View style={styles.metaRow}>
            <View style={[styles.tag, { backgroundColor: colors.bg }]}>
              <Text style={[styles.tagText, { color: colors.ink }]}>{t(TAG_KEY[cat])}</Text>
            </View>
            {item.unread ? (
              <View style={styles.unreadTag}>
                <Text style={styles.unreadTagText}>{t('unread')}</Text>
              </View>
            ) : null}
            {dateText ? (
              <Text style={[styles.timeText, narrow && styles.timeTextNarrow]}>{dateText}</Text>
            ) : null}
          </View>
          <Text style={styles.cardTitle}>{title}</Text>
          {body ? <Text style={styles.cardDesc}>{body}</Text> : null}
          <View style={styles.actionRow}>
            <View style={[styles.actionPill, item.unread ? styles.actionPillUnread : styles.actionPillSeen]}>
              <Text
                style={[
                  styles.actionPillText,
                  item.unread ? styles.actionPillTextUnread : styles.actionPillTextSeen,
                ]}
              >
                {t(ACTION_KEY[item.kind])}
              </Text>
              <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={item.unread ? '#194735' : theme.colors.inkMuted} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M5 12h14m-6-6 6 6-6 6" />
              </Svg>
            </View>
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <ScrollView
      testID="notifications-scroll"
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View
        style={[styles.hero, narrow ? styles.heroNarrow : {
          paddingHorizontal: Math.min(24, Math.max(14, width * 0.032)),
          paddingVertical: Math.min(22, Math.max(14, width * 0.03)),
        }]}
        onLayout={e => {
          const { width: w, height: h } = e.nativeEvent.layout;
          setHeroSize(prev => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
        }}
      >
        {heroSize.width > 0 && heroSize.height > 0 ? (
          <Svg style={StyleSheet.absoluteFill} width={heroSize.width} height={heroSize.height} pointerEvents="none">
            <Defs>
              <LinearGradient id="notifHeroGrad" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor="#245e49" />
                <Stop offset="0.58" stopColor="#1d4d3b" />
                <Stop offset="1" stopColor="#2f745a" />
              </LinearGradient>
            </Defs>
            <Rect width={heroSize.width} height={heroSize.height} fill="url(#notifHeroGrad)" />
            <Circle cx={heroSize.width - 50} cy={heroSize.height - 38} r={86} fill="#fffdf4" opacity={0.1} />
            <Circle cx={28} cy={28} r={56} fill="#ffdf96" opacity={0.12} />
          </Svg>
        ) : null}

        <View style={styles.heroMain}>
          <Text accessibilityRole="header" style={[styles.title, { fontSize: titleSize, lineHeight: titleSize * 1.05 }]}>
            {t('title')}
          </Text>
          <View style={styles.statRow}>
            {status === 'offline' ? (
              <View style={[styles.statPill, styles.statCalm]}>
                <Text style={styles.statCalmText}>{t('offlineBadge')}</Text>
              </View>
            ) : totalUnread > 0 ? (
              <View style={styles.statPill}>
                <View style={styles.statDot} accessible={false} />
                <Text style={styles.statNum}>{totalUnread > 99 ? '99+' : totalUnread}</Text>
                <Text style={styles.statText}>{t('unreadCount')}</Text>
              </View>
            ) : status === 'ready' && items.length > 0 ? (
              <View style={[styles.statPill, styles.statCalm]}>
                <Text style={styles.statCalmText}>{t('allCaughtUp')}</Text>
              </View>
            ) : null}

            {status === 'ready' && markableUnread > 0 ? (
              <Pressable
                testID="notif-mark-all"
                accessibilityRole="button"
                onPress={() => markAllInboxItemsRead(userId, items)}
                style={({ pressed }) => [styles.markAllBtn, pressed && styles.markAllPressed]}
              >
                <Text style={styles.markAllText}>{t('markAll')}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={[styles.heroArt, narrow ? styles.heroArtNarrow : {
          width: Math.min(114, width * 0.24), height: Math.min(114, width * 0.25),
        }]} pointerEvents="none">
          <View style={styles.heroRing} />
          <Image source={cutitWave} style={styles.heroMascot} resizeMode="contain" accessible={false} />
          <View style={[styles.heroLetter, narrow && styles.heroLetterNarrow]}>
            <MoreIcon id="letter-note-prop" width={letterWidth} height={letterWidth * 0.82} />
          </View>
        </View>
      </View>

      {status === 'loading' ? (
        <View accessibilityLabel={t('loading')} style={styles.list}>
          <View style={styles.skel} />
          <View style={styles.skel} />
          <View style={styles.skel} />
        </View>
      ) : status === 'offline' || status === 'error' ? (
        <View style={styles.stateBox}>
          <Image source={cutitThink} style={styles.stateImg} resizeMode="contain" accessible={false} />
          <Text accessibilityLiveRegion="polite" style={styles.stateTitle}>
            {t(status === 'error' ? 'failed' : 'offline')}
          </Text>
          <Text style={styles.stateCopy}>{t(status === 'error' ? 'failedHint' : 'offlineHint')}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setReloadTick(n => n + 1)}
            style={({ pressed }) => [styles.stateCta, pressed && styles.stateCtaPressed]}
          >
            <Text style={styles.stateCtaText}>{t('retry')}</Text>
          </Pressable>
        </View>
      ) : items.length === 0 ? (
        <View testID="notif-empty" style={styles.stateBox}>
          <Image source={cutitHappy} style={styles.stateImg} resizeMode="contain" accessible={false} />
          <Text accessibilityLiveRegion="polite" style={styles.stateTitle}>{t('empty')}</Text>
          <Text style={styles.stateCopy}>{t('emptyHint')}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => open('/')}
            style={({ pressed }) => [styles.stateCta, pressed && styles.stateCtaPressed]}
          >
            <Text style={styles.stateCtaText}>{t('emptyCta')}</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {presentCategories.length >= 2 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              accessibilityLabel={t('filterLabel')}
              contentContainerStyle={styles.filters}
              style={styles.filtersWrap}
            >
              {(['all', ...presentCategories] as const).map(cat => {
                const active = activeFilter === cat;
                const count = cat === 'all' ? items.length : (countsByCategory[cat] ?? 0);
                return (
                  <Pressable
                    key={cat}
                    testID={`notif-filter-${cat}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setFilter(cat)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {t(FILTER_LABEL_KEY[cat])}
                    </Text>
                    <View style={[styles.chipCount, active && styles.chipCountActive]}>
                      <Text style={[styles.chipCountText, active && styles.chipCountTextActive]}>
                        {count}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          {newItems.length > 0 ? (
            <View style={styles.group}>
              <View style={styles.groupHead}>
                <Text style={styles.groupTitle}>{t('groupNew')}</Text>
                <View style={[styles.groupBadge, styles.groupBadgeNew]}>
                  <Text style={styles.groupBadgeNewText}>{newItems.length}</Text>
                </View>
              </View>
              <View style={styles.list}>{newItems.map(renderCard)}</View>
            </View>
          ) : null}

          {seenItems.length > 0 ? (
            <View style={styles.group}>
              <View style={styles.groupHead}>
                <Text style={styles.groupTitle}>{t('groupSeen')}</Text>
                <View style={styles.groupBadge}>
                  <Text style={styles.groupBadgeText}>{seenItems.length}</Text>
                </View>
              </View>
              <View style={styles.list}>{seenItems.map(renderCard)}</View>
            </View>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.canvas },
  content: { paddingHorizontal: 13, paddingTop: 14, paddingBottom: 24 },
  hero: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1d4e3b',
    borderBottomWidth: 4,
    borderBottomColor: '#16432f',
    backgroundColor: '#245e49',
    overflow: 'hidden',
  },
  heroNarrow: { gap: 8, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 14 },
  heroMain: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 8 },
  title: {
    fontFamily: theme.fonts.display,
    letterSpacing: -0.52,
    color: '#fffdf4',
    includeFontPadding: false,
  },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 5,
    paddingLeft: 10,
    paddingRight: 12,
    borderRadius: 999,
    backgroundColor: '#ffdf96',
    boxShadow: '0 2px 0 rgba(22,67,47,0.35)',
  },
  statDot: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: '#b83a28' },
  statNum: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
    color: '#16432f',
    includeFontPadding: false,
  },
  statText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 16,
    color: '#29372f',
    includeFontPadding: false,
  },
  statCalm: {
    backgroundColor: 'rgba(22,67,47,0.45)',
    borderWidth: 1,
    borderColor: 'rgba(255,253,244,0.38)',
    boxShadow: 'none',
  },
  statCalmText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 16,
    color: '#fffdf4',
    includeFontPadding: false,
  },
  markAllBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,253,244,0.52)',
    backgroundColor: 'rgba(22,67,47,0.42)',
  },
  markAllPressed: { backgroundColor: 'rgba(22,67,47,0.62)' },
  markAllText: {
    fontFamily: theme.fonts.display,
    fontSize: 13,
    lineHeight: 16,
    color: '#fffdf4',
    includeFontPadding: false,
  },
  heroArt: { alignItems: 'center', justifyContent: 'flex-end', flexShrink: 0 },
  heroArtNarrow: { width: 76, height: 80 },
  heroRing: {
    position: 'absolute',
    top: 6,
    right: 4,
    bottom: 4,
    left: 6,
    borderRadius: 48,
    backgroundColor: 'rgba(255,253,244,0.18)',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,223,150,0.65)',
  },
  heroMascot: { width: '100%', height: '100%' },
  heroLetter: { position: 'absolute', left: -4, bottom: 6, transform: [{ rotate: '-10deg' }] },
  heroLetterNarrow: { left: -2, bottom: 2 },
  filtersWrap: { marginBottom: 14 },
  filters: { gap: 8, paddingTop: 2, paddingBottom: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  chipActive: { backgroundColor: theme.colors.accentText, borderColor: theme.colors.accentText },
  chipText: {
    fontFamily: theme.fonts.display,
    fontSize: 13,
    lineHeight: 16,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  chipTextActive: { color: '#fffdf4' },
  chipCount: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(41,55,47,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipCountActive: { backgroundColor: 'rgba(255,253,244,0.24)' },
  chipCountText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  chipCountTextActive: { color: '#fffdf4' },
  group: { marginBottom: 18 },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10, paddingHorizontal: 2 },
  groupTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  groupBadge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: 999,
    backgroundColor: theme.colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupBadgeNew: { backgroundColor: '#b83a28' },
  groupBadgeText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  groupBadgeNewText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    color: '#fffdf4',
    includeFontPadding: false,
  },
  list: { gap: 10 },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    boxShadow: `0 2px 0 ${theme.colors.line}`,
  },
  cardNarrow: { gap: 10, padding: 12 },
  cardUnread: {
    backgroundColor: '#f2f8ef',
    borderColor: '#286249',
    borderLeftWidth: 5,
    borderLeftColor: '#b83a28',
    boxShadow: '0 3px 0 rgba(36,94,73,0.24)',
  },
  cardPressed: { transform: [{ translateY: 1 }], boxShadow: `0 1px 0 ${theme.colors.line}` },
  iconBox: {
    position: 'relative',
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  iconBoxNarrow: { width: 40, height: 40, borderRadius: 12 },
  iconBoxSeen: { opacity: 0.85 },
  iconDot: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#b83a28',
    borderWidth: 2,
    borderColor: '#f2f8ef',
  },
  cardBody: { flex: 1, minWidth: 0, gap: 5 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  tagText: { fontFamily: theme.fonts.bodyExtraBold, fontSize: 11, letterSpacing: 0.2 },
  unreadTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: '#b83a28' },
  unreadTagText: { fontFamily: theme.fonts.bodyExtraBold, fontSize: 11, color: '#fffdf4' },
  timeText: { marginLeft: 'auto', fontFamily: theme.fonts.bodyBold, fontSize: 12, color: theme.colors.inkMuted },
  timeTextNarrow: { marginLeft: 0 },
  cardTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 20.5,
    color: theme.colors.ink,
  },
  cardDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 19.5,
    color: theme.colors.inkMuted,
  },
  actionRow: { flexDirection: 'row', alignItems: 'center', marginTop: 3 },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  actionPillUnread: { backgroundColor: '#e1f1e3', borderColor: theme.colors.accentText },
  actionPillSeen: { backgroundColor: 'transparent', borderColor: theme.colors.line },
  actionPillText: { fontFamily: theme.fonts.display, fontSize: 13, lineHeight: 16, includeFontPadding: false },
  actionPillTextUnread: { color: '#194735' },
  actionPillTextSeen: { color: theme.colors.inkMuted },
  stateBox: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 28,
    paddingHorizontal: 18,
    borderRadius: 20,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
    backgroundColor: theme.colors.surface,
  },
  stateImg: { width: 112, height: 112 },
  stateTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 25,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  stateCopy: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 21.7,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    maxWidth: 284,
    includeFontPadding: false,
  },
  stateCta: {
    marginTop: 6,
    minHeight: 46,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stateCtaPressed: { transform: [{ translateY: 2 }], boxShadow: `0 1px 0 ${theme.colors.btnEdge}` },
  stateCtaText: { fontFamily: theme.fonts.display, fontSize: 17, color: theme.colors.accentInk, includeFontPadding: false },
  skel: {
    height: 88,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: '#f3f1ea',
  },
});
