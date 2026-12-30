/**
 * Thử thách từ vựng 1-1 giữa hai bạn — chuyển từ
 * `apps/mfe-learner/src/friends/ChallengePanel.tsx`.
 * Không lưu ở máy. Lựa chọn chỉ rời trang khi người chơi bấm nộp bài.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { request } from '@vietlearning/api-client';
import type { FriendQuest } from '@vietlearning/contracts/api';
import {
  CHALLENGE_LENGTH,
  FriendChallengeSchema,
  FriendChallengesSchema,
  type FriendChallenge,
  type FriendChallengeAction,
} from '@vietlearning/contracts/api/friend-challenge';
import { useReduceMotion } from '../more/deviceSettings';
import { challengeMessages } from '../i18n/social';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';
import { ActivityHeading } from './ActivityHeading';
import { VocabularyQuiz } from './VocabularyQuiz';

const cutitHappy = require('../assets/cutit/cutit-an-mung.webp');
const cutitCoach = require('../assets/cutit/cutit-dong-vien.webp');

type Friend = Pick<FriendQuest, 'id' | 'displayName'>;
type ErrorKey = 'failed' | 'changed' | 'content' | 'unavailable' | 'limited';
const endpoint = '/v1/friend-challenges';

export interface ChallengePanelProps {
  friends: Friend[];
}

export function ChallengePanel({ friends }: ChallengePanelProps) {
  const t = challengeMessages.useT();
  const lang = useUiLanguage();
  const reduceMotion = useReduceMotion();
  const [rounds, setRounds] = useState<FriendChallenge[] | null>(null);
  const [selected, setSelected] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmLeaving, setConfirmLeaving] = useState('');
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const invalidated = useRef(false);
  const [verified, setVerified] = useState(false);
  const verifiedRef = useRef(false);
  const active = friends.find(f => f.id === selected) ?? friends[0];
  const activeIdRef = useRef(active?.id ?? '');
  activeIdRef.current = active?.id ?? '';
  verifiedRef.current = verified;
  const current = rounds?.find(r => r.friendshipId === active?.id);

  const run = useCallback(async (body?: FriendChallengeAction) => {
    if (pending.current || AppState.currentState !== 'active') return;
    const friendId = activeIdRef.current;
    if (body && !friendId) return;
    invalidated.current = false;
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError(null);
    try {
      if (!body) {
        const { rounds: fresh } = await request(endpoint, {
          schema: FriendChallengesSchema,
          signal,
        });
        if (signal.aborted || invalidated.current) return;
        setHidden(false);
        setVerified(true);
        setRounds(fresh);
        setSelected(
          id =>
            id ||
            (fresh.find(r => r.state === 'incoming') ?? fresh[0])
              ?.friendshipId ||
            '',
        );
      } else {
        const next = await request(`${endpoint}/${friendId}`, {
          schema: FriendChallengeSchema,
          body,
          signal,
        });
        if (signal.aborted || invalidated.current) return;
        if (!verifiedRef.current && next.state === 'result') {
          invalidated.current = true;
          return;
        }
        setSelected(friendId);
        setRounds(rows => [
          next,
          ...(rows ?? []).filter(row => row.friendshipId !== next.friendshipId),
        ]);
      }
    } catch (e) {
      if (signal.aborted || invalidated.current) return;
      setVerified(false);
      const { status, code } = (e ?? {}) as { status?: number; code?: string };
      if (
        status === 401 ||
        status === 403 ||
        (!body && (status === 404 || status === 409))
      ) {
        setHidden(true);
        setRounds(null);
      } else if (
        status === 404 ||
        (status === 409 && code !== 'challenge_content_unavailable')
      ) {
        setRounds(null);
        setError(status === 404 ? 'unavailable' : 'changed');
      } else {
        setError(
          code === 'challenge_content_unavailable'
            ? 'content'
            : status === 429
              ? 'limited'
              : 'failed',
        );
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        // Chỉ xác minh lại bằng GET, không phát lại lệnh nhận lời hoặc nộp bài.
        if (invalidated.current && AppState.currentState === 'active') {
          void run();
        } else {
          setBusy(false);
        }
      }
    }
  }, []);

  useEffect(() => {
    let suspended = AppState.currentState !== 'active';
    const appSub = AppState.addEventListener('change', state => {
      const paused = state !== 'active';
      if (paused === suspended) return;
      suspended = paused;
      if (paused) {
        setVerified(false);
        if (pending.current) invalidated.current = true;
      } else if (!pending.current) {
        void run();
      }
    });
    if (!suspended) void run();
    return () => {
      appSub.remove();
      pending.current?.abort();
      pending.current = null;
    };
  }, [run]);

  useEffect(() => {
    // Không hỏi liên tục khi không có vòng, đã đóng, bị từ chối hoặc mất mạng.
    if (error || hidden || !rounds?.some(row => row.state !== 'closed')) return;
    const timer = setInterval(() => {
      if (!pending.current && AppState.currentState === 'active') {
        void run();
      }
    }, 30_000);
    return () => clearInterval(timer);
  }, [rounds, error, hidden, run]);

  if (hidden || !active) return null;
  const name = active.displayName;
  const playing = current?.state === 'play';
  const friendLabel = (f: Friend) =>
    rounds?.some(r => r.friendshipId === f.id && r.state === 'incoming')
      ? t('invitation', { name: f.displayName })
      : f.displayName;

  return (
    <View
      style={styles.card}
      accessibilityLabel={t('title')}
      accessibilityState={{ busy }}
    >
      {playing ? (
        <Text style={styles.eyebrow}>
          {t('playing', { name }).toUpperCase()}
        </Text>
      ) : (
        <>
          <ActivityHeading title={t('title')} />
          <Text style={styles.note}>{t('rules')}</Text>
        </>
      )}

      {rounds ? (
        <>
          {!playing || friends.length > 1 ? (
            <View style={styles.fieldGroup}>
              <Text style={styles.lbl}>{t('friend')}</Text>
              <Pressable
                testID="challenge-friend-picker"
                accessibilityRole="button"
                accessibilityLabel={`${t('friend')}: ${friendLabel(active)}`}
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={() => setPickerOpen(true)}
                style={({ pressed }) => [
                  styles.field,
                  busy && styles.disabled,
                  pressed && !busy && styles.pressedSoft,
                ]}
              >
                <Text style={styles.fieldText} numberOfLines={1}>
                  {friendLabel(active)}
                </Text>
                <CuIcon
                  id="chevron-down"
                  size={16}
                  color={theme.colors.inkMuted}
                />
              </Pressable>
            </View>
          ) : null}

          {!current ? (
            <Pressable
              testID="challenge-invite-btn"
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={() => void run({ action: 'invite' })}
              style={({ pressed }) => [
                styles.ctaBlock,
                busy && styles.ctaDisabled,
                pressed && !busy && styles.ctaPressed,
              ]}
            >
              <Text style={[styles.ctaText, busy && styles.ctaTextDisabled]}>
                {t('invite')}
              </Text>
            </Pressable>
          ) : null}

          {current && (current.state !== 'result' || verified) ? (
            <>
              {current.state === 'play' ? (
                <VocabularyQuiz
                  key={current.roundId}
                  round={current}
                  busy={busy}
                  submit={answers =>
                    void run({
                      action: 'submit',
                      roundId: current.roundId,
                      answers,
                    })
                  }
                />
              ) : current.state === 'result' ? (
                <View accessibilityLiveRegion="polite" testID="challenge-result" style={[styles.detail, styles.resultBox]}>
                  <View style={styles.resultCopy}>
                    <Text accessibilityRole="header" style={styles.resultTitle}>
                      {t(
                        current.mine === current.theirs
                          ? 'draw'
                          : current.mine > current.theirs
                            ? 'win'
                            : 'lose',
                        { name },
                      )}
                    </Text>
                    <Text style={styles.resultText}>
                      {t('result', {
                        name,
                        mine: current.mine,
                        theirs: current.theirs,
                        n: CHALLENGE_LENGTH,
                      })}
                    </Text>
                  </View>
                  <Image
                    source={current.mine < current.theirs ? cutitCoach : cutitHappy}
                    style={styles.resultMascot}
                    resizeMode="contain"
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                  />
                </View>
              ) : (
                <View style={styles.detail}>
                  <Text accessibilityLiveRegion="polite" style={styles.detailText}>
                    {t(current.state, { name })}
                  </Text>
                </View>
              )}

              {current.state === 'incoming' ? (
                <Pressable
                  testID="challenge-accept-btn"
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy }}
                  disabled={busy}
                  onPress={() =>
                    void run({ action: 'accept', roundId: current.roundId })
                  }
                  style={({ pressed }) => [
                    styles.ctaBlock,
                    busy && styles.ctaDisabled,
                    pressed && !busy && styles.ctaPressed,
                  ]}
                >
                  <Text style={[styles.ctaText, busy && styles.ctaTextDisabled]}>
                    {t('accept')}
                  </Text>
                </Pressable>
              ) : null}

              {current.state !== 'closed' && current.state !== 'result' ? (
                confirmLeaving === current.roundId ? (
                  <>
                    <Pressable
                      testID="challenge-keep-btn"
                      accessibilityRole="button"
                      accessibilityState={{ disabled: busy }}
                      disabled={busy}
                      onPress={() => setConfirmLeaving('')}
                      style={({ pressed }) => [
                        styles.quietBlock,
                        busy && styles.disabled,
                        pressed && !busy && styles.pressedSoft,
                      ]}
                    >
                      <Text style={styles.quietBtnText}>{t('keep')}</Text>
                    </Pressable>
                    <Pressable
                      testID="challenge-confirm-leave-btn"
                      accessibilityRole="button"
                      accessibilityState={{ disabled: busy }}
                      disabled={busy}
                      onPress={() =>
                        void run({
                          action: 'decline',
                          roundId: current.roundId,
                        })
                      }
                      style={({ pressed }) => [
                        styles.quietBlock,
                        busy && styles.disabled,
                        pressed && !busy && styles.pressedSoft,
                      ]}
                    >
                      <Text style={styles.quietBtnText}>{t('confirm')}</Text>
                    </Pressable>
                  </>
                ) : (
                  <Pressable
                    testID="challenge-leave-btn"
                    accessibilityRole="button"
                    accessibilityState={{ disabled: busy }}
                    disabled={busy}
                    onPress={() =>
                      current.state === 'play' || current.state === 'waiting'
                        ? setConfirmLeaving(current.roundId)
                        : void run({
                            action: 'decline',
                            roundId: current.roundId,
                          })
                    }
                    style={({ pressed }) => [
                      styles.quietBlock,
                      busy && styles.disabled,
                      pressed && !busy && styles.pressedSoft,
                    ]}
                  >
                    <Text style={styles.quietBtnText}>
                      {t(
                        current.state === 'outgoing'
                          ? 'cancel'
                          : current.state === 'incoming'
                            ? 'decline'
                            : 'leave',
                      )}
                    </Text>
                  </Pressable>
                )
              ) : null}

              <Text style={styles.note}>
                {t('expires', {
                  time: new Date(current.expiresAt).toLocaleString(
                    lang === 'vi' ? 'vi-VN' : 'en-GB',
                    { dateStyle: 'short', timeStyle: 'short' },
                  ),
                })}
              </Text>
            </>
          ) : null}
        </>
      ) : null}

      {error ? (
        <View accessibilityRole="alert" style={styles.errorBox}>
          <Text style={styles.errorText}>{t(error)}</Text>
        </View>
      ) : null}

      {!playing || error ? (
        <Pressable
          testID="challenge-refresh-btn"
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={() => void run()}
          style={({ pressed }) => [
            styles.quietBlock,
            busy && styles.disabled,
            pressed && !busy && styles.pressedSoft,
          ]}
        >
          <Text style={styles.quietBtnText}>
            {t(busy ? 'loading' : 'refresh')}
          </Text>
        </Pressable>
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
            <Text style={styles.modalTitle}>{t('friend')}</Text>
            {friends.map(f => {
              const isSelected = f.id === active.id;
              return (
                <Pressable
                  key={f.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => {
                    setPickerOpen(false);
                    setSelected(f.id);
                    setError(null);
                    setConfirmLeaving('');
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
                    {friendLabel(f)}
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
              <Text style={styles.quietBtnText}>{t('keep')}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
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
  eyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.3,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19.5,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  lbl: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  fieldGroup: {
    gap: 6,
  },
  field: {
    width: '100%',
    minHeight: 48,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  fieldText: {
    flex: 1,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  // Khớp `.quest-detail`.
  detail: {
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 12,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  detailText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  resultBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 5,
    backgroundColor: theme.colors.surface2,
  },
  resultCopy: {
    flex: 1,
    gap: 6,
  },
  resultText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  resultMascot: {
    width: 68,
    height: 68,
  },
  resultTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 21,
    lineHeight: 25,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  errorBox: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.dangerInk,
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
  ctaDisabled: {
    backgroundColor: theme.colors.line,
    borderColor: theme.colors.line,
    boxShadow: 'none',
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 19.55,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  ctaTextDisabled: {
    color: theme.colors.inkMuted,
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
  disabled: {
    opacity: 0.6,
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

export default ChallengePanel;
