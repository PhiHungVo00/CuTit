import { useEffect, useState, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useUiLanguage } from '../i18n';
import { PrimaryButton, QuietButton, SettingPaper } from '../more/WebControls';
import { theme } from '../theme';
import { nativePush } from './nativePush';
import type { PushConsentController } from './pushLogic';
import {
  announcementPushController,
  dismissPushBanner,
  getActivePushBanner,
  socialPushController,
  subscribePushBanner,
} from './pushWiring';

const LATER_KEY = 'becutit.pushPrompt.later';

function PushConsentCard({
  control,
  kind,
  revokeOnly = false,
}: {
  control: PushConsentController;
  kind: 'social' | 'announcement';
  revokeOnly?: boolean;
}) {
  const lang = useUiLanguage();
  const state = useSyncExternalStore(control.subscribe, control.state);
  const configured = useSyncExternalStore(control.subscribe, control.configured);
  const on = control.active();
  const [expanded, setExpanded] = useState(true);

  const isSocial = kind === 'social';
  useEffect(() => {
    if (!isSocial || revokeOnly) return;
    let active = true;
    void AsyncStorage.getItem(LATER_KEY)
      .then(raw => {
        if (active && raw === '1') setExpanded(false);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isSocial, revokeOnly]);

  // Tự ẩn hoàn toàn khi bản build không có google-services.json (không làm phiền, không sập).
  if (!configured && !on && state !== 'pending') return null;
  if (revokeOnly && !on && state !== 'pending') return null;

  const compact = isSocial && !expanded && !on && state !== 'connecting' && state !== 'pending';
  const collapse = () => {
    setExpanded(false);
    void AsyncStorage.setItem(LATER_KEY, '1').catch(() => undefined);
  };
  const title = isSocial
    ? lang === 'en' ? 'Messages and calls' : 'Tin nhắn và cuộc gọi'
    : lang === 'en' ? 'Updates from Bé Cu Tít' : 'Tin tức từ Bé Cu Tít';

  const statusText: Record<typeof state, string> = isSocial
    ? {
        off: lang === 'en'
          ? 'Get alerts while the app is closed? Your device will share a notification token with Bé Cu Tít and use Firebase for delivery. Study reminders are separate.'
          : 'Nhận thông báo khi đóng app? Máy sẽ gửi mã nhận thông báo cho Bé Cu Tít và dùng Firebase để chuyển tin. Không ảnh hưởng nhắc học.',
        on: lang === 'en' ? 'On for this device.' : 'Đang bật trên máy này.',
        connecting: lang === 'en' ? 'Connecting to notifications…' : 'Đang kết nối dịch vụ thông báo…',
        denied: lang === 'en'
          ? 'Device notifications are blocked. Allow notifications in Settings, then come back and tap Turn on.'
          : 'Máy đang chặn thông báo. Mở Cài đặt, cho phép rồi quay lại đây và chọn Bật.',
        unavailable: lang === 'en'
          ? 'Notifications are unavailable. Messages and calls still work while the app is open.'
          : 'Chưa kết nối được thông báo. Bạn vẫn nhắn tin và gọi khi mở app.',
        pending: lang === 'en'
          ? 'Off on this device. We’ll remove the registration when online.'
          : 'Đã tắt trên máy. Sẽ xóa đăng ký khi có mạng.',
      }
    : {
        off: lang === 'en'
          ? 'Get occasional updates about new features and learning events? Off by default, separate from study reminders and friend messages. Turn off anytime.'
          : 'Nhận thông báo chung về cập nhật và sự kiện học? Mặc định tắt, tách riêng khỏi nhắc học và tin nhắn bạn bè. Có thể tắt bất kỳ lúc nào.',
        on: lang === 'en'
          ? 'On for this device. Turns off automatically on sign-out.'
          : 'Đang bật trên thiết bị này. Đăng xuất sẽ tự tắt.',
        connecting: lang === 'en' ? 'Connecting to notifications…' : 'Đang kết nối dịch vụ thông báo…',
        denied: lang === 'en'
          ? 'Device notifications are blocked. Allow notifications in Settings, then come back and tap Turn on.'
          : 'Máy đang chặn thông báo. Mở Cài đặt để cho phép rồi quay lại chọn Bật.',
        unavailable: lang === 'en'
          ? 'Notifications are currently unavailable (requires a signed-in account and a supported device).'
          : 'Chưa thể bật thông báo lúc này (cần tài khoản đã đăng nhập và thiết bị hỗ trợ).',
        pending: lang === 'en'
          ? 'Off on this device. We’ll remove the registration when online.'
          : 'Đã tắt trên máy. Sẽ xóa đăng ký khi có mạng.',
      };

  const enableLabel = lang === 'en' ? 'Turn on' : 'Bật thông báo';
  const disableLabel = lang === 'en' ? 'Turn off' : 'Tắt thông báo';
  const cancelLabel = lang === 'en' ? 'Cancel' : 'Hủy';
  const retryLabel = lang === 'en' ? 'Try again' : 'Thử lại';
  const laterLabel = lang === 'en' ? 'Not now' : 'Để sau';
  const optionsLabel = lang === 'en' ? 'Options' : 'Tùy chọn';
  const settingsLabel = lang === 'en' ? 'Open Settings' : 'Mở Cài đặt';

  return (
    <SettingPaper>
      <View style={styles.headerRow}>
        <Text style={styles.title}>{title}</Text>
        {compact ? (
          <QuietButton
            testID={`push-${kind}-options`}
            label={optionsLabel}
            onPress={() => setExpanded(true)}
          />
        ) : null}
      </View>
      {!compact ? (
        <>
          <Text accessibilityLiveRegion="polite" style={styles.body}>
            {statusText[state]}
          </Text>
          <View style={styles.actions}>
            {on || state === 'connecting' ? (
              <QuietButton
                testID={`push-${kind}-disable`}
                label={state === 'connecting' ? cancelLabel : disableLabel}
                onPress={() => {
                  if (isSocial) collapse();
                  void control.disable();
                }}
              />
            ) : state === 'pending' ? (
              <QuietButton
                testID={`push-${kind}-retry`}
                label={retryLabel}
                onPress={() => void control.refresh()}
              />
            ) : (
              <>
                {state === 'denied' ? (
                  <PrimaryButton
                    testID={`push-${kind}-settings`}
                    label={settingsLabel}
                    onPress={() => void nativePush.openAppSettings()}
                  />
                ) : null}
                {state === 'off' ? (
                  <PrimaryButton
                    testID={`push-${kind}-enable`}
                    label={enableLabel}
                    onPress={() => {
                      setExpanded(true);
                      void control.enable();
                    }}
                  />
                ) : (
                  <QuietButton
                    testID={`push-${kind}-enable`}
                    label={state === 'unavailable' ? retryLabel : enableLabel}
                    onPress={() => {
                      setExpanded(true);
                      void control.enable();
                    }}
                  />
                )}
                {isSocial ? (
                  <QuietButton
                    testID="push-social-later"
                    label={laterLabel}
                    onPress={collapse}
                  />
                ) : null}
              </>
            )}
          </View>
        </>
      ) : null}
    </SettingPaper>
  );
}

export function SocialPushCard({ revokeOnly = false }: { revokeOnly?: boolean }) {
  return <PushConsentCard control={socialPushController} kind="social" revokeOnly={revokeOnly} />;
}

export function AnnouncementPushCard() {
  return <PushConsentCard control={announcementPushController} kind="announcement" />;
}

export function PushBanner({
  topInset,
  onOpen,
}: {
  topInset: number;
  onOpen(route: string): void;
}) {
  const banner = useSyncExternalStore(subscribePushBanner, getActivePushBanner);
  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(dismissPushBanner, 6000);
    return () => clearTimeout(timer);
  }, [banner]);

  if (!banner) return null;
  return (
    <View style={[styles.bannerWrap, { top: topInset + 8 }]} pointerEvents="box-none">
      <Pressable
        testID="push-banner"
        accessibilityRole="button"
        onPress={() => {
          const target = banner.route;
          dismissPushBanner();
          onOpen(target);
        }}
        style={styles.banner}
      >
        {banner.title ? <Text style={styles.bannerTitle}>{banner.title}</Text> : null}
        {banner.body ? <Text style={styles.bannerBody} numberOfLines={2}>{banner.body}</Text> : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 22,
    color: theme.colors.ink,
  },
  body: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkSoft,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  bannerWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 60,
  },
  banner: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 2,
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.16)',
  },
  bannerTitle: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 14,
    color: theme.colors.heading,
  },
  bannerBody: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    color: theme.colors.inkSoft,
  },
});
