/**
 * Tab Bạn bè — dựng theo web route `/ban-be`
 * (`apps/host-shell/src/screens/ban-be/FriendsRoute.tsx`,
 * `apps/mfe-learner/src/friends/FriendsScreen.tsx`,
 * `packages/ui/src/cu/cu-social.css`) và ảnh mẫu `_ref/web-02-ban-be.png`.
 */
import { useEffect, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { settingsMessages } from '../i18n/messages';
import { tourTarget, useTourScroll } from '../shell/tourTargets';
import { MoreIcon } from '../more/MoreParts';
import { theme } from '../theme';
import { loadFriendActivityFlags, type FriendsApi } from './friendsApi';
import { AddFriendIcon, LetterNoteIcon } from './FriendParts';
import { FriendsPanel } from './FriendsPanel';
import { ChatSetup, FriendDiscovery } from './FriendDiscovery';
import { type FriendActivityFlags } from './featureFlags';
import { useSocialChatAvailable } from './SocialRoutes';
import { useUnreadBadge } from '../push/useUnreadBadge';

export interface FriendsScreenProps {
  api?: FriendsApi;
  messagingEnabled?: boolean;
  flags?: FriendActivityFlags;
  unread?: boolean;
  onOpenProfile?: () => void;
  onOpenFind?: () => void;
  onOpenMessages?: () => void;
  onOpenCompete?: () => void;
  onMessageFriend?: (friendshipId: string) => void;
}

export function FriendsScreen({
  api,
  messagingEnabled,
  flags,
  unread,
  onOpenProfile,
  onOpenFind,
  onOpenMessages,
  onOpenCompete,
  onMessageFriend,
}: FriendsScreenProps) {
  const t = settingsMessages.useT();
  const tourScroll = useTourScroll(['friends-find', 'friends-inbox', 'friends-invite', 'friends-compete']);
  const available = useSocialChatAvailable(messagingEnabled === undefined);
  const canMessage = messagingEnabled ?? available === true;
  const actualUnread = useUnreadBadge('messages', canMessage && unread === undefined);
  const hasUnread = unread ?? actualUnread;
  /**
   * Vừa có bạn mới thì các mục KHÁC tải lại; mục vừa bấm giữ nguyên để hàng "Đã là bạn" còn đứng đó.
   * Mỗi số là số lần các mục khác báo cho mục đó.
   */
  const [revisions, setRevisions] = useState({ requests: 0, suggestions: 0, panel: 0 });
  const changedFrom = (source: keyof typeof revisions) =>
    setRevisions(now => ({
      requests: now.requests + (source === 'requests' ? 0 : 1),
      suggestions: now.suggestions + (source === 'suggestions' ? 0 : 1),
      panel: now.panel + (source === 'panel' ? 0 : 1),
    }));
  /** Chưa có bạn thì việc chính là gửi link mời, nên nút Thêm bạn nhạt đi: mỗi lúc một nút đậm */
  const [friends, setFriends] = useState<number | null>(null);
  const lead = friends !== 0;
  const [gatewayFlags, setGatewayFlags] = useState<FriendActivityFlags>();
  useEffect(() => {
    if (flags || api || !canMessage) {
      setGatewayFlags(undefined);
      return;
    }
    let controller: AbortController | undefined;
    const refresh = () => {
      controller?.abort();
      const operation = new AbortController();
      controller = operation;
      void loadFriendActivityFlags(operation.signal).then(result => {
        if (!operation.signal.aborted) setGatewayFlags(result);
      }).catch(() => {});
    };
    refresh();
    const app = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => {
      controller?.abort();
      app.remove();
    };
  }, [api, canMessage, flags]);

  return (
    <ScrollView
      ref={tourScroll.scrollRef}
      onScroll={tourScroll.onScroll}
      scrollEventThrottle={32}
      testID="friends-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {/* Đầu trang (.app-head) vùng friends */}
      <View style={styles.headShadow}>
        <View style={styles.head}>
          <View style={styles.eyebrowRow}>
            <View style={styles.eyebrowMark} />
            <Text style={styles.eyebrowText}>
              {t('friendsEyebrow').toUpperCase()}
            </Text>
          </View>
          <Text accessibilityRole="header" style={styles.title}>
            {t('friendsScreenTitle')}
          </Text>
        </View>
      </View>

      {/* Thân trang (.panel.cu-social-panel) */}
      <View style={styles.panel}>
        <View style={styles.actions}>
          <Pressable
            ref={tourTarget('friends-find')}
            testID="friends-find-btn"
            accessibilityRole="button"
            accessibilityLabel={t('rowAddFriend')}
            onPress={onOpenFind}
            style={({ pressed }) => [
              lead ? styles.cta : styles.quietBtn,
              styles.action,
              pressed && (lead ? styles.ctaPressed : styles.quietBtnPressed),
            ]}
          >
            <AddFriendIcon color={lead ? theme.colors.accentInk : theme.colors.ink} />
            <Text style={[styles.quietBtnText, lead && styles.ctaText]}>{t('rowAddFriend')}</Text>
          </Pressable>
          {canMessage ? (
            <Pressable
              ref={tourTarget('friends-inbox')}
              testID="friends-messages-btn"
              accessibilityRole="button"
              accessibilityLabel={hasUnread ? `${t('rowMessages')} — ${t('rowMessagesDot')}` : t('rowMessages')}
              onPress={onOpenMessages}
              style={({ pressed }) => [styles.quietBtn, styles.action, pressed && styles.quietBtnPressed]}
            >
              <LetterNoteIcon width={20} height={20} />
              <Text style={styles.quietBtnText}>{t('rowMessages')}</Text>
              {hasUnread ? <View testID="friends-unread-dot" style={styles.unreadDot} accessible={false} /> : null}
            </Pressable>
          ) : null}
          <Pressable
            ref={tourTarget('friends-compete')}
            testID="friends-compete-btn"
            accessibilityRole="button"
            accessibilityLabel={t('rowCompete')}
            onPress={onOpenCompete}
            style={({ pressed }) => [styles.quietBtn, styles.action, pressed && styles.quietBtnPressed]}
          >
            <MoreIcon id="sparkle" size={20} />
            <Text style={styles.quietBtnText}>{t('rowCompete')}</Text>
          </Pressable>
        </View>

        {api ? null : (
          <FriendDiscovery only="requests" revision={revisions.requests} onFriendsChanged={() => changedFrom('requests')} onMessage={canMessage ? onMessageFriend : undefined} />
        )}

        <FriendsPanel
          api={api}
          messagingEnabled={canMessage}
          flags={flags ?? gatewayFlags}
          revision={revisions.panel}
          onFriendAdded={() => changedFrom('panel')}
          onCount={setFriends}
          suggestions={api ? null : (
            <FriendDiscovery only="suggestions" revision={revisions.suggestions} onFriendsChanged={() => changedFrom('suggestions')} />
          )}
          messagingNotice={api ? null : <ChatSetup onOpen={onOpenMessages} />}
          onOpenProfile={onOpenProfile}
          onOpenFind={onOpenFind}
          onMessageFriend={onMessageFriend}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  content: {
    paddingHorizontal: 13,
    paddingTop: 14,
    paddingBottom: 20,
  },
  // Đầu trang (.app-head) — theo số đo web-02-ban-be.png (÷ 2.625)
  headShadow: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 2,
    marginBottom: 14,
  },
  head: {
    backgroundColor: theme.colors.zoneFriends,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    minHeight: 76,
    justifyContent: 'center',
    paddingHorizontal: 9,
    paddingVertical: 8,
    gap: 7,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 5,
    paddingVertical: 3,
    borderRadius: 8,
  },
  eyebrowMark: {
    width: 6,
    height: 6,
    borderRadius: 2,
    backgroundColor: theme.colors.headerInk,
    transform: [{ rotate: '17deg' }],
  },
  eyebrowText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 8.5,
    lineHeight: 11,
    letterSpacing: 0.68,
    color: theme.colors.headerInk,
    includeFontPadding: false,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 27,
    lineHeight: 28.5,
    letterSpacing: -0.57,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  panel: {
    gap: 13,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  action: {
    flexGrow: 1,
    flexBasis: 130,
    flexDirection: 'row',
    gap: 8,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginBottom: 3,
  },
  ctaPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 19.55,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: theme.colors.gold,
  },
  quietBtn: {
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 11,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quietBtnPressed: {
    backgroundColor: theme.colors.surface2,
  },
  quietBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 15.4,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
});
