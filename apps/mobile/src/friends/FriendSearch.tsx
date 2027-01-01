/**
 * Kết quả tìm bạn và công tắc "Cho người khác tìm mình theo tên".
 * Chuyển từ `apps/mfe-social/src/friends/Search.tsx`.
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GatewayRequestError } from '@vietlearning/api-client';
import { SEARCH_GONE, type FriendSearchResult } from '@vietlearning/contracts/api/friend-search';
import { session } from '../auth/session';
import { friendSearchMessages } from '../i18n/friendSearch';
import { SettingPaper, SettingSwitchRow } from '../more/WebControls';
import { theme } from '../theme';
import { social } from './SocialRoutes';

type T = ReturnType<typeof friendSearchMessages.useT>;
type RowState = {
  relation: FriendSearchResult['relation'] | 'accepted';
  refId: string | null;
  busy?: boolean;
};

/** Giống cách viết ở FriendDiscovery.tsx: nêu tên bạn chung để nhận ra ngay. */
function why(t: T, p: Pick<FriendSearchResult, 'mutualFriends' | 'mutualNames' | 'sharedGroup'>): string {
  const n = p.mutualFriends ?? 0;
  const [a, b] = p.mutualNames ?? [];
  const mutual = !n ? '' : !a ? t(n === 1 ? 'mutualOne' : 'mutual', { n })
    : n === 1 ? t('mutualName', { a })
      : n === 2 && b ? t('mutualTwo', { a, b }) : t('mutualMore', { a, n: n - 1 });
  return [mutual, p.sharedGroup ? t('group', { title: p.sharedGroup }) : ''].filter(Boolean).join(' · ');
}

function AvatarInitial({ name }: { name: string }) {
  const initial = Array.from(name.trim())[0]?.toUpperCase() || '?';
  return (
    <View style={styles.avatar} accessible={false}>
      <Text style={styles.avatarInitial}>{initial}</Text>
    </View>
  );
}

function RowButton({
  label,
  name,
  main = false,
  disabled = false,
  onPress,
}: {
  label: string;
  name: string;
  main?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${name}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.rowButton,
        main && styles.main,
        disabled && styles.dimmed,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <Text style={styles.rowButtonText}>{label}</Text>
    </Pressable>
  );
}

function IconCloseButton({
  label,
  disabled = false,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        disabled && styles.dimmed,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <Text style={styles.iconGlyph} accessible={false}>✕</Text>
    </Pressable>
  );
}

export function SearchResults({
  query,
  results,
  chat,
  onFriendsChanged,
  onMessage,
}: {
  query: string;
  results: FriendSearchResult[];
  chat: boolean;
  onFriendsChanged?: () => void;
  onMessage?: (friendshipId: string) => void;
}) {
  const t = friendSearchMessages.useT();
  const [overrides, setOverrides] = useState<Record<string, RowState>>({});
  const [error, setError] = useState('');
  const running = useRef(new Set<string>());
  const batch = useRef(0);
  const currentQuery = useRef(query);
  currentQuery.current = query;
  const lifetime = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => {
      controller.abort();
    };
  }, []);

  useEffect(() => {
    batch.current += 1;
    setOverrides({});
    setError('');
  }, [results, query]);

  const act = async (p: FriendSearchResult, work: (signal: AbortSignal) => Promise<RowState>) => {
    const signal = lifetime.current?.signal;
    if (!signal || running.current.has(p.id)) return;
    running.current.add(p.id);
    const myBatch = batch.current;
    const before = overrides[p.id];
    const base: RowState = before ?? { relation: p.relation, refId: p.refId };
    const put = (next: RowState | undefined) => {
      if (signal.aborted || myBatch !== batch.current) return;
      setOverrides(prev => {
        if (next) return { ...prev, [p.id]: next };
        const rest = { ...prev };
        delete rest[p.id];
        return rest;
      });
    };
    put({ ...base, busy: true });
    setError('');
    try {
      const next = await work(signal);
      put(next);
    } catch (e) {
      if (signal.aborted) return;
      put(before);
      if (myBatch === batch.current) {
        const known = e instanceof GatewayRequestError ? e : undefined;
        const code = known?.code;
        if (code === SEARCH_GONE || code === 'request_not_found') setError(t('err.gone'));
        else if (code === 'request_limit') setError(t('err.request_limit'));
        else setError(t(known?.kind === 'offline' || known?.kind === 'timeout' ? 'err.offline' : 'err.other'));
      }
    } finally {
      running.current.delete(p.id);
    }
  };

  const invite = (p: FriendSearchResult) =>
    act(p, async signal => {
      const { status, requestId } = await social.inviteFound(p.id, currentQuery.current, signal);
      if (status === 'accepted') {
        if (!signal.aborted) onFriendsChanged?.();
        return { relation: 'accepted', refId: null };
      }
      return { relation: 'sent', refId: requestId ?? null };
    });
  const cancel = (p: FriendSearchResult, refId: string) =>
    act(p, async signal => {
      await social.cancelFriendRequest(refId, signal);
      return { relation: 'none', refId: null };
    });
  const accept = (p: FriendSearchResult, refId: string) =>
    act(p, async signal => {
      const friend = await social.acceptFriendRequest(refId, signal);
      if (!signal.aborted) onFriendsChanged?.();
      return { relation: 'accepted', refId: friend.id ?? null };
    });

  if (results.length === 0) {
    return (
      <Text testID="friend-search-empty" accessibilityLiveRegion="polite" style={styles.note}>
        {t('empty')}
      </Text>
    );
  }

  return (
    <View testID="friend-search-results" style={styles.list}>
      {error ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {results.map((p, index) => {
        const state = overrides[p.id] ?? { relation: p.relation, refId: p.refId };
        const note = why(t, p);
        return (
          <View key={p.id} style={[styles.row, index > 0 && styles.rowBorder]}>
            <AvatarInitial name={p.displayName} />
            <View style={styles.copy}>
              <Text style={styles.name}>{p.displayName}</Text>
              {note ? <Text style={styles.note}>{note}</Text> : null}
            </View>
            <View style={styles.actions}>
              {state.relation === 'none' ? (
                <RowButton
                  main
                  label={t(state.busy ? 'working' : 'add')}
                  name={p.displayName}
                  disabled={Boolean(state.busy)}
                  onPress={() => void invite(p)}
                />
              ) : null}
              {state.relation === 'friend' ? (
                <>
                  <Text style={styles.caption}>{t('friend')}</Text>
                  {chat && state.refId && onMessage ? (
                    <RowButton
                      main
                      label={t('message')}
                      name={p.displayName}
                      onPress={() => onMessage(state.refId!)}
                    />
                  ) : null}
                </>
              ) : null}
              {state.relation === 'sent' ? (
                <>
                  <Text accessibilityLiveRegion="polite" style={styles.caption}>{t('sent')}</Text>
                  {state.refId ? (
                    <IconCloseButton
                      label={`${t('cancel')} ${p.displayName}`}
                      disabled={Boolean(state.busy)}
                      onPress={() => void cancel(p, state.refId!)}
                    />
                  ) : null}
                </>
              ) : null}
              {state.relation === 'accepted' ? (
                <>
                  <Text accessibilityLiveRegion="polite" style={styles.caption}>{t('accepted')}</Text>
                  {chat && state.refId && onMessage ? (
                    <RowButton
                      main
                      label={t('message')}
                      name={p.displayName}
                      onPress={() => onMessage(state.refId!)}
                    />
                  ) : null}
                </>
              ) : null}
              {state.relation === 'received' && state.refId ? (
                <RowButton
                  main
                  label={t(state.busy ? 'working' : 'accept')}
                  name={p.displayName}
                  disabled={Boolean(state.busy)}
                  onPress={() => void accept(p, state.refId!)}
                />
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** Công tắc cho người khác tìm mình theo tên hiển thị. Đọc khi mở; lỗi đọc thì ẩn; lỗi lưu thì trả lại và báo. */
export function FindableByNameSwitch({ bare = false, last = true }: { bare?: boolean; last?: boolean } = {}) {
  const t = friendSearchMessages.useT();
  const [on, setOn] = useState<boolean | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    social.getSearchSetting(controller.signal).then(
      r => { if (alive.current && !controller.signal.aborted) setOn(r.findableByName); },
      () => { if (alive.current && !controller.signal.aborted) setOn(undefined); },
    );
    const off = session.onUserChange(() => {
      controller.abort();
      if (alive.current) {
        setOn(undefined);
        setFailed(false);
        setBusy(false);
        setAttempt(n => n + 1);
      }
    });
    return () => {
      alive.current = false;
      controller.abort();
      off();
    };
  }, [attempt]);

  if (on === undefined) return null;

  const change = async (next: boolean) => {
    setBusy(true);
    setFailed(false);
    setOn(next);
    try {
      await social.setFindableByName(next);
    } catch {
      if (alive.current) {
        setOn(!next);
        setFailed(true);
      }
    }
    if (alive.current) setBusy(false);
  };

  const inner = (
    <>
      <SettingSwitchRow
        testID="findable-by-name-switch"
        icon="lock"
        label={t('findable')}
        hint={t('findableHint')}
        checked={on}
        disabled={busy}
        last={last}
        onChange={next => void change(next)}
      />
      {failed ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {t('findableFailed')}
        </Text>
      ) : null}
    </>
  );

  return bare ? <View>{inner}</View> : <SettingPaper>{inner}</SettingPaper>;
}

const styles = StyleSheet.create({
  list: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 8,
    paddingVertical: 4,
  },
  rowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.line,
    paddingTop: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarInitial: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 16,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  copy: {
    flex: 1,
    minWidth: 110,
    gap: 2,
  },
  name: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  caption: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    marginLeft: 'auto',
    flexShrink: 1,
  },
  rowButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  iconGlyph: {
    fontSize: 16,
    lineHeight: 20,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  main: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accent,
  },
  rowButtonText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 15.4,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  dimmed: {
    opacity: 0.55,
  },
  pressed: {
    backgroundColor: theme.colors.surface2,
  },
  error: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.dangerInk,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
