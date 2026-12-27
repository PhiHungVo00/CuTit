import { useEffect, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { gatewayConfig } from '@vietlearning/api-client/config';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { readServiceStatus, serviceMessages, serviceNoticeAt, serviceStatusSchema, type ServiceStatus } from './serviceStatus';

function useServiceNotice() {
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const [now, setNow] = useState(Date.now);
  const notice = serviceNoticeAt(status, now);

  useEffect(() => {
    const key = `cutit_rn_service_status:${gatewayConfig().baseUrl}`;
    const controller = new AbortController();
    const { signal } = controller;
    let latest = false;
    let pending = false;
    let refreshTimer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      setNow(Date.now());
      if (pending) return;
      pending = true;
      clearTimeout(refreshTimer);
      let delay = 60_000;
      try {
        const next = await readServiceStatus(signal);
        if (signal.aborted) return;
        latest = true;
        setStatus(next);
        setNow(Date.now());
        delay = next.checkAfterSec * 1000;
        void AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => undefined);
      } catch {
        // Giữ thông báo gần nhất khi mất mạng. Lịch bảo trì vẫn kết thúc theo giờ đã lưu.
      } finally {
        pending = false;
        if (!signal.aborted) refreshTimer = setTimeout(refresh, delay);
      }
    };
    void AsyncStorage.getItem(key).then(raw => {
      if (signal.aborted || latest || !raw) return;
      const cached = serviceStatusSchema.safeParse(JSON.parse(raw));
      if (cached.success) setStatus(cached.data);
    }).catch(() => undefined);
    void refresh();
    const app = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    return () => {
      controller.abort();
      clearTimeout(refreshTimer);
      app.remove();
    };
  }, []);

  useEffect(() => {
    if (notice.nextChange === null) return;
    const delay = Math.min(2_147_483_647, Math.max(0, notice.nextChange - Date.now()));
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [notice.nextChange, now]);

  return notice;
}

/** Dải thông báo trong luồng thường, dùng màu và câu chữ của ServiceBanner bên web. */
export function ServiceNotice({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const lang = useUiLanguage();
  const t = serviceMessages.useT();
  const { maintenance, aiPaused } = useServiceNotice();
  const visible = Boolean(maintenance || aiPaused);
  return <>
    {visible && <View accessibilityLiveRegion="polite" style={[styles.banner, { paddingTop: insets.top + 6 }]}>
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
  text: { color: '#6b4208', fontFamily: theme.fonts.body, fontSize: 13 },
});
