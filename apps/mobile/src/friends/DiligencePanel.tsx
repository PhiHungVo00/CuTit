/**
 * Chuỗi cùng bạn (chăm chỉ theo cặp) — chuyển từ
 * `apps/mfe-learner/src/friends/DiligencePanel.tsx`.
 * Chỉ mở cho tài khoản (`user.kind === 'account'`), không tạo khách.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { request } from '@vietlearning/api-client';
import type { FriendQuest } from '@vietlearning/contracts/api';
import {
  DILIGENCE_POLICY,
  DiligencePairState,
  DiligenceReady,
  type PairState,
  type ShareChoice,
} from '@vietlearning/contracts/api/diligence';
import type { z } from 'zod';
import { session } from '../auth/session';
import { useReduceMotion } from '../more/deviceSettings';
import { diligenceMessages } from '../i18n/social';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';
import { FriendAvatar } from './FriendAvatar';

type Friend = Pick<FriendQuest, 'id' | 'displayName'>;
type Action = ShareChoice['action'];
type ViewState = NonNullable<PairState>;
type Roster = z.infer<typeof DiligenceReady>;

export interface DiligenceSource {
  read(signal: AbortSignal): Promise<PairState>;
  change(
    action: Action,
    revision: string | null,
    signal: AbortSignal,
  ): Promise<PairState>;
}

const DILIGENCE_PATH = '/v1/diligence';
const PAGE = 5;

async function diligenceAccount() {
  const user = await session.info();
  if (user?.kind !== 'account' || session.blockedReason()) return null;
  const getToken = (rejected?: string) =>
    session.getAccountToken(user.userId, rejected);
  return {
    ready: (signal?: AbortSignal, list = false) =>
      request(list ? `${DILIGENCE_PATH}?list=1` : DILIGENCE_PATH, {
        schema: DiligenceReady,
        getToken,
        signal,
      }),
    choose: (body: Omit<ShareChoice, 'policy'>, signal?: AbortSignal) =>
      request(`${DILIGENCE_PATH}/choice`, {
        schema: DiligencePairState,
        getToken,
        signal,
        body: { ...body, policy: DILIGENCE_POLICY },
      }),
    pair: (friendshipId: string, signal?: AbortSignal) =>
      request(`${DILIGENCE_PATH}/pair`, {
        schema: DiligencePairState,
        getToken,
        signal,
        body: { friendshipId },
      }),
  };
}

function pairSource(friend: Friend, enabled: boolean): DiligenceSource {
  let auth: ReturnType<typeof diligenceAccount> | undefined;
  const account = () => (auth ??= diligenceAccount());
  const visible = (state: PairState): PairState => {
    if (enabled || !state) return state;
    return state.mode === 'empty'
      ? null
      : { mode: 'closed', revision: state.revision };
  };
  return {
    async read(signal) {
      const api = await account();
      return api && !signal.aborted
        ? visible(await api.pair(friend.id, signal))
        : null;
    },
    async change(action, revision, signal) {
      const api = await account();
      if (!api || signal.aborted || (!enabled && action !== 'end')) return null;
      return visible(
        await api.choose(
          { friendshipId: friend.id, action, revision },
          signal,
        ),
      );
    },
  };
}

export function DiligencePanel({
  friends,
  enabled,
}: {
  friends: Friend[];
  enabled: boolean;
}) {
  const t = diligenceMessages.useT();
  const reduceMotion = useReduceMotion();
  const [choice, choose] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [offset, page] = useState(0);
  const [roster, put] = useState<
    Roster | 'loading' | 'offline' | 'hidden' | 'error'
  >('loading');
  const retry = useRef<() => void>(() => undefined);

  useEffect(() => {
    let controller: AbortController | undefined;
    let stopped = false;
    let changed = false;

    const refresh = async () => {
      controller?.abort();
      if (stopped || changed || AppState.currentState !== 'active') {
        put('hidden');
        return;
      }
      const nextController = new AbortController();
      controller = nextController;
      const { signal } = nextController;
      try {
        const api = await diligenceAccount();
        const next =
          !signal.aborted && api ? await api.ready(signal, true) : 'hidden';
        if (!signal.aborted) put(next);
      } catch (err) {
        if (!signal.aborted) {
          const kind = (err as { kind?: string } | null)?.kind;
          put(kind === 'offline' ? 'offline' : 'error');
        }
      }
    };

    retry.current = () => {
      void refresh();
    };

    const unsubscribe = session.onUserChange(() => {
      changed = true;
      controller?.abort();
      choose('');
      page(0);
      put('hidden');
    });
    const appSub = AppState.addEventListener('change', () => {
      void refresh();
    });

    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);

    return () => {
      stopped = true;
      controller?.abort();
      unsubscribe();
      appSub.remove();
      clearInterval(timer);
    };
  }, [enabled]);

  if (!friends.length || roster === 'hidden') return null;

  const pending = typeof roster === 'string';
  const byId = new Map(friends.map(f => [f.id, f]));
  const incoming =
    !pending && enabled ? roster.incomingIds.filter(id => byId.has(id)) : [];
  const start = offset < incoming.length ? offset : 0;
  const pairs = pending ? [] : (roster.pairIds ?? []);
  const tracked = new Set([...pairs, ...incoming]);
  const selected = !pending
    ? (byId.get(choice) ??
      (friends.length === 1 || !roster.pairIds ? friends[0] : undefined))
    : undefined;
  const wanted = new Set([...pairs, ...incoming.slice(start, start + PAGE)]);
  if (selected) wanted.add(selected.id);
  const shown = [...wanted].flatMap(id => byId.get(id) ?? []);
  const available = friends.filter(f => !tracked.has(f.id));
  const selectable = !pending && enabled ? available : friends;
  const showSelector =
    !pending &&
    (enabled ? available.length > 0 : !roster.pairIds) &&
    friends.length > 1;

  const updated = (id: string, state: PairState) => {
    retry.current(); // hủy lượt GET bắt đầu trước khi đổi quyền
    const keep = state && state.mode !== 'empty';
    put(prev =>
      typeof prev === 'string'
        ? prev
        : {
            ...prev,
            incomingIds: prev.incomingIds.filter(i => i !== id),
            pairIds:
              prev.pairIds && [
                ...prev.pairIds.filter(i => i !== id),
                ...(keep ? [id] : []),
              ],
          },
    );
    if (choice === id && keep) choose('');
  };

  return (
    <View style={styles.card} accessibilityLabel={t('title')}>
      <Text accessibilityRole="header" style={styles.heading}>
        {t('title')}
      </Text>
      {enabled ? <Text style={styles.caption}>{t('rules')}</Text> : null}

      {pending ? (
        <Text accessibilityLiveRegion="polite" style={styles.body}>
          {t(roster)}
        </Text>
      ) : (
        <>
          {incoming.length > 0 ? (
            <Text style={styles.caption}>
              {incoming.length === 1
                ? t('oneInvite')
                : t('incoming', { n: incoming.length })}
            </Text>
          ) : null}
          {!tracked.size && enabled ? (
            <Text style={styles.caption}>{t('empty')}</Text>
          ) : null}
          {shown.length > 0 ? (
            <View accessibilityRole="list" style={styles.list}>
              {shown.map(friend => (
                <ConnectedRow
                  key={friend.id}
                  friend={friend}
                  enabled={enabled}
                  offer={selected?.id === friend.id}
                  onChoice={state => updated(friend.id, state)}
                />
              ))}
            </View>
          ) : null}
          {incoming.length > PAGE ? (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                page(start + PAGE < incoming.length ? start + PAGE : 0)
              }
              style={({ pressed }) => [
                styles.quietBtn,
                pressed && styles.pressedSoft,
              ]}
            >
              <Text style={styles.quietBtnText}>
                {t(start + PAGE < incoming.length ? 'more' : 'firstInvites')}
              </Text>
            </Pressable>
          ) : null}
          {showSelector ? (
            <View style={styles.selectorGroup}>
              <Text style={styles.caption}>{t('select')}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('select')}
                onPress={() => setPickerOpen(true)}
                style={({ pressed }) => [
                  styles.selectorBtn,
                  pressed && styles.pressedSoft,
                ]}
              >
                <Text style={styles.selectorBtnText} numberOfLines={1}>
                  {selected?.displayName ?? t('select')}
                </Text>
                <CuIcon
                  id="chevron-down"
                  size={16}
                  color={theme.colors.inkMuted}
                />
              </Pressable>
            </View>
          ) : null}
        </>
      )}

      {roster === 'error' ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => retry.current()}
          style={({ pressed }) => [
            styles.quietBtn,
            pressed && styles.pressedSoft,
          ]}
        >
          <Text style={styles.quietBtnText}>{t('retry')}</Text>
        </Pressable>
      ) : null}

      {enabled ? (
        <View style={styles.detailsWrap}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: detailsOpen }}
            onPress={() => setDetailsOpen(v => !v)}
            style={styles.detailsSummary}
          >
            <Text style={styles.detailsSummaryText}>{t('details')}</Text>
            <CuIcon
              id="chevron-down"
              size={16}
              color={theme.colors.inkMuted}
            />
          </Pressable>
          {detailsOpen ? (
            <Text style={styles.caption}>{t('scope')}</Text>
          ) : null}
        </View>
      ) : null}

      <Modal
        visible={pickerOpen}
        transparent
        animationType={reduceMotion ? 'none' : 'fade'}
        onRequestClose={() => setPickerOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setPickerOpen(false)}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t('select')}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: !choice }}
              onPress={() => {
                setPickerOpen(false);
                choose('');
              }}
              style={({ pressed }) => [
                styles.modalOption,
                !choice && styles.modalOptionSelected,
                pressed && styles.pressedSoft,
              ]}
            >
              <Text
                style={[
                  styles.modalOptionText,
                  !choice && styles.modalOptionTextSelected,
                ]}
              >
                {t('select')}
              </Text>
            </Pressable>
            {selectable.map(f => {
              const isSelected = selected?.id === f.id;
              return (
                <Pressable
                  key={f.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => {
                    setPickerOpen(false);
                    choose(f.id);
                  }}
                  style={({ pressed }) => [
                    styles.modalOption,
                    isSelected && styles.modalOptionSelected,
                    pressed && styles.pressedSoft,
                  ]}
                >
                  <Text
                    style={[
                      styles.modalOptionText,
                      isSelected && styles.modalOptionTextSelected,
                    ]}
                  >
                    {f.displayName}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable
              accessibilityRole="button"
              onPress={() => setPickerOpen(false)}
              style={({ pressed }) => [
                styles.quietBtn,
                pressed && styles.pressedSoft,
              ]}
            >
              <Text style={styles.quietBtnText}>{t('cancel')}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

function ConnectedRow({
  friend,
  enabled,
  offer,
  onChoice,
}: {
  friend: Friend;
  enabled: boolean;
  offer: boolean;
  onChoice: (next: PairState) => void;
}) {
  const source = useMemo(
    () => pairSource(friend, enabled),
    [friend.id, enabled],
  );
  return (
    <DiligenceRow
      friend={friend}
      source={source}
      offer={offer}
      onChoice={onChoice}
    />
  );
}

export function DiligenceRow({
  source,
  friend,
  offer = true,
  onChoice,
}: {
  source: DiligenceSource;
  friend: Friend;
  offer?: boolean;
  onChoice?: (next: PairState) => void;
}) {
  const t = diligenceMessages.useT();
  const [view, setView] = useState<
    ViewState | 'loading' | 'hidden' | 'error' | 'offline'
  >('loading');
  const [end, setEnd] = useState(false);
  const changing = useRef(false);
  const [limit, setLimit] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const sealed = useRef(false);
  const latest = useRef<ViewState | null>(null);

  const refresh = useCallback(
    async (action?: Action, quiet?: boolean) => {
      if (sealed.current || changing.current) return;
      if (action) changing.current = true;
      activeRequest.current?.abort();
      if (AppState.currentState !== 'active') {
        if (action) changing.current = false;
        setView('hidden');
        return;
      }
      const nextController = new AbortController();
      activeRequest.current = nextController;
      const { signal } = nextController;
      if (!quiet) setView('loading');
      try {
        const old = latest.current;
        const state = action
          ? await source.change(
              action,
              old && 'revision' in old ? old.revision : null,
              signal,
            )
          : await source.read(signal);
        if (signal.aborted || sealed.current) return;
        latest.current = state;
        setView(state ?? 'hidden');
        if (action) {
          setEnd(false);
          setLimit(false);
          onChoice?.(state);
        }
      } catch (err) {
        if (signal.aborted) return;
        const errInfo = (err ?? {}) as { code?: string; kind?: string };
        if (errInfo.code === 'diligence_pair_limit') {
          setLimit(true);
          changing.current = false;
          void refresh();
        } else {
          setView(errInfo.kind === 'offline' ? 'offline' : 'error');
        }
      } finally {
        if (action) changing.current = false;
      }
    },
    [onChoice, source],
  );

  useEffect(() => {
    sealed.current = false;
    latest.current = null;
    const refreshScreen = () => {
      setLimit(false);
      setEnd(false);
      if (AppState.currentState !== 'active') {
        activeRequest.current?.abort();
        setView('hidden');
      } else {
        void refresh();
      }
    };
    const cleanup = session.onUserChange(() => {
      sealed.current = true;
      activeRequest.current?.abort();
      latest.current = null;
      setView('hidden');
    });
    const appSub = AppState.addEventListener('change', refreshScreen);
    refreshScreen();
    const timer = setInterval(() => {
      if (
        latest.current?.mode !== 'incoming' &&
        AppState.currentState === 'active'
      ) {
        void refresh(undefined, true);
      }
    }, 15_000);

    return () => {
      sealed.current = true;
      activeRequest.current?.abort();
      cleanup();
      appSub.remove();
      clearInterval(timer);
    };
  }, [refresh]);

  if (
    view === 'hidden' ||
    view === 'offline' ||
    (!offer && typeof view !== 'string' && view.mode === 'empty')
  ) {
    return null;
  }

  const renderAction = (
    label:
      | 'invite'
      | 'accept'
      | 'cancel'
      | 'cancelInvite'
      | 'endConfirm',
    command: Action,
    primary = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      onPress={() => void refresh(command)}
      style={({ pressed }) => [
        primary ? styles.ctaBtn : styles.quietBtn,
        pressed && (primary ? styles.ctaPressed : styles.pressedSoft),
      ]}
    >
      <Text style={primary ? styles.ctaText : styles.quietBtnText}>
        {t(label)}
      </Text>
    </Pressable>
  );

  const mayEnd =
    view === 'error'
      ? Boolean(latest.current && 'revision' in latest.current)
      : typeof view !== 'string' &&
        (view.mode === 'active' || view.mode === 'closed');
  const active =
    typeof view !== 'string' && view.mode === 'active' ? view : null;
  const name = friend.displayName;
  const todayKey = active
    ? active.selfToday
      ? active.peerToday
        ? 'both'
        : 'mine'
      : active.peerToday
        ? 'peer'
        : 'neither'
    : 'neither';

  return (
    <View style={styles.rowItem}>
      {limit ? (
        <Text accessibilityRole="alert" style={styles.alertText}>
          {t('limit')}
        </Text>
      ) : null}

      <View style={styles.rowTop}>
        {active ? (
          <View style={styles.avatarRank}>
            <FriendAvatar kind="diligence" id={friend.id} side="peer" name={name} size="rank" />
          </View>
        ) : null}
        <Text style={styles.friendName}>{name}</Text>
        {active ? (
          <View style={styles.statsWrap}>
            <Text testID="paired-streak-days" style={styles.daysText}>
              {active.days === 1 ? t('oneDay') : t('count', { n: active.days })}
            </Text>
            <Text style={styles.todayText}>
              {t('today', { status: t(todayKey) })}
            </Text>
          </View>
        ) : null}
        {mayEnd ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('options', { name })}
            accessibilityState={{ expanded: end }}
            onPress={() => setEnd(prev => !prev)}
            style={({ pressed }) => [
              styles.menuBtn,
              pressed && styles.pressedSoft,
            ]}
          >
            <Text style={styles.menuBtnText}>⋯</Text>
          </Pressable>
        ) : null}
      </View>

      {end && mayEnd ? (
        <View style={styles.wrapRow}>
          <Text style={styles.fullText}>{t('endAsk')}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setEnd(false)}
            style={({ pressed }) => [
              styles.quietBtn,
              pressed && styles.pressedSoft,
            ]}
          >
            <Text style={styles.quietBtnText}>{t('keep')}</Text>
          </Pressable>
          {renderAction('endConfirm', 'end')}
        </View>
      ) : null}

      {typeof view === 'string' ? (
        <View style={styles.stateWrap}>
          <Text accessibilityLiveRegion="polite" style={styles.caption}>
            {t(view)}
          </Text>
          {view === 'error' ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void refresh()}
              style={({ pressed }) => [
                styles.quietBtn,
                pressed && styles.pressedSoft,
              ]}
            >
              <Text style={styles.quietBtnText}>{t('retry')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : view.mode === 'closed' ? (
        <Text style={styles.caption}>{t('pause')}</Text>
      ) : view.mode === 'outgoing' ? (
        <View style={styles.wrapRow}>
          <Text style={styles.fullCaption}>{t('outgoing')}</Text>
          {renderAction('cancelInvite', 'end')}
        </View>
      ) : view.mode === 'incoming' ? (
        <View style={styles.wrapRow}>
          <Text style={styles.fullCaption}>{t('request')}</Text>
          {renderAction('accept', 'accept', true)}
          {renderAction('cancel', 'end')}
        </View>
      ) : view.mode === 'empty' ? (
        renderAction('invite', 'invite', true)
      ) : null}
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
    gap: 10,
  },
  heading: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  body: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  caption: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  fullCaption: {
    width: '100%',
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  fullText: {
    width: '100%',
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  alertText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.dangerInk,
    includeFontPadding: false,
  },
  list: {
    gap: 0,
  },
  rowItem: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
    gap: 6,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  avatarRank: {
    width: 36,
    height: 36,
    borderRadius: 18,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  friendName: {
    flexShrink: 1,
    minWidth: 0,
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  statsWrap: {
    marginLeft: 'auto',
    alignItems: 'flex-end',
    flexShrink: 1,
    minWidth: 76,
    maxWidth: '44%',
  },
  daysText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13,
    lineHeight: 16.9,
    color: theme.colors.ink,
    textAlign: 'right',
    includeFontPadding: false,
  },
  todayText: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 15.6,
    color: theme.colors.inkMuted,
    textAlign: 'right',
    includeFontPadding: false,
  },
  menuBtn: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  menuBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingTop: 4,
  },
  stateWrap: {
    gap: 6,
  },
  selectorGroup: {
    gap: 4,
  },
  selectorBtn: {
    minHeight: 44,
    width: '100%',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selectorBtnText: {
    flex: 1,
    fontFamily: theme.fonts.display,
    fontSize: 14,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  detailsWrap: {
    gap: 6,
  },
  detailsSummary: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  detailsSummaryText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  ctaBtn: {
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 3,
  },
  ctaPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 19,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  quietBtn: {
    minHeight: 44,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quietBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 15.4,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: theme.colors.backdrop,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  modalCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 16,
    gap: 8,
  },
  modalTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22,
    color: theme.colors.ink,
    marginBottom: 4,
    includeFontPadding: false,
  },
  modalOption: {
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  modalOptionSelected: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accentText,
  },
  modalOptionText: {
    fontFamily: theme.fonts.bodyMedium,
    fontSize: 15,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  modalOptionTextSelected: {
    fontFamily: theme.fonts.bodyExtraBold,
    color: theme.colors.accentText,
  },
});

export default DiligencePanel;
