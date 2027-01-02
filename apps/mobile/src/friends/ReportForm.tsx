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
import { useRevealFocusedInput } from '../ui/AppKeyboardAvoidingView';
import { CuIcon } from '../ui/CuIcon';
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
  const [memberPickerOpen, setMemberPickerOpen] = useState(false);
  const [note, setNote] = useState('');
  const [noteFocused, setNoteFocused] = useState(false);
  const revealFocusedInput = useRevealFocusedInput();
  const action = useSocialAction();
  const dropCard = target.type === 'group';
  const groupMembers = target.type === 'group' ? target.members ?? [] : [];
  const selectedMember = groupMembers.find(member => member.id === reportedUserId)?.displayName ?? t('safety.wholeGroup');

  const disabled = !reason || action.busy;
  const submit = () => {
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
    );
  };

  if (sent) {
    return (
      <View testID="report-form-sent" style={[styles.card, dropCard && styles.flat]}>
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
      style={[styles.card, dropCard && styles.flat]}
    >
      {groupMembers.length > 0 && (
        <View style={styles.group}>
          <Text style={styles.legend}>{t('safety.reportWho')}</Text>
          <Pressable
            testID="report-member-picker"
            accessibilityRole="combobox"
            accessibilityLabel={t('safety.reportWho')}
            accessibilityValue={{ text: selectedMember }}
            accessibilityState={{ expanded: memberPickerOpen }}
            onPress={() => setMemberPickerOpen(open => !open)}
            style={styles.memberPicker}
          >
            <Text numberOfLines={1} style={styles.memberText}>{selectedMember}</Text>
            <CuIcon id="chevron-down" size={16} color={theme.colors.inkSoft} />
          </Pressable>
          {memberPickerOpen && (
            <View style={styles.memberOptions}>
              {[{ id: '', displayName: t('safety.wholeGroup') }, ...groupMembers].map(member => (
                <RadioRow
                  key={member.id}
                  testID={member.id ? `report-member-${member.id}` : 'report-member-all'}
                  label={member.displayName}
                  selected={reportedUserId === member.id}
                  onPress={() => {
                    setReportedUserId(member.id);
                    setMemberPickerOpen(false);
                  }}
                />
              ))}
            </View>
          )}
        </View>
      )}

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

      <>
        <Text style={styles.noteLabel}>{t('safety.note')}</Text>
        <TextInput
          testID="report-note"
          accessibilityLabel={t('safety.note')}
          style={[styles.textarea, dropCard && styles.flatField, noteFocused && styles.textareaFocused]}
          multiline
          textAlignVertical="top"
          maxLength={CHAT_LIMITS.reportNoteMax}
          value={note}
          onChangeText={setNote}
          onFocus={() => {
            setNoteFocused(true);
            revealFocusedInput();
          }}
          onBlur={() => setNoteFocused(false)}
          editable={!action.busy}
        />
      </>

      {action.notice ? (
        <View accessibilityRole="alert" style={styles.errorBox}>
          <Text style={styles.errorText}>{action.notice}</Text>
        </View>
      ) : null}

      {dropCard ? (
        <Pressable
          accessibilityRole="button"
          disabled={disabled}
          onPress={submit}
          style={[styles.flatSubmit, disabled && styles.flatSubmitDisabled]}
        >
          <Text style={styles.flatSubmitText}>{t('safety.send')}</Text>
        </Pressable>
      ) : (
        <PrimaryButton fullWidth label={t('safety.send')} disabled={disabled} onPress={submit} />
      )}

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
    padding: 13,
    gap: 10,
  },
  flat: { padding: 0, borderWidth: 0, backgroundColor: 'transparent' },
  flatField: {
    borderWidth: 1,
    borderColor: '#767676',
    borderRadius: 4,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 8,
  },
  flatSubmit: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#767676',
    borderRadius: 4,
    backgroundColor: '#efefef',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flatSubmitDisabled: { opacity: 0.5 },
  flatSubmitText: { fontFamily: theme.fonts.body, fontSize: 16, lineHeight: 24, color: theme.colors.ink },
  group: { gap: 2 },
  memberPicker: { minHeight: 28, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', gap: 8 },
  memberText: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 15, lineHeight: 23, color: theme.colors.inkSoft },
  memberOptions: { borderWidth: 1, borderRadius: 12, borderColor: theme.colors.line, paddingHorizontal: 8, backgroundColor: theme.colors.surface },
  legend: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 23,
    includeFontPadding: false,
    color: theme.colors.inkSoft,
  },
  radioRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 10,
  },
  radioPressed: { backgroundColor: theme.colors.surface2 },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#767676',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterActive: {
    borderColor: '#0075ff',
  },
  radioInner: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#0075ff',
  },
  radioLabel: {
    flex: 1,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 23,
    includeFontPadding: false,
    color: theme.colors.ink,
  },
  noteLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    includeFontPadding: false,
    color: theme.colors.inkSoft,
  },
  textarea: {
    minHeight: 64,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: theme.fonts.body,
    fontSize: 16,
    lineHeight: 24,
    includeFontPadding: false,
    color: theme.colors.ink,
  },
  textareaFocused: { borderWidth: 2, borderColor: theme.colors.accentText },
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
    fontFamily: theme.fonts.body,
    fontSize: 15,
    color: theme.colors.inkSoft,
  },
});
