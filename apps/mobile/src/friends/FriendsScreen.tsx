/**
 * Tab Bạn bè — dựng theo web route `/ban-be`
 * (`apps/host-shell/src/screens/ban-be/FriendsRoute.tsx`,
 * `apps/mfe-learner/src/friends/FriendsScreen.tsx`,
 * `packages/ui/src/cu/cu-social.css`) và ảnh mẫu `_ref/web-02-ban-be.png`.
 */
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';
import { type FriendsApi } from './friendsApi';
import { LetterNoteIcon } from './FriendParts';
import { FriendsPanel } from './FriendsPanel';
import { FRIENDS_TEXT } from './strings';

export interface FriendsScreenProps {
  api?: FriendsApi;
  messagingEnabled?: boolean;
  unread?: boolean;
  onOpenProfile?: () => void;
  onOpenFind?: () => void;
  onOpenMessages?: () => void;
  onMessageFriend?: (friendshipId: string) => void;
}

function notifyNotPorted(title: string) {
  Alert.alert(
    title,
    `Màn “${title}” đang được chuyển sang bản React Native.`,
    [{ text: 'Đóng' }],
  );
}

export function FriendsScreen({
  api,
  messagingEnabled = false,
  unread = false,
  onOpenProfile,
  onOpenFind,
  onOpenMessages,
  onMessageFriend,
}: FriendsScreenProps) {
  const handleOpenFind = () => {
    if (onOpenFind) onOpenFind();
    else notifyNotPorted(FRIENDS_TEXT.rowFindAndRequests);
  };

  const handleOpenMessages = () => {
    if (onOpenMessages) onOpenMessages();
    else notifyNotPorted(FRIENDS_TEXT.rowMessages);
  };

  return (
    <ScrollView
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
              {FRIENDS_TEXT.eyebrow.toUpperCase()}
            </Text>
          </View>
          <Text accessibilityRole="header" style={styles.title}>
            {FRIENDS_TEXT.title}
          </Text>
        </View>
      </View>

      {/* Thân trang (.panel.cu-social-panel) */}
      <View style={styles.panel}>
        <View style={styles.actionsCard}>
          {messagingEnabled ? (
            <Pressable
              testID="friends-messages-btn"
              accessibilityRole="button"
              accessibilityLabel={
                unread
                  ? `${FRIENDS_TEXT.rowMessages} — ${FRIENDS_TEXT.rowMessagesDot}`
                  : FRIENDS_TEXT.rowMessages
              }
              onPress={handleOpenMessages}
              style={({ pressed }) => [
                styles.inboxCta,
                pressed && styles.inboxCtaPressed,
              ]}
            >
              <LetterNoteIcon width={20} height={20} />
              <Text style={styles.inboxCtaText}>
                {FRIENDS_TEXT.rowMessages}
              </Text>
              {unread ? <View style={styles.unreadDot} /> : null}
            </Pressable>
          ) : null}

          <Pressable
            testID="friends-find-btn"
            accessibilityRole="button"
            accessibilityLabel={FRIENDS_TEXT.rowFindAndRequests}
            onPress={handleOpenFind}
            style={({ pressed }) => [
              styles.quietBtn,
              pressed && styles.quietBtnPressed,
            ]}
          >
            <Text style={styles.quietBtnText}>
              {FRIENDS_TEXT.rowFindAndRequests}
            </Text>
          </Pressable>
        </View>

        <FriendsPanel
          api={api}
          messagingEnabled={messagingEnabled}
          onOpenProfile={onOpenProfile}
          onMessageFriend={
            onMessageFriend ??
            (id => {
              void id;
              notifyNotPorted(FRIENDS_TEXT.rowMessages);
            })
          }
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
    marginBottom: 12,
  },
  head: {
    backgroundColor: theme.colors.zoneFriends,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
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
  actionsCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  inboxCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginBottom: 3,
  },
  inboxCtaPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  inboxCtaText: {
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
