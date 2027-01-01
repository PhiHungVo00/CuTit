import { useEffect, useRef, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GatewayRequestError } from '@vietlearning/api-client';
import { gatewayConfig } from '@vietlearning/api-client/config';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUiLanguage } from '../i18n';
import { shellFullMessages } from '../i18n/shell';
import { useSyncStatus } from '../sync/syncEngine';
import { theme } from '../theme';
import { onNetworkReconnect, setOnlineStatus, useOnlineStatus } from './networkStatus';
import { readServiceStatus, serviceMessages, serviceNoticeAt, serviceStatusSchema, type ServiceStatus } from './serviceStatus';

function useServiceNotice() {
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const [now, setNow] = useState(Date.now);
  const notice = serviceNoticeAt(status, now);
  const offline = !useOnlineStatus();
  const check = useRef<() => void>(undefined);
  // Đồng bộ vừa báo mất mạng thì hỏi lại Gateway ngay để hiện hoặc gỡ dải ngoại tuyến.
  const syncOffline = useSyncStatus().error === 'offline';

  useEffect(() => {
    const key = `cutit_rn_service_status:${gatewayConfig().baseUrl}`;
    const controller = new AbortController();
    const { signal } = controller;
    let latest = false;
    let pending = false;
    let recheckPending = false;
    let refreshTimer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      setNow(Date.now());
      if (pending) return;
      pending = true;
      recheckPending = false;
      clearTimeout(refreshTimer);
      let delay = 60_000;
      try {
        const next = await readServiceStatus(signal);
        if (signal.aborted) return;
        latest = true;
        recheckPending = false;
        setStatus(next);
        setOnlineStatus(true);
        setNow(Date.now());
        delay = next.checkAfterSec * 1000;
        void AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => undefined);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof GatewayRequestError && error.kind === 'offline') {
          if (!recheckPending) setOnlineStatus(false);
          delay = 15_000;
        }
        // Giữ thông báo gần nhất khi mất mạng. Lịch bảo trì vẫn kết thúc theo giờ đã lưu.
      } finally {
        pending = false;
        if (!signal.aborted) {
          if (recheckPending) void refresh();
          else refreshTimer = setTimeout(refresh, delay);
        }
      }
    };
    void AsyncStorage.getItem(key).then(raw => {
      if (signal.aborted || latest || !raw) return;
      const cached = serviceStatusSchema.safeParse(JSON.parse(raw));
      if (cached.success) setStatus(cached.data);
    }).catch(() => undefined);
    check.current = () => void refresh();
    void refresh();
    const offReconnect = onNetworkReconnect(() => {
      if (pending) {
        recheckPending = true;
        return;
      }
      void refresh();
    });
    const app = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    return () => {
      controller.abort();
      clearTimeout(refreshTimer);
      offReconnect();
      app.remove();
    };
  }, []);

  useEffect(() => {
    if (notice.nextChange === null) return;
    const delay = Math.min(2_147_483_647, Math.max(0, notice.nextChange - Date.now()));
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [notice.nextChange, now]);

  useEffect(() => {
    if (syncOffline) {
      setOnlineStatus(false);
      check.current?.();
    }
  }, [syncOffline]);

  return { ...notice, offline };
}

/** Dải thông báo trong luồng thường, dùng màu và câu chữ của ServiceBanner bên web. */
export function ServiceNotice({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const lang = useUiLanguage();
  const t = serviceMessages.useT();
  const ts = shellFullMessages.useT();
  const { maintenance, aiPaused, offline } = useServiceNotice();
  const service = Boolean(maintenance || aiPaused);
  const visible = offline || service;
  return <>
    {offline && <Text testID="offline-banner" accessibilityLiveRegion="polite" style={[styles.offline, { paddingTop: insets.top + 6 }]}>{ts('offline')}</Text>}
    {service && <View accessibilityLiveRegion="polite" style={[styles.banner, { paddingTop: offline ? 6 : insets.top + 6 }]}>
      {maintenance && <Text style={styles.text}>{maintenance[lang]}</Text>}
      {aiPaused && <Text style={styles.text}>{t('aiPaused')}</Text>}
    </View>}
    <SafeAreaInsetsContext.Provider value={visible ? { ...insets, top: 0 } : insets}>
      {children}
    </SafeAreaInsetsContext.Provider>
  </>;
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: '#fdf1cf',
    borderBottomColor: '#e9b949',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingBottom: 6,
    gap: 2,
  },
  offline: {
    backgroundColor: '#78350f', color: '#fef3c7', fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 21,
    textAlign: 'center', paddingHorizontal: 16, paddingBottom: 6,
  },
  text: { color: '#6b4208', fontFamily: theme.fonts.body, fontSize: 13 },
});
