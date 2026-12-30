/**
 * Màn "Người đã chặn" (#608), bản React Native của `apps/mfe-learner/src/blocks/BlockedList.tsx`.
 */
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { request } from '@vietlearning/api-client';
import {
  BLOCKED_LIST_MAX,
  BlockedUserListSchema,
  UnblockResponseSchema,
  type BlockedUser,
} from '@vietlearning/contracts/api/blocks';
import { session, type AuthUser } from '../auth/session';
import { defineMessages } from '../i18n';
import { settingsFullMessages } from '../i18n/learner';
import { theme } from '../theme';
import { DetailPage } from './DetailParts';
import { QuietButton, SettingPaper } from './WebControls';
import type { SubRouteProps } from './index';

const messages = defineMessages(
  {
    heading: 'Người đã chặn',
    intro: 'Người bị chặn không nhắn, gọi hay gửi lời mời cho bạn được. Bỏ chặn không tự kết bạn lại.',
    unblock: 'Bỏ chặn',
    nameless: 'Người dùng',
    done: 'Đã bỏ chặn {name}.',
    empty: 'Bạn chưa chặn ai.',
    loading: 'Đang tải…',
    reload: 'Tải lại',
    loadError: 'Chưa tải được danh sách.',
    unblockError: 'Chưa bỏ chặn được. Thử lại nhé.',
    account: 'Cần tài khoản đang kết nối để xem danh sách này.',
  },
  {
    heading: 'Blocked people',
    intro: 'Blocked people cannot message you, call you or send you requests. Unblocking does not make you friends again.',
    unblock: 'Unblock',
    nameless: 'User',
    done: 'Unblocked {name}.',
    empty: 'You have not blocked anyone.',
    loading: 'Loading…',
    reload: 'Reload',
    loadError: 'Could not load the list.',
    unblockError: 'Could not unblock. Please try again.',
    account: 'Connect with your account to see this list.',
  },
);

export function BlockedUsersPage({ onBack }: SubRouteProps) {
  const t = messages.useT();
  const ts = settingsFullMessages.useT();
  const [owner, setOwner] = useState<AuthUser | null>();
  const [people, setPeople] = useState<BlockedUser[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState('');
  const [nonce, setNonce] = useState(0);
  const reqRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const req = new AbortController();
    reqRef.current = req;
    // Đổi tài khoản giữa chừng: bỏ dữ liệu của người cũ và đọc lại
    const off = session.onUserChange(() => {
      req.abort();
      setPeople(null);
      setDone('');
      setFailed(false);
      setBusy(null);
      setNonce(n => n + 1);
    });
    setLoadError(false);

    void session
      .info()
      .then(async info => {
        if (req.signal.aborted) return;
        setOwner(info);
        if (info?.kind !== 'account') return;
        const data = await request('/v1/chat/blocks', {
          schema: BlockedUserListSchema,
          signal: req.signal,
          getToken: rejected => session.getUserToken(info, rejected),
        });
        if (!req.signal.aborted) setPeople(data.blocked);
      })
      .catch(() => {
        if (!req.signal.aborted) setLoadError(true);
      });

    return () => {
      off();
      req.abort();
    };
  }, [nonce]);

  const unblock = async (person: BlockedUser, name: string) => {
    const req = reqRef.current;
    if (busy || !req || req.signal.aborted || owner?.kind !== 'account') return;
    setBusy(person.userId);
    setFailed(false);
    setDone('');
    try {
      await request(`/v1/chat/blocks/${encodeURIComponent(person.userId)}`, {
        method: 'DELETE',
        schema: UnblockResponseSchema,
        signal: req.signal,
        getToken: rejected => session.getUserToken(owner, rejected),
      });
      if (req.signal.aborted) return;
      setBusy(null);
      setDone(t('done', { name }));
      setPeople(list => list?.filter(p => p.userId !== person.userId) ?? null);
      // Danh sách đang đầy thì còn người phía sau: đọc lại
      if (people?.length === BLOCKED_LIST_MAX) setNonce(n => n + 1);
    } catch {
      if (req.signal.aborted) return;
      setBusy(null);
      setFailed(true);
    }
  };

  return (
    <DetailPage
      title={t('heading')}
      eyebrow={ts('settingsEyebrow')}
      back={ts('group.quyen-rieng-tu')}
      withArrowIcon
      onBack={onBack}
    >
      <View style={styles.wrap}>
        <Text style={styles.note}>{t('intro')}</Text>
        {owner === undefined && !loadError ? (
          <Text style={styles.note}>{t('loading')}</Text>
        ) : owner !== undefined && owner?.kind !== 'account' ? (
          <Text style={styles.note}>{t('account')}</Text>
        ) : loadError ? (
          <View style={styles.wrap}>
            <Text style={styles.error}>{t('loadError')}</Text>
            <QuietButton fullWidth label={t('reload')} onPress={() => setNonce(n => n + 1)} />
          </View>
        ) : !people ? (
          <Text style={styles.note}>{t('loading')}</Text>
        ) : (
          <>
            {done ? <Text accessibilityLiveRegion="polite" style={styles.note}>{done}</Text> : null}
            {failed ? <Text accessibilityRole="alert" style={styles.error}>{t('unblockError')}</Text> : null}
            {people.length === 0 ? (
              <Text style={styles.note}>{t('empty')}</Text>
            ) : (
              people.map(person => {
                const name = person.displayName || t('nameless');
                return (
                  <SettingPaper key={person.userId} style={styles.row}>
                    <Text style={styles.name}>{name}</Text>
                    <QuietButton
                      testID={`unblock-${person.userId}`}
                      label={t('unblock')}
                      disabled={busy !== null}
                      onPress={() => void unblock(person, name)}
                    />
                  </SettingPaper>
                );
              })
            )}
          </>
        )}
      </View>
    </DetailPage>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: {
    flex: 1,
    minWidth: 0,
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 16,
    color: theme.colors.ink,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  error: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.dangerInk,
  },
});
