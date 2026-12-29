import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { conversationMessages } from '../i18n/tools';
import { ChatIcon } from '../chat/ChatIcon';
import { theme } from '../theme';

/** Khung của màn trước và sau cuộc gọi. */
export function CallPage({ onBack, children }: { onBack(): void; children: ReactNode }) {
  const t = conversationMessages.useT();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.page}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>{t('callTitle')}</Text>
        <Pressable testID="call-chat-link" accessibilityRole="button" onPress={onBack} style={styles.chatLink}>
          <ChatIcon name="chat" size={18} />
          <Text style={styles.chatLinkText}>{t('chatLink')}</Text>
        </Pressable>
      </View>
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.canvas },
  page: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32, gap: 16 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingBottom: 16,
    borderBottomWidth: 2, borderBottomColor: theme.colors.line,
  },
  title: { flexShrink: 1, fontFamily: theme.fonts.display, fontSize: 26, lineHeight: 34, color: theme.colors.heading },
  chatLink: {
    minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.lineStrong,
    paddingHorizontal: 12, backgroundColor: theme.colors.surface,
  },
  chatLinkText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: theme.colors.ink },
});
