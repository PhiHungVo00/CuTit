/**
 * Bảng Chăm chỉ / XP đã xác minh — chuyển từ
 * `apps/mfe-learner/src/friends/VerifiedXpPanel.tsx`.
 * Chỉ mở cho tài khoản (`user.kind === 'account'`), không tạo khách.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
  DiligenceState,
  DiligenceTotals,
} from '@vietlearning/contracts/api/verifiedXp';
import { session } from '../auth/session';
import { useReduceMotion } from '../more/deviceSettings';
import { verifiedXpMessages } from '../i18n/social';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';

type Member = {
  name: string;
  verifiedLessonXp: number;
  verifiedLessonDays: number;
};

// Chỉ hiện một cặp trên màn hình. null: không được xem.
export type DiligenceView =
  | null
  | { state: 'off' }
  | { state: 'alone' | 'withdraw' | 'retry' }
  | { state: 'pair'; self: Member; peer: Member };

export interface VerifiedXpSource {
  read(signal: AbortSignal): Promise<DiligenceView>;
  choose(optIn: boolean, signal: AbortSignal): Promise<void>;
}

type Friend = Pick<FriendQuest, 'id' | 'displayName'>;
const XP_PATH = '/v1/diligence/xp';

async function verifiedXpAccount() {
  const user = await session.info();
  if (user?.kind !== 'account') return null;
  const getToken = (rejected?: string) =>
    session.getAccountToken(user.userId, rejected);
  return {
    state: (signal?: AbortSignal) =>
      request(XP_PATH, { schema: DiligenceState, getToken, signal }),
    choose: (share: boolean, revision: string | null, signal?: AbortSignal) =>
      request(`${XP_PATH}/choice`, {
        schema: DiligenceState,
        getToken,
        signal,
        body: { policy: DILIGENCE_POLICY, share, revision },
      }),
    compare: (friendshipId: string, signal?: AbortSignal) =>
      request(`${XP_PATH}/compare`, {
        schema: DiligenceTotals,
        getToken,
        signal,
        body: { friendshipId },
      }),
  };
}

function sourceFor(
  friend: Friend | undefined,
  name: string,
  enabled: boolean,
): VerifiedXpSource {
  let account: ReturnType<typeof verifiedXpAccount> | undefined;
  const owner = () => (account ??= verifiedXpAccount());
  let revision: string | null = null;
  return {
    async read(signal) {
      const client = await owner();
      if (!client || signal.aborted) return null;
      const state = await client.state(signal);
      if (!state || signal.aborted) return null;
      revision = state.revision;
      if (state.mode === 'off') return enabled ? { state: 'off' } : null;
      if (!enabled || state.mode === 'withdraw') return { state: 'withdraw' };
      // Lỗi tải bảng không được che nút rút quyền hoặc giữ bảng điểm cũ.
      const pair =
        friend &&
        (await client.compare(friend.id, signal).catch(() => undefined));
      if (signal.aborted) return null;
      if (friend && pair === undefined) return { state: 'retry' };
      if (!friend || !pair) return { state: 'alone' };
      return {
        state: 'pair',
        self: {
          name,
          verifiedLessonXp: pair.self.xp,
          verifiedLessonDays: pair.self.days,
        },
        peer: {
          name: friend.displayName,
          verifiedLessonXp: pair.peer.xp,
          verifiedLessonDays: pair.peer.days,
        },
      };
    },
    async choose(share, signal) {
      const client = await owner();
      if (client && !signal.aborted) {
        await client.choose(share, revision, signal);
      }
    },
  };
}

export function ConnectedVerifiedXp({
  friends,
  enabled,
  name,
}: {
  friends: Friend[];
  enabled: boolean;
  name: string;
}) {
  const t = verifiedXpMessages.useT();
  const reduceMotion = useReduceMotion();
  const [selected, setSelected] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const friend = friends.find(f => f.id === selected) ?? friends[0];
  const source = useMemo(
    () => sourceFor(friend, name, enabled),
    [friend, name, enabled],
  );
  const selector =
    friends.length > 1 ? (
      <View style={styles.selectorGroup}>
        <Text style={styles.body}>{t('pair')}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('pair')}: ${friend.displayName}`}
          onPress={() => setPickerOpen(true)}
          style={({ pressed }) => [
            styles.selectorBtn,
            pressed && styles.pressedSoft,
          ]}
        >
          <Text style={styles.selectorBtnText} numberOfLines={1}>
            {friend.displayName}
          </Text>
          <CuIcon id="chevron-down" size={16} color={theme.colors.inkMuted} />
        </Pressable>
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
              <Text style={styles.modalTitle}>{t('pair')}</Text>
              {friends.map(f => {
                const isSelected = f.id === friend.id;
                return (
                  <Pressable
                    key={f.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => {
                      setPickerOpen(false);
                      setSelected(f.id);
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
                  styles.quietBlock,
                  pressed && styles.pressedSoft,
                ]}
              >
                <Text style={styles.quietBtnText}>{t('retry') === 'Try again' ? 'Close' : 'Đóng'}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>
      </View>
    ) : null;

  return <Panel key={friend?.id ?? 'none'} source={source} selector={selector} />;
}

export function VerifiedXpPanel({
  source,
  session: sessionKey,
}: {
  source?: VerifiedXpSource;
  session?: string;
}) {
  return source && sessionKey ? (
    <Panel key={sessionKey} source={source} />
  ) : null;
}

function Panel({
  source,
  selector,
}: {
  source: VerifiedXpSource;
  selector?: ReactNode;
}) {
  const t = verifiedXpMessages.useT();
  const [streak, setStreak] = useState(false);
  const [board, setBoard] = useState<
    NonNullable<DiligenceView> | 'busy' | 'error' | 'offline' | 'hidden'
  >('hidden');
  const reqRef = useRef<AbortController | null>(null);

  const update = useCallback(
    async (choice?: boolean) => {
      reqRef.current?.abort();
      if (AppState.currentState !== 'active') {
        setBoard('hidden');
        return;
      }
      const controller = new AbortController();
      reqRef.current = controller;
      const { signal } = controller;
      setBoard(previous => (previous === 'hidden' ? 'hidden' : 'busy'));
      try {
        if (choice !== undefined) await source.choose(choice, signal);
        if (signal.aborted) return;
        const state = await source.read(signal);
        if (!signal.aborted) setBoard(state ?? 'hidden');
      } catch (err) {
        if (!signal.aborted) {
          const kind = (err as { kind?: string } | null)?.kind;
          setBoard(kind === 'offline' ? 'offline' : 'error');
        }
      }
    },
    [source],
  );

  useEffect(() => {
    const close = () => {
      reqRef.current?.abort();
      setBoard('hidden');
    };
    const refresh = () => {
      if (AppState.currentState !== 'active') close();
      else void update();
    };
    refresh();
    const unsub = session.onUserChange(close);
    const appSub = AppState.addEventListener('change', refresh);
    return () => {
      reqRef.current?.abort();
      unsub();
      appSub.remove();
    };
  }, [update]);

  useEffect(() => {
    if (
      typeof board === 'string' ||
      board.state === 'off' ||
      board.state === 'withdraw'
    ) {
      return;
    }
    const timer = setTimeout(() => void update(), 15_000);
    return () => clearTimeout(timer);
  }, [board, update]);

  if (board === 'hidden') return null;

  const shell = (body: ReactNode) => (
    <View style={styles.card} accessibilityLabel={t('title')}>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>{t('friends').toUpperCase()}</Text>
        <Text accessibilityRole="header" style={styles.heading}>
          {t('title')}
        </Text>
      </View>
      {body}
    </View>
  );

  if (typeof board === 'string') {
    return shell(
      <>
        <Text accessibilityLiveRegion="polite" style={styles.body}>
          {t(board)}
        </Text>
        {board === 'error' ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void update()}
            style={({ pressed }) => [
              styles.quietBlock,
              pressed && styles.pressedSoft,
            ]}
          >
            <Text style={styles.quietBtnText}>{t('retry')}</Text>
          </Pressable>
        ) : null}
      </>,
    );
  }

  if (board.state === 'off') {
    return shell(
      <>
        <Text style={styles.body}>{t('scope')}</Text>
        <Text style={styles.note}>{t('grading')}</Text>
        <Text style={styles.note}>{t('practice')}</Text>
        <Pressable
          testID="verified-xp-join-btn"
          accessibilityRole="button"
          onPress={() => void update(true)}
          style={({ pressed }) => [
            styles.ctaBlock,
            pressed && styles.ctaPressed,
          ]}
        >
          <Text style={styles.ctaText}>{t('on')}</Text>
        </Pressable>
      </>,
    );
  }

  const leave = (
    <Pressable
      testID="verified-xp-leave-btn"
      accessibilityRole="button"
      onPress={() => void update(false)}
      style={({ pressed }) => [
        styles.quietBlock,
        pressed && styles.pressedSoft,
      ]}
    >
      <Text style={styles.quietBtnText}>{t('off')}</Text>
    </Pressable>
  );

  if (board.state === 'withdraw') {
    return shell(
      <>
        <Text style={styles.body}>{t('withdrawn')}</Text>
        {leave}
      </>,
    );
  }

  const controls = (
    <>
      <Pressable
        testID="verified-xp-refresh-btn"
        accessibilityRole="button"
        onPress={() => void update()}
        style={({ pressed }) => [
          styles.quietBlock,
          pressed && styles.pressedSoft,
        ]}
      >
        <Text style={styles.quietBtnText}>{t('refresh')}</Text>
      </Pressable>
      {leave}
    </>
  );

  if (board.state === 'retry') {
    return shell(
      <>
        {selector}
        <Text accessibilityLiveRegion="polite" style={styles.body}>
          {t('withdrawn')}
        </Text>
        {controls}
      </>,
    );
  }

  if (board.state === 'alone') {
    return shell(
      <>
        {selector}
        <Text style={styles.note}>{t('alone')}</Text>
        {controls}
      </>,
    );
  }
  if (board.state !== 'pair') return null;

  const metric = streak ? 'verifiedLessonDays' : 'verifiedLessonXp';
  const rows = [board.self, board.peer].sort((a, b) => b[metric] - a[metric]);

  return shell(
    <>
      {selector}
      <View style={styles.toggleGrid}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: !streak }}
          onPress={() => setStreak(false)}
          style={({ pressed }) => [
            styles.toggleBtn,
            !streak ? styles.toggleCta : styles.toggleQuiet,
            pressed && (!streak ? styles.ctaPressed : styles.pressedSoft),
          ]}
        >
          <Text
            style={[
              styles.toggleText,
              !streak ? styles.toggleCtaText : styles.toggleQuietText,
            ]}
          >
            {t('xp')}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: streak }}
          onPress={() => setStreak(true)}
          style={({ pressed }) => [
            styles.toggleBtn,
            streak ? styles.toggleCta : styles.toggleQuiet,
            pressed && (streak ? styles.ctaPressed : styles.pressedSoft),
          ]}
        >
          <Text
            style={[
              styles.toggleText,
              streak ? styles.toggleCtaText : styles.toggleQuietText,
            ]}
          >
            {t('streak')}
          </Text>
        </Pressable>
      </View>
      <Text style={styles.note}>{t(streak ? 'practice' : 'grading')}</Text>
      <View accessibilityRole="list" style={styles.rows}>
        {rows.map((row, idx) => {
          const me = row === board.self;
          const value = row[metric];
          const unit = streak ? t(value === 1 ? 'day' : 'days') : 'XP';
          return (
            <View
              key={me ? 'self' : 'peer'}
              style={[
                styles.rankRow,
                idx === rows.length - 1 && styles.rankRowLast,
              ]}
            >
              <Text style={styles.rankText}>
                {`#${value === rows[0][metric] ? 1 : 2}`}
              </Text>
              <Text style={styles.rankName}>
                {`${row.name}${me ? ` (${t('me')})` : ''}`}
              </Text>
              <Text style={styles.rankValue}>{`${value} ${unit}`}</Text>
            </View>
          );
        })}
      </View>
      {controls}
    </>,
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
  header: {
    gap: 2,
  },
  eyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.3,
    color: theme.colors.accentText,
    includeFontPadding: false,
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
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19.5,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  selectorGroup: {
    gap: 4,
  },
  selectorBtn: {
    width: '100%',
    minHeight: 44,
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
  toggleGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  toggleBtn: {
    flex: 1,
    minHeight: 44,
    padding: 6,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleCta: {
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    marginBottom: 3,
  },
  toggleQuiet: {
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  toggleText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 17,
    textAlign: 'center',
    includeFontPadding: false,
  },
  toggleCtaText: {
    color: theme.colors.accentInk,
  },
  toggleQuietText: {
    color: theme.colors.ink,
  },
  rows: {
    gap: 0,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  rankRowLast: {
    borderBottomWidth: 0,
  },
  rankText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 14,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  rankName: {
    flex: 1,
    fontFamily: theme.fonts.body,
    fontSize: 14,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  rankValue: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 14,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  ctaBlock: {
    width: '100%',
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    paddingHorizontal: 18,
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
    fontSize: 17,
    lineHeight: 19.55,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  quietBlock: {
    width: '100%',
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 11,
    paddingVertical: 7,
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

export default ConnectedVerifiedXp;
