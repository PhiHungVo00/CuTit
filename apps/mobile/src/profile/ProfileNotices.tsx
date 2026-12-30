import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { request, send } from '@vietlearning/api-client';
import {
  PROFILE_NOTICES_PATH,
  ProfileNoticesResponseSchema,
  type ProfileNotice,
} from '@vietlearning/contracts/api/profileNotice';
import { session, type AuthUser } from '../auth/session';
import { defineMessages } from '../i18n';
import { refreshProfileBadge } from '../push/useUnreadBadge';
import { theme } from '../theme';

// Nguồn: apps/mfe-learner/src/profile/ProfileNotices.tsx
const messages = defineMessages({
  region: 'Lời nhắn về hồ sơ',
  change_avatar: 'Bạn đổi ảnh đại diện khác nhé?',
  change_name: 'Bạn đổi tên hiển thị khác nhé?',
  removed_avatar: 'Ảnh đại diện của bạn đã được gỡ',
  removed_name: 'Tên hiển thị của bạn đã được đặt lại',
  offensive_avatar: 'Ảnh này có thể làm bạn học khác khó chịu.',
  offensive_name: 'Tên này có thể làm bạn học khác khó chịu.',
  impersonation_avatar: 'Ảnh này dễ khiến mọi người nhầm bạn với người khác.',
  impersonation_name: 'Tên này dễ khiến mọi người nhầm bạn với người khác.',
  personal_info_avatar: 'Ảnh này có thể lộ thông tin riêng của bạn.',
  personal_info_name: 'Tên này có thể lộ thông tin riêng của bạn.',
  advertising_avatar: 'Ảnh này trông giống quảng cáo.',
  advertising_name: 'Tên này trông giống quảng cáo.',
  other_avatar: 'Ảnh này chưa hợp với lớp học chung.',
  other_name: 'Tên này chưa hợp với lớp học chung.',
  later: 'Bạn chọn lại lúc nào tiện cũng được, bài học vẫn như cũ.',
  again: 'Bạn chọn lại bất cứ lúc nào, bài học vẫn như cũ.',
  goAvatar: 'Đổi ảnh',
  goName: 'Đổi tên',
  dismissChange: 'Để sau',
  dismissRemoved: 'Đã hiểu'
}, {
  region: 'Notes about your profile',
  change_avatar: 'Could you pick another picture?',
  change_name: 'Could you pick another display name?',
  removed_avatar: 'Your profile picture was removed',
  removed_name: 'Your display name was reset',
  offensive_avatar: 'This picture may upset other learners.',
  offensive_name: 'This name may upset other learners.',
  impersonation_avatar: 'People may mistake you for someone else with this picture.',
  impersonation_name: 'People may mistake you for someone else with this name.',
  personal_info_avatar: 'This picture may reveal your private details.',
  personal_info_name: 'This name may reveal your private details.',
  advertising_avatar: 'This picture looks like an ad.',
  advertising_name: 'This name looks like an ad.',
  other_avatar: 'This picture doesn’t quite fit a shared class.',
  other_name: 'This name doesn’t quite fit a shared class.',
  later: 'Change it whenever suits you. Your lessons stay the same.',
  again: 'Pick a new one any time. Your lessons stay the same.',
  goAvatar: 'Change picture',
  goName: 'Change name',
  dismissChange: 'Later',
  dismissRemoved: 'Got it'
});
interface ProfileNoticesProps {
  user: AuthUser;
  onOpenRoute: (route: string) => void;
}

/** Lời nhắc nhẹ về ảnh, tên. Không chặn gì: người học đổi, để sau hoặc bỏ qua đều được. Lỗi mạng thì không hiện. */
export function ProfileNotices({ user, onOpenRoute }: ProfileNoticesProps) {
  const t = messages.useT();
  const [items, setItems] = useState<ProfileNotice[]>([]);
  const getToken = useCallback((rejected?: string) => session.getUserToken(user, rejected), [user]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    request(PROFILE_NOTICES_PATH, { schema: ProfileNoticesResponseSchema, signal, getToken }).then(
      ({ items: next }) => {
        if (signal.aborted) return;
        setItems(next);
        // Vừa đổi ảnh, tên xong rồi quay lại: lời nhắc đã hết thì tắt luôn chấm.
        if (!next.length) refreshProfileBadge();
      },
      () => undefined,
    );
    return () => controller.abort();
  }, [getToken]);
  const dismiss = (id: string) => {
    setItems(prev => prev.filter(item => item.id !== id));
    send(`${PROFILE_NOTICES_PATH}/${id}/dismiss`, 'POST', undefined, undefined, undefined, false, { getToken })
      .then(refreshProfileBadge, () => undefined);
  };
  if (!items.length) return null;
  return (
    <View testID="profile-notices" accessibilityLabel={t('region')}>
      {items.map(({ id, target, kind, reason }) => {
        const go = t(target === 'avatar' ? 'goAvatar' : 'goName');
        const close = t(kind === 'change' ? 'dismissChange' : 'dismissRemoved');
        return (
          <View key={id} style={styles.card}>
            <Text accessibilityRole="header" style={styles.title}>{t(`${kind}_${target}`)}</Text>
            <Text style={styles.body}>{t(`${reason}_${target}`)} {t(kind === 'change' ? 'later' : 'again')}</Text>
            <View style={styles.actions}>
              <Pressable
                testID={`profile-notice-go-${target}`}
                accessibilityRole="button"
                accessibilityLabel={go}
                onPress={() => onOpenRoute(target === 'avatar' ? '/ho-so/nhan-vat' : '/ho-so/ten-hien-thi')}
                style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed]}
              >
                <Text style={styles.primaryText}>{go}</Text>
              </Pressable>
              <Pressable
                testID={`profile-notice-close-${target}`}
                accessibilityRole="button"
                accessibilityLabel={close}
                onPress={() => dismiss(id)}
                style={({ pressed }) => [styles.quiet, pressed && styles.quietPressed]}
              >
                <Text style={styles.quietText}>{close}</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
    gap: 8,
    marginBottom: 12,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 23,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  body: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 23,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  primary: {
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginBottom: 3,
  },
  primaryPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  primaryText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 20,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  quiet: {
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: theme.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  quietPressed: { backgroundColor: theme.colors.surface2 },
  quietText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 17,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
});
