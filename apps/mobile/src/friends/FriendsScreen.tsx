/**
 * Tab Bạn bè — dựng theo web route `/ban-be`
 * (`apps/host-shell/src/screens/ban-be/FriendsRoute.tsx`,
 * `apps/mfe-learner/src/friends/FriendsScreen.tsx`,
 * `packages/ui/src/cu/cu-social.css`) và ảnh mẫu `_ref/web-02-ban-be.png`.
 */
import { useEffect, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { settingsMessages } from '../i18n/messages';
import { friendsMessages } from '../i18n/social';
import { tourTarget, useTourScroll } from '../shell/tourTargets';
import { MoreIcon } from '../more/MoreParts';
import { theme } from '../theme';
import { ChatActionIcon } from './ConversationParts';
import { loadFriendActivityFlags, type FriendsApi } from './friendsApi';
import { AddFriendIcon } from './FriendParts';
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
  const tf = friendsMessages.useT();
  const tourScroll = useTourScroll(['friends-find', 'friends-inbox', 'friends-invite', 'friends-compete']);
  const available = useSocialChatAvailable(messagingEnabled === undefined);
  const canMessage = messagingEnabled ?? available === true;
  const actualUnread = useUnreadBadge('messages', canMessage && unread === undefined);
  const hasUnread = unread ?? actualUnread;
  const [filter, setFilter] = useState('');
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
      {/* Tiêu đề gọn kèm nút tin nhắn và thêm bạn (.friend-top) */}
      <View style={styles.topRow}>
        <Text accessibilityRole="header" style={styles.title}>
          {t('friendsScreenTitle')}
        </Text>
        <View style={styles.topActions}>
          {canMessage ? (
            <Pressable
              ref={tourTarget('friends-inbox')}
              testID="friends-messages-btn"
              accessibilityRole="button"
              accessibilityLabel={hasUnread ? `${t('rowMessages')} — ${t('rowMessagesDot')}` : t('rowMessages')}
              onPress={onOpenMessages}
              style={({ pressed }) => [styles.iconBtn, pressed && styles.iconBtnPressed]}
            >
              <ChatActionIcon name="message" color={theme.colors.accent} />
              {hasUnread ? <View testID="friends-unread-dot" style={styles.unreadDot} accessible={false} /> : null}
            </Pressable>
          ) : null}
          <Pressable
            ref={tourTarget('friends-find')}
            testID="friends-find-btn"
            accessibilityRole="button"
            accessibilityLabel={t('rowAddFriend')}
            onPress={onOpenFind}
            style={({ pressed }) => [
              styles.iconBtn,
              lead && styles.iconBtnPrimary,
              pressed && (lead ? styles.iconBtnPrimaryPressed : styles.iconBtnPressed),
            ]}
          >
            <AddFriendIcon color={lead ? theme.colors.accentInk : theme.colors.accent} />
          </Pressable>
        </View>
      </View>

      {/* Ô tìm bạn (.search) */}
      <View style={styles.searchBox}>
        <ChatActionIcon name="search" size={18} color={theme.colors.accent} />
        <TextInput
          testID="friends-filter"
          accessibilityLabel={tf('filter')}
          placeholder={tf('filter')}
          placeholderTextColor={theme.colors.inkMuted}
          value={filter}
          onChangeText={setFilter}
          autoCorrect={false}
          returnKeyType="search"
          style={styles.searchInput}
        />
        {filter ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tf('cancel')}
            onPress={() => setFilter('')}
            style={styles.searchClear}
          >
            <ChatActionIcon name="close" size={16} color={theme.colors.inkMuted} />
          </Pressable>
        ) : null}
      </View>

      {/* Thi đua nhỏ (.quick) */}
      <View style={styles.quickRow}>
        <Pressable
          ref={tourTarget('friends-compete')}
          testID="friends-compete-btn"
          accessibilityRole="button"
          accessibilityLabel={t('rowCompete')}
          onPress={onOpenCompete}
          style={({ pressed }) => [styles.quickChip, pressed && styles.iconBtnPressed]}
        >
          <MoreIcon id="sparkle" size={18} />
          <Text style={styles.quickChipText}>{t('rowCompete')}</Text>
        </Pressable>
      </View>

      {/* Thân trang */}
      <View style={styles.panel}>
        {api ? null : (
          <FriendDiscovery only="requests" revision={revisions.requests} onFriendsChanged={() => changedFrom('requests')} onMessage={canMessage ? onMessageFriend : undefined} />
        )}

        <FriendsPanel
          api={api}
          messagingEnabled={canMessage}
          flags={flags ?? gatewayFlags}
          revision={revisions.panel}
          filter={filter}
          onFilterChange={setFilter}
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
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 20,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.75,
    color: theme.colors.heading,
    includeFontPadding: false,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnPressed: {
    opacity: 0.8,
  },
  iconBtnPrimary: {
    backgroundColor: theme.colors.accent,
  },
  iconBtnPrimaryPressed: {
    opacity: 0.88,
  },
  unreadDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: theme.colors.gold,
    borderWidth: 1.5,
    borderColor: theme.colors.surface2,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 48,
    marginTop: 12,
    paddingHorizontal: 13,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    paddingVertical: 6,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    color: theme.colors.ink,
  },
  searchClear: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 9,
  },
  quickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  quickChipText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12.5,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  panel: {
    marginTop: 14,
    gap: 14,
  },
});
