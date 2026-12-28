/**
 * Thẻ nhiệm vụ tuần chung của một cặp bạn — khớp `Quest` trong
 * `apps/mfe-learner/src/friends/FriendsPanel.tsx` và `.friend-list` trong `cu-social.css`.
 */
import { useReduceMotion } from '../more/deviceSettings';
import { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { QUEST_GOAL_OPTIONS, type FriendQuest } from '@vietlearning/contracts/api';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';
import { BusyLabel } from './FriendParts';
import { FriendAvatar } from './FriendAvatar';
import { friendsMessages } from '../i18n/social';

interface QuestMember {
  me: boolean;
  displayName: string;
  minutes: number;
}

export interface QuestCardProps {
  friend: FriendQuest;
  busy: boolean;
  pending: 'goal' | 'remove' | null;
  messagingEnabled: boolean;
  onGoal: (goalMinutes: number) => void;
  onRemove: () => void;
  onMessage?: (friendshipId: string) => void;
}

export function QuestCard({
  friend,
  busy,
  pending,
  messagingEnabled,
  onGoal,
  onRemove,
  onMessage,
}: QuestCardProps) {
  const t = friendsMessages.useT();
  const reduceMotion = useReduceMotion();
  const [confirm, setConfirm] = useState(false);
  const [goalPickerOpen, setGoalPickerOpen] = useState(false);
  const q = friend.quest;
  const pct = Math.min(100, Math.round((q.totalMinutes / q.goalMinutes) * 100));
  const members: readonly QuestMember[] = q.members;

  return (
    <View
      style={styles.card}
      accessibilityLabel={t('questTitle', { name: friend.displayName })}
    >
      <View style={styles.eyebrowRow}>
        <CuIcon id="people" size={16} />
        <Text style={styles.eyebrowText}>
          {t('friendEyebrow').toUpperCase()}
        </Text>
      </View>

      <View style={styles.row}>
        <View style={styles.profileMeta}>
          <FriendAvatar kind="friend" id={friend.id} name={friend.displayName} />
          <View style={styles.metaText}>
            <Text style={styles.questHeading}>
              {t('questTitle', { name: friend.displayName })}
            </Text>
            <Text style={styles.rowDesc}>
              {t('questWe', { total: q.totalMinutes, goal: q.goalMinutes })}
            </Text>
          </View>
        </View>
        {messagingEnabled ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('messageFriend', { name: friend.displayName })}
            onPress={() => onMessage?.(friend.id)}
            style={({ pressed }) => [styles.quietBtn, pressed && styles.pressedSoft]}
          >
            <Text style={styles.quietBtnText}>{t('messageShort')}</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Một thanh "chúng ta" — không tách màu theo người để không so sánh ai hơn ai */}
      <View
        style={styles.qbar}
        accessibilityRole="progressbar"
        accessibilityLabel={t('questWe', { total: q.totalMinutes, goal: q.goalMinutes })}
        accessibilityValue={{ min: 0, max: q.goalMinutes, now: q.totalMinutes }}
      >
        <View style={[styles.qbarFill, { width: `${pct}%` }]} />
      </View>

      <View style={styles.questDetail}>
        <Text style={styles.detailText}>
          {q.completed
            ? t('questDone')
            : t('questLeft', { n: q.goalMinutes - q.totalMinutes })}
        </Text>
        {q.streakWeeks > 0 ? (
          <Text style={styles.detailText}>
            {t('streak', { n: q.streakWeeks })}
          </Text>
        ) : null}
        <View style={styles.membersList}>
          {members.map(m => (
            <Text key={m.me ? 'me' : 'friend'} style={styles.detailText}>
              {`${m.me ? t('you') : m.displayName}: ${t('mins', { n: m.minutes })}`}
            </Text>
          ))}
        </View>
      </View>

      <View style={styles.goalRow}>
        <Text style={styles.lbl}>{t('goalLabel')}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('goalLabel')}: ${t('goalOpt', { n: q.goalMinutes })}`}
          accessibilityState={{ disabled: busy, busy: pending === 'goal' }}
          disabled={busy}
          onPress={() => setGoalPickerOpen(true)}
          style={({ pressed }) => [
            styles.goalField,
            busy && styles.goalFieldDisabled,
            pressed && !busy && styles.pressedSoft,
          ]}
        >
          <Text style={styles.goalFieldText}>
            {t('goalOpt', { n: q.goalMinutes })}
          </Text>
          <CuIcon id="chevron-down" size={16} color={theme.colors.inkMuted} />
        </Pressable>
      </View>

      {pending === 'goal' ? (
        <View style={styles.statusRow} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={theme.colors.accentText} />
          <Text style={styles.note}>{t('working')}</Text>
        </View>
      ) : null}

      {confirm ? (
        <View style={styles.stack}>
          <Text style={styles.confirmText}>
            {t('removeConfirm', { name: friend.displayName })}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            accessibilityState={{ disabled: busy }}
            onPress={onRemove}
            style={({ pressed }) => [
              styles.ctaBlock,
              busy && styles.ctaDisabled,
              pressed && !busy && styles.ctaPressed,
            ]}
          >
            <BusyLabel
              busy={pending === 'remove'}
              label={t('removeYes')}
              busyLabel={t('working')}
              color={busy ? theme.colors.inkMuted : theme.colors.accentInk}
              textStyle={[styles.ctaText, busy && styles.ctaTextDisabled]}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            accessibilityState={{ disabled: busy }}
            onPress={() => setConfirm(false)}
            style={({ pressed }) => [
              styles.quietBlock,
              pressed && !busy && styles.pressedSoft,
            ]}
          >
            <Text style={styles.quietBtnText}>{t('cancel')}</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          accessibilityState={{ disabled: busy }}
          onPress={() => setConfirm(true)}
          style={({ pressed }) => [
            styles.quietBlock,
            pressed && !busy && styles.pressedSoft,
          ]}
        >
          <Text style={styles.quietBtnText}>{t('remove')}</Text>
        </Pressable>
      )}

      <Modal
        visible={goalPickerOpen}
        transparent
        animationType={reduceMotion ? 'none' : 'fade'}
        onRequestClose={() => setGoalPickerOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setGoalPickerOpen(false)}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t('goalLabel')}</Text>
            {(QUEST_GOAL_OPTIONS as readonly number[]).map(n => {
              const selected = n === q.goalMinutes;
              return (
                <Pressable
                  key={n}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setGoalPickerOpen(false);
                    if (n !== q.goalMinutes) onGoal(n);
                  }}
                  style={({ pressed }) => [
                    styles.modalOption,
                    selected && styles.modalOptionSelected,
                    pressed && styles.pressedSoft,
                  ]}
                >
                  <Text
                    style={[
                      styles.modalOptionText,
                      selected && styles.modalOptionTextSelected,
                    ]}
                  >
                    {t('goalOpt', { n })}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable
              accessibilityRole="button"
              onPress={() => setGoalPickerOpen(false)}
              style={({ pressed }) => [styles.quietBlock, pressed && styles.pressedSoft]}
            >
              <Text style={styles.quietBtnText}>{t('cancel')}</Text>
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
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  eyebrowText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.3,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 7,
    paddingVertical: 4,
  },
  profileMeta: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  metaText: {
    flex: 1,
    minWidth: 0,
  },
  questHeading: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 19.55,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  rowDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19.5,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  qbar: {
    height: 12,
    borderRadius: 8,
    backgroundColor: theme.colors.line,
    overflow: 'hidden',
  },
  qbarFill: {
    height: '100%',
    borderRadius: 8,
    backgroundColor: theme.colors.accent,
  },
  questDetail: {
    gap: 6,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 12,
    backgroundColor: theme.colors.canvas,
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
  membersList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 16,
    rowGap: 2,
  },
  goalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  lbl: {
    flexShrink: 1,
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  goalField: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  goalFieldDisabled: {
    opacity: 0.6,
  },
  goalFieldText: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19.5,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  stack: {
    gap: 10,
  },
  confirmText: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 23,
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
  quietBtn: {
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
