/**
 * Màn "Người khác thấy gì" — dựng theo web `apps/mfe-learner/src/events/EventPrivacy.tsx`
 * và `EventChibi.tsx`, dùng lại hợp đồng `EventProfileList` / `EventProfilePreference`.
 */
import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { request } from '@vietlearning/api-client';
import {
  EventProfileList,
  EventProfilePreference,
  type ProfilePreference,
} from '@vietlearning/contracts/api/private-event-sharing';
import { session, type AuthUser } from '../auth/session';
import { defineMessages } from '../i18n';
import { settingsFullMessages } from '../i18n/learner';
import { DetailPage } from './DetailParts';
import { PrimaryButton, QuietButton, SettingPaper } from './WebControls';
import type { SubRouteProps } from './index';
import { decodeChibi, hasNativeChibi, renderChibiPreview } from '../profile/chibiArt';
import { theme } from '../theme';

const cutitWave = require('../assets/cutit/cutit-chao.webp');

const eventPrivacyMessages = defineMessages(
  {
    heading: 'Người khác thấy gì',
    intro:
      'Khi bạn bật chia sẻ, chỉ người đã nộp bài và còn đủ điều kiện mới thấy tên và chibi trong Hồ sơ. Chibi tự cập nhật mỗi lần bạn lưu. Ảnh tải lên không hiện trên bảng điểm.',
    duration: 'Bảng điểm hiện trong 24 giờ sau khi kết thúc. Ẩn tên không làm mất điểm.',
    preview: 'Xem trước',
    hide: 'Ẩn tên và chibi',
    share: 'Chia sẻ tên và chibi',
    fallback: 'Cu Tít mặc định · Bảng điểm không dùng ảnh cũ hay ảnh tải lên.',
    shown: 'Đang chia sẻ',
    hidden: 'Đang dùng bí danh',
    legacy: 'Bản cũ vẫn hiện tên và chibi đã chọn. Bản mới đang dùng bí danh.',
    noName:
      'Dùng bí danh. Hãy chọn tên hiển thị chỉ gồm chữ và khác tên đăng nhập trong Hồ sơ.',
    empty: 'Chưa có bài đã nộp để chọn cách hiển thị.',
    loading: 'Đang tải…',
    error: 'Chưa xác nhận được thay đổi. Hãy tải lại để kiểm tra.',
    reload: 'Tải lại',
    account: 'Cần tài khoản đang kết nối để xem các sự kiện.',
  },
  {
    heading: 'What others see',
    intro:
      'If you share, only eligible participants who submitted in this event see your display name and Profile chibi. The chibi follows future saves. Uploaded photos never appear on the board.',
    duration: 'Standings last 24 hours after the event ends. Hiding your name keeps your score.',
    preview: 'Preview',
    hide: 'Hide name and chibi',
    share: 'Share name and chibi',
    fallback: 'Default Cu Tít · Older pictures and uploads are not used on this board.',
    shown: 'Sharing',
    hidden: 'Using an alias',
    legacy: 'Older apps still show the name and chibi you selected. This version uses an alias.',
    noName:
      'Using an alias. Choose a letters-only display name different from your login in Profile.',
    empty: 'No submitted events to manage yet.',
    loading: 'Loading…',
    error: 'Change not confirmed. Reload to check.',
    reload: 'Reload',
    account: 'Connect with your account to view events.',
  },
);

const BASE = '/v1/private-events/';

function AliasLeaf({ size }: { size: number }) {
  const iconSize = Math.round(size * 0.48);
  return (
    <Svg
      width={iconSize}
      height={iconSize}
      viewBox="0 0 24 24"
      fill="none"
      stroke={theme.colors.ink}
      strokeWidth={1.5}
      strokeLinecap="round"
    >
      <Path d="M5 16C2 5 11 4 20 4c0 9-2 16-12 15M4 20l11-11" />
    </Svg>
  );
}

function EventChibi({ avatar, size = 50 }: { avatar: string | null | undefined; size?: number }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!avatar || !hasNativeChibi) {
      setSrc(undefined);
      return;
    }
    let live = true;
    try {
      const pick = decodeChibi(avatar);
      void renderChibiPreview(pick)
        .then(uri => {
          if (live) setSrc(uri);
        })
        .catch(() => {
          if (live) setSrc(undefined);
        });
    } catch {
      setSrc(undefined);
    }
    return () => {
      live = false;
    };
  }, [avatar]);

  return (
    <View
      accessible={false}
      style={[
        styles.chibiCircle,
        { width: size, height: size, borderRadius: size / 2 },
      ]}
    >
      {avatar === undefined ? (
        <AliasLeaf size={size} />
      ) : avatar === null ? (
        <Image
          source={cutitWave}
          style={{ width: size, height: size }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
      ) : src ? (
        <Image
          source={{ uri: src }}
          style={{ width: size, height: size }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
      ) : (
        <AliasLeaf size={size} />
      )}
    </View>
  );
}

function PreferenceCard({
  value,
  owner,
  signal,
  onFailure,
}: {
  value: ProfilePreference;
  owner: AuthUser;
  signal: AbortSignal;
  onFailure(): void;
}) {
  const t = eventPrivacyMessages.useT();
  const [current, setCurrent] = useState(value);
  const [busy, setBusy] = useState(false);

  const submit = async (showProfile: boolean) => {
    if (busy || signal.aborted) return;
    setBusy(true);
    try {
      const next = await request(`${BASE}${current.id}/sharing-v3`, {
        method: 'POST',
        body: { revision: current.revision, showProfile },
        schema: EventProfilePreference,
        signal,
        getToken: rejected => session.getUserToken(owner, rejected),
      });
      if (signal.aborted) return;
      if (next.id !== current.id || next.mode !== (showProfile ? 'profile' : 'alias')) {
        onFailure();
        return;
      }
      setCurrent(next);
      setBusy(false);
    } catch {
      if (!signal.aborted) onFailure();
    }
  };

  return (
    <SettingPaper style={styles.card}>
      <Text style={styles.cardTitle}>{current.title}</Text>
      {current.name ? (
        <>
          <View style={styles.previewBox}>
            <EventChibi avatar={current.avatar} size={50} />
            <View style={styles.previewMeta}>
              <Text style={styles.eyebrow}>{t('preview')}</Text>
              <Text style={styles.previewName}>{current.name}</Text>
            </View>
          </View>
          {current.avatar === null ? (
            <Text style={styles.note}>{t('fallback')}</Text>
          ) : null}
          <Text style={styles.note}>
            {t(
              current.mode === 'profile'
                ? 'shown'
                : current.mode === 'legacy'
                  ? 'legacy'
                  : 'hidden',
            )}
          </Text>
          {current.mode !== 'profile' ? (
            <PrimaryButton
              fullWidth
              label={t('share')}
              disabled={busy}
              onPress={() => void submit(true)}
            />
          ) : null}
          {current.mode !== 'alias' ? (
            <QuietButton
              fullWidth
              label={t('hide')}
              disabled={busy}
              onPress={() => void submit(false)}
            />
          ) : null}
        </>
      ) : (
        <Text style={styles.note}>{t('noName')}</Text>
      )}
    </SettingPaper>
  );
}

export function EventPrivacyPage({ onBack }: SubRouteProps) {
  const t = eventPrivacyMessages.useT();
  const ts = settingsFullMessages.useT();
  const [owner, setOwner] = useState<AuthUser | null>();
  const [events, setEvents] = useState<ProfilePreference[] | null>(null);
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);
  const reqRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    const off = session.onUserChange(() => {
      if (active) setNonce(n => n + 1);
    });
    const req = new AbortController();
    reqRef.current = req;
    setEvents(null);
    setError(false);

    void session
      .info()
      .then(info => {
        if (!active || req.signal.aborted) return;
        setOwner(info);
        if (info?.kind !== 'account') return;
        return request(`${BASE}sharing-v3`, {
          schema: EventProfileList,
          signal: req.signal,
          getToken: rejected => session.getUserToken(info, rejected),
        }).then(data => {
          if (active && !req.signal.aborted) setEvents(data.events);
        });
      })
      .catch(() => {
        if (active && !req.signal.aborted) setError(true);
      });

    return () => {
      active = false;
      off();
      req.abort();
    };
  }, [nonce]);

  const connectedAccount = owner?.kind === 'account' ? owner : null;

  return (
    <DetailPage
      title={t('heading')}
      eyebrow={ts('settingsEyebrow')}
      back={ts('group.quyen-rieng-tu')}
      withArrowIcon
      onBack={onBack}
    >
      <View style={styles.wrap}>
        <Text style={styles.intro}>{t('intro')}</Text>
        {owner === undefined ? (
          <Text style={styles.note}>{t('loading')}</Text>
        ) : !connectedAccount ? (
          <Text style={styles.note}>{t('account')}</Text>
        ) : error ? (
          <View style={styles.errorBlock}>
            <Text style={styles.errorText}>{t('error')}</Text>
            <QuietButton
              fullWidth
              label={t('reload')}
              onPress={() => setNonce(n => n + 1)}
            />
          </View>
        ) : !events?.length ? (
          <Text style={styles.note}>{t(events ? 'empty' : 'loading')}</Text>
        ) : reqRef.current ? (
          events.map(event => (
            <PreferenceCard
              key={event.id}
              value={event}
              owner={connectedAccount}
              signal={reqRef.current!.signal}
              onFailure={() => setError(true)}
            />
          ))
        ) : null}
        <Text style={styles.note}>{t('duration')}</Text>
      </View>
    </DetailPage>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 12,
  },
  intro: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
  },
  card: {
    gap: 12,
  },
  cardTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  previewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: theme.colors.surface2,
    padding: 14,
    borderRadius: theme.radius.md,
  },
  previewMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  previewName: {
    fontFamily: theme.fonts.display,
    fontSize: 21,
    lineHeight: 25,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  chibiCircle: {
    flexShrink: 0,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surface2,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  errorBlock: {
    gap: 10,
  },
  errorText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.dangerInk,
  },
});
