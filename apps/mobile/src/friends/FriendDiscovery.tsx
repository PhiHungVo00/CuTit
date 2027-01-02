/**
 * Lời mời đến + Những người bạn có thể biết: ảnh to, tên, bạn chung là ai, một lần bấm.
 * Chuyển từ `apps/mfe-social/src/friends/Discovery.tsx`; luật chọn người nằm ở Gateway.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GatewayRequestError } from '@vietlearning/api-client';
import type { FriendSuggestion } from '@vietlearning/contracts/api/friend-suggestions';
import type { FriendRequest } from '@vietlearning/contracts/api/friends';
import { session } from '../auth/session';
import { friendDiscoveryMessages } from '../i18n/friendDiscovery';
import { friendsMessages } from '../i18n/social';
import { QuietButton, SettingPaper, SettingSwitchRow } from '../more/WebControls';
import { theme } from '../theme';
import { FriendAvatar } from './FriendAvatar';
import { social } from './SocialRoutes';

const FIRST = 5;
const STRIP = 10;
/** `id` = lời mời vừa gửi (để hủy) hoặc quan hệ bạn vừa có (để nhắn tin) */
type Mark = { is: 'busy' | 'invited' | 'accepted'; id?: string };
type T = ReturnType<typeof friendDiscoveryMessages.useT>;

/** Vì sao người này hiện ra. Nêu tên bạn chung để người xem nhận ra ngay. */
function why(t: T, p: { mutualFriends?: number; mutualNames?: string[]; sharedGroup?: string | null }): string {
  const n = p.mutualFriends ?? 0;
  const [a, b] = p.mutualNames ?? [];
  const mutual = !n ? '' : !a ? t(n === 1 ? 'mutualOne' : 'mutual', { n })
    : n === 1 ? t('mutualName', { a })
      : n === 2 && b ? t('mutualTwo', { a, b }) : t('mutualMore', { a, n: n - 1 });
  return [mutual, p.sharedGroup ? t('group', { title: p.sharedGroup }) : ''].filter(Boolean).join(' · ');
}

const without = <T,>(all: Record<string, T>, id: string) => {
  const rest = { ...all };
  delete rest[id];
  return rest;
};

/**
 * Lời mời đến + Những người bạn có thể biết. Màn Thêm bạn hiện cả hai mục dạng hàng (và nhận thẻ tìm bạn qua `children`,
 * đặt giữa lời mời và gợi ý). Tab Bạn bè hiện riêng từng mục (`only`): lời mời dạng hàng ở trên, gợi ý là dải thẻ lướt ngang;
 * ở đó hỏi điều kiện trước, lỗi hay không có gì thì ẩn vì tab còn nội dung khác. Hai mục luôn tách khối, chữ trên nút khác nhau,
 * để không ai bấm nhầm mời cả loạt khi đang trả lời lời mời. `revision` đổi thì tải lại (vừa có bạn mới ở chỗ khác trên màn).
 */
export function FriendDiscovery({ only, revision = 0, onFriendsChanged, onMessage, children }: {
  only?: 'requests' | 'suggestions';
  revision?: number;
  onFriendsChanged?: () => void;
  /** Có thì sau khi chấp nhận hiện nút Nhắn tin */
  onMessage?: (friendshipId: string) => void;
  children?: ReactNode;
}) {
  const t = friendDiscoveryMessages.useT();
  const [requests, setRequests] = useState<FriendRequest[] | null>(null);
  const [people, setPeople] = useState<FriendSuggestion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [all, setAll] = useState(false);
  const [reqError, setReqError] = useState('');
  const [suggError, setSuggError] = useState('');
  const running = useRef(new Set<string>());
  const requestIdsRef = useRef(new Set<string>());
  const lifetime = useRef<AbortController | null>(null);
  const setSectionError = (section: 'requests' | 'suggestions', text: string) =>
    (section === 'requests' ? setReqError : setSuggError)(text);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    lifetime.current = controller;
    running.current.clear();
    setFailed(false);
    const load = async () => {
      if (only) {
        const me = await social.getSocialMe(signal);
        if (me.ineligible && me.ineligible !== 'minor' && me.ineligible !== 'age_unknown') return;
      }
      if (signal.aborted) return;
      if (only !== 'suggestions') {
        social.listFriendRequests(signal).then(
          result => {
            if (signal.aborted) return;
            const nextIds = new Set(result.requests.map(r => r.id));
            setMarks(prev => {
              let changed = false;
              const next = { ...prev };
              for (const id of Object.keys(next)) {
                if (requestIdsRef.current.has(id) || nextIds.has(id)) {
                  delete next[id];
                  changed = true;
                }
              }
              return changed ? next : prev;
            });
            requestIdsRef.current = nextIds;
            setRequests(result.requests);
          },
          () => { if (!signal.aborted) setFailed(true); },
        );
      }
      // Gateway cũ chưa có, hoặc chủ app tắt: im lặng, màn vẫn dùng được
      if (only !== 'requests') {
        social.listFriendSuggestions(signal).then(
          result => { if (!signal.aborted) setPeople(result.suggestions); },
          () => { if (!signal.aborted) setPeople(list => list ?? []); },
        );
      }
    };
    load().catch(() => {});
    const off = session.onUserChange(() => {
      controller.abort();
      requestIdsRef.current.clear();
      setRequests(null);
      setPeople(null);
      setMarks({});
      setAll(false);
      setReqError('');
      setSuggError('');
      setAttempt(n => n + 1);
    });
    return () => {
      controller.abort();
      off();
    };
  }, [attempt, only, revision]);

  /** Khóa riêng từng người: chạm hai lần chỉ gửi một, còn người khác vẫn bấm được. Lỗi thì trả nút về như trước. */
  const act = async (section: 'requests' | 'suggestions', id: string, work: (signal: AbortSignal) => Promise<Mark | 'remove' | null>) => {
    const signal = lifetime.current?.signal;
    if (!signal || running.current.has(id)) return;
    running.current.add(id);
    const before = marks[id];
    const mark = (next?: Mark | null) => setMarks(m => (next ? { ...m, [id]: next } : without(m, id)));
    mark({ is: 'busy' });
    setSectionError(section, '');
    const remove = () => {
      setPeople(list => list && list.filter(p => p.id !== id));
      setRequests(list => list && list.filter(r => r.id !== id));
    };
    try {
      const result = await work(signal);
      if (signal.aborted) return;
      if (result === 'remove') remove();
      else {
        mark(result);
        if (result?.is === 'accepted') onFriendsChanged?.();
      }
    } catch (err) {
      if (signal.aborted) return;
      mark(before);
      const known = err instanceof GatewayRequestError ? err : undefined;
      if (known?.code === 'suggestion_gone' || known?.code === 'request_not_found') {
        remove();
        setSectionError(section, t('err.gone'));
      } else if (known?.code === 'request_limit') setSectionError(section, t('err.request_limit'));
      else setSectionError(section, t(known?.kind === 'offline' || known?.kind === 'timeout' ? 'err.offline' : 'err.other'));
    } finally {
      if (!signal.aborted) running.current.delete(id);
    }
  };

  const invite = (p: FriendSuggestion) => act('suggestions', p.id, async signal => {
    const { status, requestId } = await social.inviteSuggestion(p.id, signal);
    return status === 'accepted' ? { is: 'accepted' } : { is: 'invited', id: requestId };
  });
  const strip = only === 'suggestions';
  const shown = all ? people : people?.slice(0, strip ? STRIP : FIRST);
  const suggested = shown?.map(p => {
    const mark = marks[p.id];
    return (
      <Person key={p.id} kind="suggestion" id={p.id} name={p.displayName} note={why(t, p)} card={strip}>
        {mark && mark.is !== 'busy' ? (
          <>
            <Text accessibilityLiveRegion="polite" style={[styles.note, strip && styles.center]}>{t(mark.is)}</Text>
            {mark.is === 'invited' && mark.id ? (
              <RowButton
                stacked={strip}
                label={t('cancel')}
                name={p.displayName}
                onPress={() => void act('suggestions', p.id, async signal => (await social.cancelFriendRequest(mark.id!, signal), null))}
              />
            ) : null}
          </>
        ) : (
          <>
            <RowButton main stacked={strip} label={t(mark ? 'working' : 'invite')} name={p.displayName} disabled={!!mark} onPress={() => void invite(p)} />
            {strip ? (
              <RowButton
                stacked
                label={t('remove')}
                spoken={t('dismiss', { name: p.displayName })}
                name={p.displayName}
                disabled={!!mark}
                onPress={() => void act('suggestions', p.id, async signal => (await social.dismissSuggestion(p.id, signal), 'remove'))}
              />
            ) : (
              <IconCloseButton
                label={t('dismiss', { name: p.displayName })}
                disabled={!!mark}
                onPress={() => void act('suggestions', p.id, async signal => (await social.dismissSuggestion(p.id, signal), 'remove'))}
              />
            )}
          </>
        )}
      </Person>
    );
  });

  const requestSection = requests?.length ? (
    <View style={only === 'requests' ? styles.section : styles.paperCard}>
      <View style={styles.sectionTitleRow}>
        <Text testID="friend-requests-title" accessibilityRole="header" style={styles.title}>{t('requestsTitle')}</Text>
        <View style={styles.countBadge} accessible={false}>
          <Text style={styles.countText}>{requests.length}</Text>
        </View>
      </View>
      {reqError ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{reqError}</Text>
      ) : null}
      {requests.map(r => {
        const mark = marks[r.id];
        const name = r.from.displayName;
        if (only === 'requests') {
          return (
            <View key={r.id} style={styles.requestCard}>
              <FriendAvatar kind="request" id={r.id} name={name} px={44} />
              <View style={styles.requestBody}>
                <Text style={styles.name}>{name}</Text>
                <Text style={styles.note}>{why(t, r) || t('wants')}</Text>
                <View style={styles.requestActions}>
                  {mark?.is === 'accepted' ? (
                    <>
                      <Text accessibilityLiveRegion="polite" style={[styles.note, styles.requestStatus]}>{t('accepted')}</Text>
                      {onMessage && mark.id ? <RowButton main flex label={t('message')} name={name} onPress={() => onMessage(mark.id!)} /> : null}
                    </>
                  ) : (
                    <>
                      <RowButton
                        main
                        flex
                        label={t('accept')}
                        name={name}
                        disabled={mark?.is === 'busy'}
                        onPress={() => void act('requests', r.id, async signal => ({ is: 'accepted', id: (await social.acceptFriendRequest(r.id, signal)).id }))}
                      />
                      <RowButton
                        flex
                        label={t('decline')}
                        name={name}
                        disabled={mark?.is === 'busy'}
                        onPress={() => void act('requests', r.id, async signal => (await social.declineFriendRequest(r.id, signal), 'remove'))}
                      />
                    </>
                  )}
                </View>
              </View>
            </View>
          );
        }
        return (
          <Person key={r.id} kind="request" id={r.id} name={name} note={why(t, r) || t('wants')}>
            {mark?.is === 'accepted' ? (
              <>
                <Text accessibilityLiveRegion="polite" style={styles.note}>{t('accepted')}</Text>
                {onMessage && mark.id ? <RowButton main label={t('message')} name={name} onPress={() => onMessage(mark.id!)} /> : null}
              </>
            ) : (
              <>
                <RowButton
                  main
                  label={t('accept')}
                  name={name}
                  disabled={mark?.is === 'busy'}
                  onPress={() => void act('requests', r.id, async signal => ({ is: 'accepted', id: (await social.acceptFriendRequest(r.id, signal)).id }))}
                />
                <IconCloseButton
                  label={`${t('decline')} ${name}`}
                  disabled={mark?.is === 'busy'}
                  onPress={() => void act('requests', r.id, async signal => (await social.declineFriendRequest(r.id, signal), 'remove'))}
                />
              </>
            )}
          </Person>
        );
      })}
    </View>
  ) : reqError ? (
    <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{reqError}</Text>
  ) : null;

  const suggestionsBody = people?.length ? (
    strip ? (
      <View style={styles.section}>
        <Text testID="friend-suggestions-title" accessibilityRole="header" style={styles.title}>{t('suggestions')}</Text>
        {suggError ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{suggError}</Text>
        ) : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.track}>{suggested}</ScrollView>
      </View>
    ) : (
      <SettingPaper>
        <Text testID="friend-suggestions-title" accessibilityRole="header" style={styles.title}>{t('suggestions')}</Text>
        {suggError ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{suggError}</Text>
        ) : null}
        {suggested}
        {people.length > shown!.length ? (
          <QuietButton fullWidth label={t('more', { n: people.length - shown!.length })} onPress={() => setAll(true)} />
        ) : null}
      </SettingPaper>
    )
  ) : suggError ? (
    <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{suggError}</Text>
  ) : null;

  return (
    <>
      {requestSection}
      {children}
      {failed && !only ? (
        <SettingPaper>
          <Text accessibilityRole="alert" style={styles.error}>{t('failed')}</Text>
          <QuietButton fullWidth label={t('retry')} onPress={() => setAttempt(n => n + 1)} />
        </SettingPaper>
      ) : null}
      {!only && requests?.length === 0 && people?.length === 0 ? <Text style={styles.note}>{t('none')}</Text> : null}
      {suggestionsBody}
    </>
  );
}

/** Một người: một hàng [ảnh 44px][tên + lý do][nút]. Hẹp thì xuống dòng. `card` = thẻ đứng trong dải lướt ngang. */
function Person({ kind, id, name, note, card = false, children }: { kind: 'request' | 'suggestion'; id: string; name: string; note: string; card?: boolean; children: ReactNode }) {
  if (card) {
    return (
      <View style={styles.tile}>
        <FriendAvatar kind={kind} id={id} name={name} px={76} />
        <Text style={[styles.name, styles.center]} numberOfLines={2}>{name}</Text>
        <Text style={[styles.note, styles.center, styles.grow]} numberOfLines={3}>{note}</Text>
        <View style={styles.stackedActions}>{children}</View>
      </View>
    );
  }
  return (
    <View style={styles.row}>
      <FriendAvatar kind={kind} id={id} name={name} px={44} />
      <View style={styles.copy}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.note}>{note}</Text>
      </View>
      <View style={styles.rowActions}>{children}</View>
    </View>
  );
}

/** `main` = nút nên bấm của hàng: nền xanh nhạt, không phải nút đậm thứ hai của màn. Trình đọc màn hình nghe cả tên người. */
function RowButton({ label, spoken, name, main = false, stacked = false, flex = false, disabled = false, onPress }: { label: string; spoken?: string; name: string; main?: boolean; stacked?: boolean; flex?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken ?? `${label} ${name}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.rowButton, !stacked && styles.compactButton, flex && styles.flexButton, main && styles.main, disabled && styles.dimmed, pressed && styles.pressed]}
    >
      <Text style={[styles.rowButtonText, main && styles.mainText]}>{label}</Text>
    </Pressable>
  );
}

function IconCloseButton({ label, disabled = false, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, disabled && styles.dimmed, pressed && !disabled && styles.pressed]}
    >
      <Text style={styles.iconGlyph} accessible={false}>✕</Text>
    </Pressable>
  );
}

/** Công tắc riêng tư cạnh chính tính năng. Gateway cũ chưa trả `suggestible` thì không hiện. */
export function SuggestMeSwitch({ initial, bare = false, last = true }: { initial: boolean | undefined; bare?: boolean; last?: boolean }) {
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
  const inner = (
    <>
      <SettingSwitchRow
        testID="suggest-me-switch"
        icon="lock"
        label={t('allow')}
        hint={t('allowHint')}
        checked={on}
        disabled={busy}
        last={last}
        onChange={next => void change(next)}
      />
      {failed ? <Text accessibilityRole="alert" style={styles.error}>{t('allowFailed')}</Text> : null}
    </>
  );
  return bare ? <View>{inner}</View> : <SettingPaper>{inner}</SettingPaper>;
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
  section: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
    paddingTop: 12,
    gap: 8,
  },
  paperCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 14,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  countBadge: {
    minWidth: 23,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12,
    color: theme.colors.accent,
    includeFontPadding: false,
  },
  requestCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 17,
  },
  requestBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  requestActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  requestStatus: {
    flexShrink: 1,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 19,
    lineHeight: 23,
    color: theme.colors.heading,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 8,
    paddingVertical: 4,
  },
  copy: {
    flex: 1,
    minWidth: 110,
  },
  track: {
    gap: 10,
    paddingBottom: 4,
  },
  tile: {
    width: 150,
    alignItems: 'center',
    gap: 4,
    paddingTop: 14,
    paddingHorizontal: 10,
    paddingBottom: 10,
    borderRadius: 14,
    backgroundColor: theme.colors.canvas,
  },
  center: {
    textAlign: 'center',
  },
  grow: {
    flexGrow: 1,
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
  rowActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    marginLeft: 'auto',
    flexShrink: 1,
  },
  stackedActions: {
    alignSelf: 'stretch',
    gap: 8,
    marginTop: 6,
  },
  compactButton: {
    paddingHorizontal: 12,
  },
  flexButton: {
    flex: 1,
  },
  rowButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 8,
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
  mainText: {
    color: theme.colors.accentText,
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
