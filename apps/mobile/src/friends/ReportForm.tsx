/**
 * Biểu mẫu báo cáo dùng chung cho tin nhắn, hồ sơ (ảnh/tên/handle), nhóm chat và cuộc gọi.
 * Khớp `apps/mfe-social/src/privacy/BlockReport.tsx` (`ReportForm`).
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { GatewayRequestError } from '@vietlearning/api-client';
import {
  CHAT_LIMITS,
  REPORT_REASONS,
  type ProfileReportField,
  type ReportCreate,
} from '@vietlearning/contracts/api/chat-social';
import { socialFullMessages } from '../i18n/social';
import { PrimaryButton, QuietButton } from '../more/WebControls';
import { theme } from '../theme';
import { social, useSocialAction } from './SocialRoutes';

const PROFILE_FIELDS: ProfileReportField[] = ['photo', 'display_name', 'handle'];

export type ReportTarget =
  | { type: 'message'; conversationId: string; reportedUserId: string; messageId?: string; name: string }
  | { type: 'profile'; reportedUserId: string; conversationId?: string; name: string }
  | { type: 'group'; conversationId: string; name: string; members?: { id: string; displayName: string }[] }
  | { type: 'call'; callId: string; reportedUserId?: string; name: string };

function buildReportPayload(
  target: ReportTarget,
  reason: ReportCreate['reason'],
  note: string,
  profileField?: ProfileReportField,
  reportedUserId?: string,
): ReportCreate {
  const trimmed = note.trim();
  const extra = trimmed ? { note: trimmed } : {};
  if (target.type === 'profile') {
    return {
      targetType: 'profile',
      reportedUserId: target.reportedUserId,
      ...(profileField ? { targetField: profileField } : {}),
      ...(target.conversationId ? { conversationId: target.conversationId } : {}),
      reason,
      ...extra,
    };
  }
  if (target.type === 'group') {
    return {
      targetType: 'group',
      conversationId: target.conversationId,
      ...(reportedUserId ? { reportedUserId } : {}),
      reason,
      ...extra,
    };
  }
  if (target.type === 'call') {
    return {
      targetType: 'call',
      callId: target.callId,
      ...(target.reportedUserId ? { reportedUserId: target.reportedUserId } : {}),
      reason,
      ...extra,
    };
  }
  return {
    conversationId: target.conversationId,
    reportedUserId: target.reportedUserId,
    ...(target.messageId ? { messageId: target.messageId } : {}),
    reason,
    ...extra,
  };
}

function RadioRow({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.radioRow, pressed && styles.radioPressed]}
    >
      <View style={[styles.radioOuter, selected && styles.radioOuterActive]}>
        {selected ? <View style={styles.radioInner} /> : null}
      </View>
      <Text style={styles.radioLabel}>{label}</Text>
    </Pressable>
  );
}

export function ReportForm({
  target,
  onClose,
}: {
  target: ReportTarget;
  onClose: () => void;
}) {
  const t = socialFullMessages.useT();
  const [sent, setSent] = useState(false);
  const [reason, setReason] = useState<ReportCreate['reason'] | ''>('');
  const [profileField, setProfileField] = useState<ProfileReportField>('photo');
  const [reportedUserId, setReportedUserId] = useState('');
  const [note, setNote] = useState('');
  const action = useSocialAction();

  if (sent) {
    return (
      <View testID="report-form-sent" style={styles.card}>
        <View accessibilityLiveRegion="polite" style={styles.noticeBox}>
          <Text style={styles.noticeText}>{t('safety.sent')}</Text>
        </View>
        <QuietButton fullWidth label={t('back')} onPress={onClose} />
      </View>
    );
  }

  return (
    <View
      testID={`report-form-${target.type}`}
      accessibilityLabel={t('safety.reportTitle', { name: target.name })}
      style={styles.card}
    >
      {target.type === 'group' && target.members && target.members.length > 0 ? (
        <View style={styles.group}>
          <Text style={styles.legend}>{t('safety.reportWho')}</Text>
          <RadioRow
            testID="report-member-all"
            label={t('safety.wholeGroup')}
            selected={reportedUserId === ''}
            onPress={() => setReportedUserId('')}
          />
          {target.members.map(member => (
            <RadioRow
              key={member.id}
              testID={`report-member-${member.id}`}
              label={member.displayName}
              selected={reportedUserId === member.id}
              onPress={() => setReportedUserId(member.id)}
            />
          ))}
        </View>
      ) : null}

      {target.type === 'profile' ? (
        <View style={styles.group}>
          <Text style={styles.legend}>{t('safety.profileField')}</Text>
          {PROFILE_FIELDS.map(field => (
            <RadioRow
              key={field}
              testID={`report-field-${field}`}
              label={t(`safety.field.${field}` as 'safety.field.photo')}
              selected={profileField === field}
              onPress={() => setProfileField(field)}
            />
          ))}
        </View>
      ) : null}

      <View style={styles.group}>
        <Text style={styles.legend}>{t('safety.reportTitle', { name: target.name })}</Text>
        {REPORT_REASONS.map(r => (
          <RadioRow
            key={r}
            testID={`report-reason-${r}`}
            label={t(`safety.reason.${r}` as 'safety.reason.spam')}
            selected={reason === r}
            onPress={() => setReason(r)}
          />
        ))}
      </View>

      <View style={styles.group}>
        <Text style={styles.noteLabel}>{t('safety.note')}</Text>
        <TextInput
          testID="report-note"
          accessibilityLabel={t('safety.note')}
          style={styles.textarea}
          multiline
          textAlignVertical="top"
          maxLength={CHAT_LIMITS.reportNoteMax}
          value={note}
          onChangeText={setNote}
          editable={!action.busy}
        />
      </View>

      {action.notice ? (
        <View accessibilityRole="alert" style={styles.errorBox}>
          <Text style={styles.errorText}>{action.notice}</Text>
        </View>
      ) : null}

      <PrimaryButton
        fullWidth
        label={t('safety.send')}
        disabled={!reason || action.busy}
        onPress={() =>
          void action.run(
            async signal => {
              if (!reason) return;
              await social.report(
                buildReportPayload(
                  target,
                  reason,
                  note,
                  target.type === 'profile' ? profileField : undefined,
                  target.type === 'group' ? reportedUserId : undefined,
                ),
                signal,
              );
              setSent(true);
            },
            err => {
              if (err instanceof GatewayRequestError) {
                if (err.code === 'report_limit') return t('safety.limit');
                if (
                  target.type !== 'message' &&
                  !(target.type === 'group' && reportedUserId) &&
                  (err.code === 'invalid_request' || (err.status === 404 && !err.code))
                ) {
                  return t('safety.unsupported');
                }
              }
              return t('failed');
            },
          )
        }
      />

      <Pressable
        accessibilityRole="button"
        onPress={onClose}
        style={({ pressed }) => [styles.cancelBtn, pressed && styles.radioPressed]}
      >
        <Text style={styles.cancelText}>{t('safety.cancel')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 14,
    gap: 12,
  },
  group: { gap: 4 },
  legend: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.inkSoft,
    marginBottom: 2,
  },
  radioRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
    borderRadius: 10,
  },
  radioPressed: { backgroundColor: theme.colors.surface2 },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: theme.colors.inkMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterActive: {
    borderColor: theme.colors.accent,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: theme.colors.accent,
  },
  radioLabel: {
    flex: 1,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  noteLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 19,
    color: theme.colors.inkSoft,
  },
  textarea: {
    minHeight: 80,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.canvas,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    color: theme.colors.ink,
  },
  noticeBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.accentSoft,
  },
  noticeText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.accentText,
  },
  errorBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.dangerSoft,
    borderWidth: 1,
    borderColor: theme.colors.danger,
  },
  errorText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.dangerInk,
  },
  cancelBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.md,
  },
  cancelText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    color: theme.colors.inkSoft,
  },
});
