/**
 * Lời mời đến + Gợi ý kết bạn, mỗi người một hàng, một lần bấm.
 * Chuyển từ `apps/mfe-social/src/friends/Discovery.tsx`; luật chọn người nằm ở Gateway.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GatewayRequestError } from '@vietlearning/api-client';
import type { FriendSuggestion } from '@vietlearning/contracts/api/friend-suggestions';
import type { FriendRequest } from '@vietlearning/contracts/api/friends';
import { session } from '../auth/session';
import { friendDiscoveryMessages } from '../i18n/friendDiscovery';
import { friendsMessages } from '../i18n/social';
import { QuietButton, SettingPaper, SettingSwitchRow } from '../more/WebControls';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';
import { AvatarCircle } from './FriendParts';
import { social } from './SocialRoutes';

const FIRST = 3;
type Mark = 'busy' | 'invited' | 'accepted';

const without = <T,>(all: Record<string, T>, id: string) => {
  const rest = { ...all };
  delete rest[id];
  return rest;
};

/**
 * Màn Thêm bạn hiện cả hai mục. Tab Bạn bè hiện riêng từng mục (`only`): hỏi điều kiện trước, lỗi thì ẩn vì tab còn nội
 * dung khác. `revision` đổi thì tải lại (vừa có bạn mới ở chỗ khác trên màn).
 */
export function FriendDiscovery({ only, revision = 0, onFriendsChanged }: { only?: 'requests' | 'suggestions'; revision?: number; onFriendsChanged?: () => void }) {
  const t = friendDiscoveryMessages.useT();
  const [requests, setRequests] = useState<FriendRequest[] | null>(null);
  const [people, setPeople] = useState<FriendSuggestion[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [all, setAll] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(new Set<string>());
  const lifetime = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    lifetime.current = controller;
    running.current.clear();
    setFailed(false);
    setRequests(null);
    setPeople([]);
    setMarks({});
    setError('');
    const load = async () => {
      if (only) {
        const me = await social.getSocialMe(signal);
        if (me.ineligible && me.ineligible !== 'minor' && me.ineligible !== 'age_unknown') return;
      }
      if (signal.aborted) return;
      if (only !== 'suggestions') {
        social.listFriendRequests(signal).then(
          result => { if (!signal.aborted) setRequests(result.requests); },
          () => { if (!signal.aborted) setFailed(true); },
        );
      }
      // Gateway cũ chưa có, hoặc chủ app tắt: im lặng, màn vẫn dùng được
      if (only !== 'requests') {
        social.listFriendSuggestions(signal).then(
          result => { if (!signal.aborted) setPeople(result.suggestions); },
          () => {},
        );
      }
    };
    load().catch(() => {});
    const off = session.onUserChange(() => {
      controller.abort();
      setAttempt(n => n + 1);
    });
    return () => {
      controller.abort();
      off();
    };
  }, [attempt, only, revision]);

  /** Khóa riêng từng hàng: chạm hai lần chỉ gửi một, còn hàng khác vẫn bấm được */
  const act = async (id: string, work: (signal: AbortSignal) => Promise<Mark | 'remove'>) => {
    const signal = lifetime.current?.signal;
    if (!signal || running.current.has(id)) return;
    running.current.add(id);
    setMarks(m => ({ ...m, [id]: 'busy' }));
    setError('');
    const remove = () => {
      setPeople(list => list.filter(p => p.id !== id));
      setRequests(list => list && list.filter(r => r.id !== id));
    };
    try {
      const result = await work(signal);
      if (signal.aborted) return;
      if (result === 'remove') remove();
      else {
        setMarks(m => ({ ...m, [id]: result }));
        if (result === 'accepted') onFriendsChanged?.();
      }
    } catch (err) {
      if (signal.aborted) return;
      setMarks(m => without(m, id));
      const known = err instanceof GatewayRequestError ? err : undefined;
      if (known?.code === 'suggestion_gone' || known?.code === 'request_not_found') {
        remove();
        setError(t('err.gone'));
      } else if (known?.code === 'request_limit') setError(t('err.request_limit'));
      else setError(t(known?.kind === 'offline' || known?.kind === 'timeout' ? 'err.offline' : 'err.other'));
    } finally {
      if (!signal.aborted) running.current.delete(id);
    }
  };

  const why = (p: FriendSuggestion) =>
    [
      p.mutualFriends > 0 ? (p.mutualFriends === 1 ? t('mutualOne') : t('mutual', { n: p.mutualFriends })) : '',
      p.sharedGroup ? t('group', { title: p.sharedGroup }) : '',
    ].filter(Boolean).join(' · ');
  const shown = all ? people : people.slice(0, FIRST);

  return (
    <>
      {failed && !only ? (
        <SettingPaper>
          <Text accessibilityRole="alert" style={styles.error}>{t('failed')}</Text>
          <QuietButton fullWidth label={t('retry')} onPress={() => setAttempt(n => n + 1)} />
        </SettingPaper>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>
      ) : null}
      {!only && !failed && requests?.length === 0 ? <Text style={styles.note}>{t('none')}</Text> : null}
      {requests?.length ? (
        <SettingPaper>
          <Text testID="friend-requests-title" accessibilityRole="header" style={styles.title}>{t('requests')}</Text>
          {requests.map(r => (
            <Person key={r.id} name={r.from.displayName} note={t('wants')} wide>
              {marks[r.id] === 'accepted' ? (
                <Text accessibilityLiveRegion="polite" style={styles.note}>{t('accepted')}</Text>
              ) : (
                <>
                  <RowButton
                    label={t('accept')}
                    name={r.from.displayName}
                    disabled={marks[r.id] === 'busy'}
                    onPress={() => void act(r.id, async signal => (await social.acceptFriendRequest(r.id, signal), 'accepted'))}
                  />
                  <RowButton
                    label={t('decline')}
                    name={r.from.displayName}
                    disabled={marks[r.id] === 'busy'}
                    onPress={() => void act(r.id, async signal => (await social.declineFriendRequest(r.id, signal), 'remove'))}
                  />
                </>
              )}
            </Person>
          ))}
        </SettingPaper>
      ) : null}
      {people.length > 0 ? (
        <SettingPaper>
          <Text testID="friend-suggestions-title" accessibilityRole="header" style={styles.title}>{t('suggestions')}</Text>
          {shown.map(p => {
            const mark = marks[p.id];
            return (
              <Person key={p.id} name={p.displayName} note={why(p)}>
                {mark && mark !== 'busy' ? (
                  <Text accessibilityLiveRegion="polite" style={styles.note}>{t(mark)}</Text>
                ) : (
                  <>
                    <RowButton
                      icon
                      label={mark === 'busy' ? t('working') : t('invite')}
                      name={p.displayName}
                      disabled={mark === 'busy'}
                      onPress={() =>
                        void act(p.id, async signal => ((await social.inviteSuggestion(p.id, signal)).status === 'accepted' ? 'accepted' : 'invited'))
                      }
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('dismiss', { name: p.displayName })}
                      accessibilityState={{ disabled: mark === 'busy' }}
                      disabled={mark === 'busy'}
                      onPress={() => void act(p.id, async signal => (await social.dismissSuggestion(p.id, signal), 'remove'))}
                      style={({ pressed }) => [styles.dismiss, pressed && styles.pressed]}
                    >
                      <Text style={styles.dismissText}>✕</Text>
                    </Pressable>
                  </>
                )}
              </Person>
            );
          })}
          {people.length > shown.length ? (
            <QuietButton fullWidth label={t('more', { n: people.length - shown.length })} onPress={() => setAll(true)} />
          ) : null}
        </SettingPaper>
      ) : null}
    </>
  );
}

/** `wide`: hàng có hai nút chữ, máy hẹp thì nút xuống dòng dưới thay vì bóp tên người (như web) */
function Person({ name, note, wide = false, children }: { name: string; note: string; wide?: boolean; children: ReactNode }) {
  return (
    <View style={[styles.row, wide && styles.rowWide]}>
      <AvatarCircle name={name} />
      <View style={[styles.copy, wide && styles.copyWide]}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.note}>{note}</Text>
      </View>
      <View style={styles.actions}>{children}</View>
    </View>
  );
}

/** Trình đọc màn hình nghe cả tên người, vì nhiều hàng có nút cùng chữ */
function RowButton({ label, name, icon = false, disabled, onPress }: { label: string; name: string; icon?: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${name}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.rowButton, disabled && styles.dimmed, pressed && styles.pressed]}
    >
      {icon ? <CuIcon id="people" size={18} /> : null}
      <Text style={styles.rowButtonText}>{label}</Text>
    </Pressable>
  );
}

/** Công tắc riêng tư cạnh chính tính năng. Gateway cũ chưa trả `suggestible` thì không hiện. */
export function SuggestMeSwitch({ initial }: { initial: boolean | undefined }) {
  const t = friendDiscoveryMessages.useT();
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  if (on === undefined) return null;
  const change = async (next: boolean) => {
    setBusy(true);
    setFailed(false);
    setOn(next);
    try {
      await social.updateSettings({ suggestible: next });
    } catch {
      if (alive.current) {
        setOn(!next);
        setFailed(true);
      }
    }
    if (alive.current) setBusy(false);
  };
  return (
    <SettingPaper>
      <SettingSwitchRow
        testID="suggest-me-switch"
        icon="lock"
        label={t('allow')}
        hint={t('allowHint')}
        checked={on}
        disabled={busy}
        last
        onChange={next => void change(next)}
      />
      {failed ? <Text accessibilityRole="alert" style={styles.error}>{t('allowFailed')}</Text> : null}
    </SettingPaper>
  );
}

/**
 * Đã có bạn học nhưng CHÍNH MÌNH chưa tạo tài khoản hoặc chưa chọn tên bạn bè: bạn học bấm Nhắn tin sẽ bị từ chối mà mình
 * không hề biết. Chuyển từ `apps/mfe-learner/src/friends/ChatSetup.tsx`. Lỗi mạng thì im lặng.
 */
export function ChatSetup({ onOpen }: { onOpen?: () => void }) {
  const t = friendsMessages.useT();
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    social.getSocialMe(controller.signal).then(
      me => {
        if (!controller.signal.aborted) setMissing(me.chatAvailable !== false && (me.ineligible === 'guest' || me.ineligible === 'no_handle'));
      },
      () => {},
    );
    return () => controller.abort();
  }, []);
  if (!missing) return null;
  return (
    <SettingPaper>
      <Text style={styles.body}>{t('chatSetup')}</Text>
      <QuietButton testID="friends-chat-setup" fullWidth label={t('chatSetupLink')} onPress={() => onOpen?.()} />
    </SettingPaper>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 4,
  },
  rowWide: {
    flexWrap: 'wrap',
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
  copyWide: {
    flexBasis: 100,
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
  body: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.inkSoft,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
    marginLeft: 'auto',
  },
  rowButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 48,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  rowButtonText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 15.4,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  dismiss: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissText: {
    fontSize: 15,
    lineHeight: 18,
    color: theme.colors.ink,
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
