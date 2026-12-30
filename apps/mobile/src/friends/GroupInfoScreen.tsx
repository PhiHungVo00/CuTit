/**
 * Màn thông tin + quản lý nhóm toàn màn hình — khớp `apps/mfe-social/src/groups/GroupInfo.tsx`,
 * `MemberList.tsx` và `AddMembers.tsx`.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GatewayRequestError } from '@vietlearning/api-client';
import { CHAT_LIMITS, type Conversation } from '@vietlearning/contracts/api/chat-social';
import { socialFullMessages, socialGroupMessages } from '../i18n/social';
import { useUiLanguage } from '../i18n';
import { PrimaryButton, QuietButton, WebField } from '../more/WebControls';
import { theme } from '../theme';
import { social, useSocialAction } from './SocialRoutes';
import { ReportForm } from './ReportForm';

type GroupMember = Awaited<ReturnType<typeof social.listGroupMembers>>['members'][number];
type Role = 'owner' | 'admin' | 'member';

/** Ngưỡng tắt thông báo mặc định của nhóm lớn — khớp `BIG_GROUP_MUTED_FROM` trên web. */
export const BIG_GROUP_MUTED_FROM = 200;

const canRemove = (me: Role, target: Role) =>
  me === 'owner' ? target !== 'owner' : me === 'admin' ? target === 'member' : false;
const canChangeRole = (me: Role, target: Role) => me === 'owner' && target !== 'owner';

function GroupAction({ label, onPress, disabled }: { label: string; onPress(): void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled}
      style={({ pressed }) => [styles.action, (pressed || disabled) && styles.pressed]}>
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

export function GroupInfoScreen({
  conversation,
  renderFriendPicker,
  resolvePeerIds,
  onClose,
  onChanged,
  onLeft,
}: {
  conversation: Conversation;
  renderFriendPicker: (props: {
    picked: string[];
    setPicked: (items: string[]) => void;
    disabled: boolean;
  }) => ReactNode;
  resolvePeerIds: (friendships: string[], signal: AbortSignal, lang: 'vi' | 'en') => Promise<string[]>;
  onClose: () => void;
  onChanged: () => void;
  onLeft: () => void;
}) {
  const t = socialFullMessages.useT();
  const tg = socialGroupMessages.useT();
  const lang = useUiLanguage();
  const cid = conversation.id;
  const myRole: Role = conversation.myRole ?? 'member';
  const canManage = myRole === 'owner' || myRole === 'admin';
  const leaveNeedsHeir = myRole === 'owner';
  const big = (conversation.memberCount ?? 0) >= BIG_GROUP_MUTED_FROM;

  const [members, setMembers] = useState<GroupMember[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [membersStatus, setMembersStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busyMore, setBusyMore] = useState(false);

  const [title, setTitle] = useState(conversation.title ?? '');
  const [renaming, setRenaming] = useState(false);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [askingRemove, setAskingRemove] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [successor, setSuccessor] = useState<string>('');
  const [muted, setMuted] = useState(conversation.muted);

  const action = useSocialAction();

  const loadMembers = (after?: string) => {
    if (after) setBusyMore(true);
    else setMembersStatus('loading');
    void social.listGroupMembers(cid, after).then(
      res => {
        setMembers(current =>
          after
            ? [...current, ...res.members.filter(m => !current.some(old => old.id === m.id))]
            : res.members,
        );
        setCursor(res.nextCursor);
        setMembersStatus('ready');
        setBusyMore(false);
      },
      () => {
        if (!after) setMembersStatus('error');
        setBusyMore(false);
      },
    );
  };

  useEffect(() => {
    loadMembers();
  }, [cid]);

  const errorText = (err: unknown) => {
    if (err instanceof GatewayRequestError) {
      if (err.code === 'not_a_member') return t('chat.notMember');
      if (err.code === 'group_full') return tg('group.err.group_full');
    }
    return t('invite.err.other');
  };

  const heirs = members.filter(m => m.role !== 'owner');
  const trimmedTitle = title.trim();

  return (
    <View testID="group-info-screen" style={styles.screen}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.inner}>
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('back')}
              onPress={onClose}
              style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
            >
              <Text style={styles.actionText}>←</Text>
            </Pressable>
            <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>
              {conversation.title ?? t('list.group')}
            </Text>
          </View>

          {action.notice ? (
            <View accessibilityRole="alert" style={styles.errorBox}>
              <Text style={styles.errorText}>{action.notice}</Text>
            </View>
          ) : null}

          {canManage ? (
            <View>
              {renaming ? (
                <View style={styles.stack}>
                  <Text style={styles.label}>{tg('group.name')}</Text>
                  <WebField
                    accessibilityLabel={tg('group.name')}
                    value={title}
                    onChangeText={setTitle}
                    maxLength={CHAT_LIMITS.groupTitleMax}
                    editable={!action.busy}
                  />
                  <PrimaryButton
                    fullWidth
                    label={tg('group.saveName')}
                    disabled={action.busy || !trimmedTitle}
                    onPress={() =>
                      void action.run(
                        async signal => {
                          await social.setGroupTitle(cid, trimmedTitle, signal);
                          setRenaming(false);
                          onChanged();
                        },
                        errorText,
                      )
                    }
                  />
                  <QuietButton fullWidth label={t('safety.cancel')} onPress={() => setRenaming(false)} />
                </View>
              ) : (
                <GroupAction label={tg('group.rename')} onPress={() => setRenaming(true)} />
              )}
            </View>
          ) : null}

          <View>
            <Text style={styles.sectionTitle}>
              {t('group.memberCount', { n: conversation.memberCount ?? members.length })}
            </Text>

            {canManage ? (
              adding ? (
                <View style={styles.subPanel}>
                  <Text style={styles.note}>{tg('group.addNote')}</Text>
                  {renderFriendPicker({ picked, setPicked, disabled: action.busy })}
                  <PrimaryButton
                    fullWidth
                    label={tg('group.addConfirm')}
                    disabled={action.busy || picked.length === 0}
                    onPress={() =>
                      void action.run(
                        async signal => {
                          const ids = await resolvePeerIds(picked, signal, lang);
                          await social.addGroupMembers(cid, ids, signal);
                          setPicked([]);
                          setAdding(false);
                          loadMembers();
                          onChanged();
                        },
                        errorText,
                      )
                    }
                  />
                  <QuietButton fullWidth label={t('safety.cancel')} onPress={() => setAdding(false)} />
                </View>
              ) : (
                <GroupAction label={tg('group.add')} onPress={() => setAdding(true)} />
              )
            ) : null}

            {membersStatus === 'loading' ? (
              <Text style={styles.note}>{t('loading')}</Text>
            ) : membersStatus === 'error' ? (
              <View style={styles.stack}>
                <Text style={styles.errorText}>{t('failed')}</Text>
                <QuietButton fullWidth label={t('retry')} onPress={() => loadMembers()} />
              </View>
            ) : (
              <View style={styles.memberList}>
                {members.map(member => (
                  <View
                    key={member.id}
                    style={styles.memberRow}
                  >
                    <View style={styles.memberHead}>
                      <Text numberOfLines={1} style={styles.memberName}>
                        {member.displayName}
                      </Text>
                      <Text style={styles.memberRole}>
                        {tg(`group.role.${member.role}` as 'group.role.member')}
                      </Text>
                    </View>

                    {(canChangeRole(myRole, member.role) || canRemove(myRole, member.role)) &&
                    askingRemove !== member.id ? (
                      <View style={styles.chipRow}>
                        {canChangeRole(myRole, member.role) ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={tg(
                              member.role === 'admin' ? 'group.unmakeAdmin' : 'group.makeAdmin',
                              { name: member.displayName },
                            )}
                            disabled={action.busy}
                            onPress={() =>
                              void action.run(
                                async signal => {
                                  const nextRole = member.role === 'admin' ? 'member' : 'admin';
                                  await social.setGroupRole(cid, member.id, nextRole, signal);
                                  setMembers(cur =>
                                    cur.map(m => (m.id === member.id ? { ...m, role: nextRole } : m)),
                                  );
                                },
                                errorText,
                              )
                            }
                            style={styles.memberChip}
                          >
                            <Text style={styles.memberChipText}>
                              {member.role === 'admin' ? tg('group.role.member') : tg('group.role.admin')}
                            </Text>
                          </Pressable>
                        ) : null}
                        {canRemove(myRole, member.role) ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={tg('group.remove', { name: member.displayName })}
                            disabled={action.busy}
                            onPress={() => setAskingRemove(member.id)}
                            style={styles.memberChip}
                          >
                            <Text style={styles.memberChipText}>{tg('group.removeShort')}</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : null}

                    {askingRemove === member.id ? (
                      <View style={styles.subPanel}>
                        <Text style={styles.confirmText}>
                          {tg('group.removeAsk', { name: member.displayName })}
                        </Text>
                        <View style={styles.chipRow}>
                          <PrimaryButton
                            label={tg('group.removeYes')}
                            disabled={action.busy}
                            onPress={() =>
                              void action.run(
                                async signal => {
                                  await social.removeGroupMember(cid, member.id, signal);
                                  setMembers(cur => cur.filter(m => m.id !== member.id));
                                  if (successor === member.id) setSuccessor('');
                                  setAskingRemove(null);
                                  onChanged();
                                },
                                errorText,
                              )
                            }
                          />
                          <QuietButton label={t('safety.cancel')} onPress={() => setAskingRemove(null)} />
                        </View>
                      </View>
                    ) : null}
                  </View>
                ))}
                {cursor ? (
                  <QuietButton
                    fullWidth
                    label={tg('group.more')}
                    disabled={busyMore}
                    onPress={() => loadMembers(cursor)}
                  />
                ) : null}
              </View>
            )}
          </View>

          <View>
            {big && muted ? <Text style={styles.note}>{tg('group.mutedBig')}</Text> : null}
            <GroupAction
              label={tg(muted ? 'group.muteOff' : 'group.muteOn')}
              disabled={action.busy}
              onPress={() =>
                void action.run(
                  async signal => {
                    await social.muteConversation(
                      cid,
                      muted ? null : new Date(Date.now() + 100 * 365 * 24 * 3600 * 1000).toISOString(),
                      signal,
                    );
                    setMuted(m => !m);
                  },
                  errorText,
                )
              }
            />
          </View>

          <View>
            {leaving ? (
              <View style={styles.stack}>
                <Text style={styles.confirmText}>
                  {leaveNeedsHeir ? tg('group.successorAsk') : tg('group.leaveAsk')}
                </Text>
                {leaveNeedsHeir ? (
                  <View style={styles.stack}>
                    <Text style={styles.label}>{tg('group.successor')}</Text>
                    {heirs.map(m => (
                      <Pressable
                        key={m.id}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: successor === m.id }}
                        onPress={() => setSuccessor(m.id)}
                        style={[styles.heirRow, successor === m.id && styles.heirRowSelected]}
                      >
                        <Text style={styles.memberName}>{m.displayName}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                <PrimaryButton
                  fullWidth
                  label={tg('group.leaveYes')}
                  disabled={action.busy || (leaveNeedsHeir && !successor)}
                  onPress={() =>
                    void action.run(
                      async signal => {
                        await social.leaveGroup(cid, leaveNeedsHeir ? successor : undefined, signal);
                        onLeft();
                      },
                      errorText,
                    )
                  }
                />
                <QuietButton fullWidth label={t('safety.cancel')} onPress={() => setLeaving(false)} />
              </View>
            ) : (
              <GroupAction label={tg('group.leave')} onPress={() => setLeaving(true)} />
            )}
          </View>

          {reporting ? (
            <ReportForm
              target={{
                type: 'group',
                conversationId: cid,
                name: conversation.title ?? t('list.group'),
                members: members.map(m => ({ id: m.id, displayName: m.displayName })),
              }}
              onClose={() => setReporting(false)}
            />
          ) : (
            <GroupAction label={t('safety.reportGroup')} onPress={() => setReporting(true)} />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
    paddingBottom: 10,
    borderBottomWidth: 2,
    borderBottomColor: theme.colors.line,
    backgroundColor: theme.colors.canvas,
  },
  backButton: { minHeight: 42, justifyContent: 'center' },
  action: { minHeight: 28, justifyContent: 'center' },
  actionText: {
    fontFamily: theme.fonts.body, fontSize: 16, lineHeight: 24,
    includeFontPadding: false, color: theme.colors.ink,
  },
  pressed: { opacity: 0.85 },
  title: {
    flex: 1,
    minWidth: 0,
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 27,
    includeFontPadding: false,
    color: theme.colors.heading,
  },
  body: {
    paddingHorizontal: 16,
    paddingBottom: 32,
  },
  inner: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: 12,
  },
  stack: { gap: 10 },
  subPanel: {
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.surface2,
  },
  sectionTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    color: theme.colors.heading,
  },
  label: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    color: theme.colors.ink,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    color: theme.colors.inkMuted,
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
    color: theme.colors.dangerInk,
  },
  confirmText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.ink,
  },
  memberList: { gap: 0 },
  memberRow: { gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.colors.line },
  memberHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  memberName: {
    flex: 1,
    minWidth: 0,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 16,
    lineHeight: 24,
    includeFontPadding: false,
    color: theme.colors.ink,
  },
  memberRole: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    color: theme.colors.inkMuted,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  memberChip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.canvas,
  },
  memberChipText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.ink,
  },
  heirRow: {
    minHeight: 46,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  heirRowSelected: {
    borderColor: theme.colors.accentText,
    backgroundColor: theme.colors.surface2,
  },
});
