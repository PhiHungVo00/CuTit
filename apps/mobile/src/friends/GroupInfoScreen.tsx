/**
 * Màn thông tin + quản lý nhóm kiểu Messenger — giữ chất Cu Tít sáng, một cột tối đa 560px.
 * Khớp `apps/mfe-social/src/groups/GroupInfo.tsx`, `MemberList.tsx` và `AddMembers.tsx`.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GatewayRequestError } from '@vietlearning/api-client';
import { CHAT_LIMITS, type Conversation } from '@vietlearning/contracts/api/chat-social';
import { socialFullMessages, socialGroupMessages } from '../i18n/social';
import { useUiLanguage } from '../i18n';
import { PrimaryButton, QuietButton, WebField } from '../more/WebControls';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';
import { GroupIcon, GroupSheet, type GroupIconName } from './GroupSheet';
import { social, useSocialAction } from './SocialRoutes';
import { ReportForm } from './ReportForm';

type GroupMember = Awaited<ReturnType<typeof social.listGroupMembers>>['members'][number];
type Role = 'owner' | 'admin' | 'member';
type Sheet =
  | null
  | { kind: 'add' }
  | { kind: 'rename' }
  | { kind: 'member'; memberId: string }
  | { kind: 'report' }
  | { kind: 'leave' };

/** Ảnh mặc định nhóm giống `CU_CAST.wave` trên web. */
const cutitWave = require('../assets/cutit/cutit-chao.webp');

/** Ngưỡng tắt thông báo mặc định của nhóm lớn — khớp `BIG_GROUP_MUTED_FROM` trên web. */
export const BIG_GROUP_MUTED_FROM = 200;

const canRemove = (me: Role, target: Role) =>
  me === 'owner' ? target !== 'owner' : me === 'admin' ? target === 'member' : false;
const canChangeRole = (me: Role, target: Role) => me === 'owner' && target !== 'owner';

const initialOf = (name: string) => Array.from(name.trim())[0]?.toUpperCase() || '?';

function QuickAction({
  testID,
  icon,
  label,
  active = false,
  disabled = false,
  onPress,
}: {
  testID?: string;
  icon: GroupIconName;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.quickItem,
        disabled && styles.dimmed,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <View style={[styles.quickCircle, active && styles.quickCircleActive]} accessible={false}>
        <GroupIcon
          name={icon}
          size={21}
          color={active ? theme.colors.accentText : theme.colors.ink}
        />
      </View>
      <Text style={[styles.quickLabel, active && styles.quickLabelActive]}>{label}</Text>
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

  const [members, setMembers] = useState<GroupMember[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [membersStatus, setMembersStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busyMore, setBusyMore] = useState(false);

  // Giữ bản sao cục bộ để tên và số thành viên cập nhật ngay sau khi đổi/thêm/xóa.
  const [groupTitle, setGroupTitle] = useState(conversation.title ?? '');
  const [memberCount, setMemberCount] = useState<number | undefined>(conversation.memberCount);
  const [muted, setMuted] = useState(conversation.muted);

  const [sheet, setSheet] = useState<Sheet>(null);
  const [titleInput, setTitleInput] = useState(conversation.title ?? '');
  const [picked, setPicked] = useState<string[]>([]);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [successor, setSuccessor] = useState('');
  const [errorScope, setErrorScope] = useState<'page' | 'sheet' | null>('page');

  const action = useSocialAction();

  useEffect(() => {
    setGroupTitle(conversation.title ?? '');
  }, [cid, conversation.title]);

  useEffect(() => {
    setMemberCount(conversation.memberCount);
  }, [cid, conversation.memberCount]);

  useEffect(() => {
    setMuted(conversation.muted);
  }, [cid, conversation.muted]);

  const loadMembers = (after?: string, syncCount = false) => {
    if (after) setBusyMore(true);
    else setMembersStatus('loading');
    void social.listGroupMembers(cid, after).then(
      res => {
        setMembers(current =>
          after
            ? [...current, ...res.members.filter(m => !current.some(old => old.id === m.id))]
            : res.members,
        );
        if (syncCount && !after && !res.nextCursor) {
          setMemberCount(res.members.length);
        }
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
    setSheet(null);
    setConfirmRemove(false);
    setPicked([]);
    setSuccessor('');
    setErrorScope('page');
    loadMembers();
  }, [cid]);

  const activeMember =
    sheet?.kind === 'member' ? members.find(m => m.id === sheet.memberId) ?? null : null;

  useEffect(() => {
    if (sheet?.kind === 'member' && !activeMember) {
      setSheet(null);
      setConfirmRemove(false);
    }
  }, [sheet, activeMember]);

  const errorText = (err: unknown) => {
    if (err instanceof GatewayRequestError) {
      if (err.code === 'not_a_member') return t('chat.notMember');
      if (err.code === 'group_full') return tg('group.err.group_full');
    }
    return t('invite.err.other');
  };

  const openSheet = (next: Exclude<Sheet, null>) => {
    setErrorScope(null);
    setConfirmRemove(false);
    if (next.kind === 'rename') setTitleInput(groupTitle);
    if (next.kind === 'add') setPicked([]);
    setSheet(next);
  };

  const closeSheet = () => {
    setSheet(null);
    setConfirmRemove(false);
    setErrorScope(null);
  };

  const runOnPage = (fn: (signal: AbortSignal) => Promise<string | void>) => {
    setErrorScope('page');
    return action.run(fn, errorText);
  };

  const runInSheet = (fn: (signal: AbortSignal) => Promise<string | void>) => {
    setErrorScope('sheet');
    return action.run(fn, errorText);
  };

  const displayTitle = groupTitle.trim() || t('list.group');
  const totalMembers = memberCount ?? members.length;
  const big = totalMembers >= BIG_GROUP_MUTED_FROM;
  const heirs = members.filter(m => m.role !== 'owner');
  const trimmedTitle = titleInput.trim();
  const pageNotice = !sheet && errorScope === 'page' ? action.notice : '';
  const sheetNotice = sheet && errorScope === 'sheet' ? action.notice : '';

  return (
    <View testID="group-info-screen" style={styles.screen}>
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('back')}
          onPress={onClose}
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
        >
          <CuIcon id="back" size={20} color={theme.colors.ink} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.inner}>
          <View style={styles.identity}>
            <View style={styles.heroAvatar} accessible={false}>
              <Image
                source={cutitWave}
                style={styles.heroAvatarImage}
                resizeMode="contain"
                accessible={false}
                accessibilityIgnoresInvertColors
              />
            </View>
            <Text testID="group-info-title" accessibilityRole="header" style={styles.groupName}>
              {displayTitle}
            </Text>
            <Text testID="group-info-count" style={styles.groupCount}>
              {t('group.memberCount', { n: totalMembers })}
            </Text>
          </View>

          <View style={styles.quickRow}>
            {canManage ? (
              <QuickAction
                testID="group-action-add"
                icon="userPlus"
                label={tg('group.add')}
                onPress={() => openSheet({ kind: 'add' })}
              />
            ) : null}
            {canManage ? (
              <QuickAction
                testID="group-action-rename"
                icon="pencil"
                label={tg('group.rename')}
                onPress={() => openSheet({ kind: 'rename' })}
              />
            ) : null}
            <QuickAction
              testID="group-action-mute"
              icon={muted ? 'bell' : 'bellOff'}
              label={tg(muted ? 'group.muteOff' : 'group.muteOn')}
              active={muted}
              disabled={action.busy}
              onPress={() =>
                void runOnPage(async signal => {
                  await social.muteConversation(
                    cid,
                    muted
                      ? null
                      : new Date(Date.now() + 100 * 365 * 24 * 3600 * 1000).toISOString(),
                    signal,
                  );
                  setMuted(m => !m);
                })
              }
            />
          </View>

          {big && muted ? (
            <Text testID="group-muted-big" style={styles.mutedBig}>
              {tg('group.mutedBig')}
            </Text>
          ) : null}

          {pageNotice ? (
            <View accessibilityRole="alert" style={styles.errorBox}>
              <Text style={styles.errorText}>{pageNotice}</Text>
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>{tg('group.membersTitle')}</Text>
            {membersStatus === 'loading' ? (
              <View style={styles.listSurface}>
                <Text style={styles.stateText}>{t('loading')}</Text>
              </View>
            ) : membersStatus === 'error' ? (
              <View style={[styles.listSurface, styles.stateStack]}>
                <Text style={styles.errorText}>{t('failed')}</Text>
                <QuietButton label={t('retry')} onPress={() => loadMembers()} />
              </View>
            ) : (
              <View style={styles.listSurface}>
                <View
                  testID="group-member-list"
                  accessibilityLabel={t('group.memberCount', { n: members.length })}
                >
                  {members.map((member, index) => {
                    const roleText = tg(`group.role.${member.role}` as 'group.role.member');
                    const manageable =
                      canChangeRole(myRole, member.role) || canRemove(myRole, member.role);
                    const content = (
                      <>
                        <View style={styles.memberAvatar} accessible={false}>
                          <Text style={styles.memberAvatarText}>
                            {initialOf(member.displayName)}
                          </Text>
                        </View>
                        <View style={styles.memberCopy}>
                          <Text style={styles.memberName}>{member.displayName}</Text>
                          <Text style={styles.memberRole}>{roleText}</Text>
                        </View>
                        {manageable ? (
                          <View style={styles.moreIcon} accessible={false}>
                            <CuIcon id="dots" size={20} color={theme.colors.inkMuted} />
                          </View>
                        ) : null}
                      </>
                    );

                    if (manageable) {
                      return (
                        <Pressable
                          key={member.id}
                          testID={`group-member-${member.id}`}
                          accessibilityRole="button"
                          accessibilityLabel={`${member.displayName}, ${roleText}`}
                          onPress={() => openSheet({ kind: 'member', memberId: member.id })}
                          style={({ pressed }) => [
                            styles.memberRow,
                            index > 0 && styles.rowDivider,
                            pressed && styles.rowPressed,
                          ]}
                        >
                          {content}
                        </Pressable>
                      );
                    }

                    return (
                      <View
                        key={member.id}
                        testID={`group-member-${member.id}`}
                        style={[styles.memberRow, index > 0 && styles.rowDivider]}
                      >
                        {content}
                      </View>
                    );
                  })}
                </View>
                {cursor ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: busyMore }}
                    disabled={busyMore}
                    onPress={() => loadMembers(cursor)}
                    style={({ pressed }) => [
                      styles.loadMoreRow,
                      styles.rowDivider,
                      busyMore && styles.dimmed,
                      pressed && !busyMore && styles.rowPressed,
                    ]}
                  >
                    <Text style={styles.loadMoreText}>{tg('group.more')}</Text>
                  </Pressable>
                ) : null}
              </View>
            )}
          </View>

          <View style={styles.listSurface}>
            <Pressable
              testID="group-action-report"
              accessibilityRole="button"
              accessibilityLabel={t('safety.reportGroup')}
              onPress={() => openSheet({ kind: 'report' })}
              style={({ pressed }) => [styles.actionRow, pressed && styles.rowPressed]}
            >
              <View style={styles.actionIcon} accessible={false}>
                <GroupIcon name="flag" size={20} color={theme.colors.ink} />
              </View>
              <Text style={styles.actionRowText}>{t('safety.reportGroup')}</Text>
            </Pressable>
            <Pressable
              testID="group-action-leave"
              accessibilityRole="button"
              accessibilityLabel={tg('group.leave')}
              onPress={() => openSheet({ kind: 'leave' })}
              style={({ pressed }) => [
                styles.actionRow,
                styles.rowDivider,
                pressed && styles.rowPressed,
              ]}
            >
              <View style={styles.actionIcon} accessible={false}>
                <GroupIcon name="leave" size={20} color={theme.colors.danger} />
              </View>
              <Text style={[styles.actionRowText, styles.dangerText]}>{tg('group.leave')}</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>

      {sheet?.kind === 'add' ? (
        <GroupSheet testID="group-sheet-add" title={tg('group.add')} onClose={closeSheet}>
          <Text style={styles.note}>{tg('group.addNote')}</Text>
          {renderFriendPicker({ picked, setPicked, disabled: action.busy })}
          {sheetNotice ? (
            <View accessibilityRole="alert" style={styles.errorBox}>
              <Text style={styles.errorText}>{sheetNotice}</Text>
            </View>
          ) : null}
          <PrimaryButton
            fullWidth
            label={tg('group.addConfirm')}
            disabled={action.busy || picked.length === 0}
            onPress={() =>
              void runInSheet(async signal => {
                const ids = await resolvePeerIds(picked, signal, lang);
                await social.addGroupMembers(cid, ids, signal);
                const addedNew = ids.filter(id => !members.some(m => m.id === id)).length;
                if (cursor && addedNew > 0) {
                  setMemberCount(current => (current !== undefined ? current + addedNew : undefined));
                }
                setPicked([]);
                closeSheet();
                loadMembers(undefined, true);
                onChanged();
              })
            }
          />
          <QuietButton fullWidth label={t('safety.cancel')} onPress={closeSheet} />
        </GroupSheet>
      ) : null}

      {sheet?.kind === 'rename' ? (
        <GroupSheet testID="group-sheet-rename" title={tg('group.rename')} onClose={closeSheet}>
          <View style={styles.stack}>
            <Text style={styles.fieldLabel}>{tg('group.name')}</Text>
            <WebField
              accessibilityLabel={tg('group.name')}
              value={titleInput}
              onChangeText={setTitleInput}
              maxLength={CHAT_LIMITS.groupTitleMax}
              editable={!action.busy}
              autoFocus
            />
          </View>
          {sheetNotice ? (
            <View accessibilityRole="alert" style={styles.errorBox}>
              <Text style={styles.errorText}>{sheetNotice}</Text>
            </View>
          ) : null}
          <PrimaryButton
            fullWidth
            label={tg('group.saveName')}
            disabled={action.busy || !trimmedTitle}
            onPress={() =>
              void runInSheet(async signal => {
                await social.setGroupTitle(cid, trimmedTitle, signal);
                setGroupTitle(trimmedTitle);
                closeSheet();
                onChanged();
              })
            }
          />
          <QuietButton fullWidth label={t('safety.cancel')} onPress={closeSheet} />
        </GroupSheet>
      ) : null}

      {sheet?.kind === 'member' && activeMember ? (
        <GroupSheet
          testID="group-sheet-member"
          title={activeMember.displayName}
          subtitle={tg(`group.role.${activeMember.role}` as 'group.role.member')}
          onClose={closeSheet}
        >
          {sheetNotice ? (
            <View accessibilityRole="alert" style={styles.errorBox}>
              <Text style={styles.errorText}>{sheetNotice}</Text>
            </View>
          ) : null}

          {confirmRemove ? (
            <View style={styles.stack}>
              <Text style={styles.confirmText}>
                {tg('group.removeAsk', { name: activeMember.displayName })}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: action.busy }}
                disabled={action.busy}
                onPress={() =>
                  void runInSheet(async signal => {
                    await social.removeGroupMember(cid, activeMember.id, signal);
                    setMembers(cur => cur.filter(m => m.id !== activeMember.id));
                    setMemberCount(cur => Math.max(0, (cur ?? members.length) - 1));
                    if (successor === activeMember.id) setSuccessor('');
                    closeSheet();
                    onChanged();
                  })
                }
                style={({ pressed }) => [
                  styles.dangerBtn,
                  action.busy && styles.dangerBtnDisabled,
                  pressed && !action.busy && styles.pressed,
                ]}
              >
                <Text style={[styles.dangerBtnText, action.busy && styles.dangerBtnTextDisabled]}>
                  {tg('group.removeYes')}
                </Text>
              </Pressable>
              <QuietButton
                fullWidth
                label={t('safety.cancel')}
                disabled={action.busy}
                onPress={() => {
                  setErrorScope(null);
                  setConfirmRemove(false);
                }}
              />
            </View>
          ) : (
            <View style={styles.stack}>
              {canChangeRole(myRole, activeMember.role) ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: action.busy }}
                  disabled={action.busy}
                  onPress={() =>
                    void runInSheet(async signal => {
                      const nextRole = activeMember.role === 'admin' ? 'member' : 'admin';
                      await social.setGroupRole(cid, activeMember.id, nextRole, signal);
                      setMembers(cur =>
                        cur.map(m => (m.id === activeMember.id ? { ...m, role: nextRole } : m)),
                      );
                      closeSheet();
                    })
                  }
                  style={({ pressed }) => [
                    styles.sheetRow,
                    action.busy && styles.dimmed,
                    pressed && !action.busy && styles.rowPressed,
                  ]}
                >
                  <Text style={styles.sheetRowText}>
                    {tg(
                      activeMember.role === 'admin' ? 'group.unmakeAdmin' : 'group.makeAdmin',
                      { name: activeMember.displayName },
                    )}
                  </Text>
                </Pressable>
              ) : null}

              {canRemove(myRole, activeMember.role) ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: action.busy }}
                  disabled={action.busy}
                  onPress={() => {
                    setErrorScope(null);
                    setConfirmRemove(true);
                  }}
                  style={({ pressed }) => [
                    styles.sheetRow,
                    canChangeRole(myRole, activeMember.role) && styles.rowDivider,
                    action.busy && styles.dimmed,
                    pressed && !action.busy && styles.rowPressed,
                  ]}
                >
                  <Text style={[styles.sheetRowText, styles.dangerText]}>
                    {tg('group.remove', { name: activeMember.displayName })}
                  </Text>
                </Pressable>
              ) : null}

              <QuietButton fullWidth label={t('safety.cancel')} onPress={closeSheet} />
            </View>
          )}
        </GroupSheet>
      ) : null}

      {sheet?.kind === 'report' ? (
        <GroupSheet
          testID="group-sheet-report"
          title={t('safety.reportGroup')}
          backgroundColor={theme.colors.canvas}
          onClose={closeSheet}
        >
          <ReportForm
            target={{
              type: 'group',
              conversationId: cid,
              name: displayTitle,
              members: members.map(m => ({ id: m.id, displayName: m.displayName })),
            }}
            onClose={closeSheet}
          />
        </GroupSheet>
      ) : null}

      {sheet?.kind === 'leave' ? (
        <GroupSheet testID="group-sheet-leave" title={tg('group.leave')} onClose={closeSheet}>
          <Text style={styles.confirmText}>
            {leaveNeedsHeir ? tg('group.successorAsk') : tg('group.leaveAsk')}
          </Text>
          {leaveNeedsHeir ? (
            <View style={styles.stack}>
              <Text style={styles.fieldLabel}>{tg('group.successor')}</Text>
              {membersStatus === 'loading' ? (
                <Text style={styles.note}>{t('loading')}</Text>
              ) : membersStatus === 'error' ? (
                <View style={styles.stack}>
                  <Text style={styles.errorText}>{t('failed')}</Text>
                  <QuietButton label={t('retry')} onPress={() => loadMembers()} />
                </View>
              ) : (
                <View accessibilityRole="radiogroup" accessibilityLabel={tg('group.successor')}>
                  {heirs.map((member, index) => {
                    const selected = successor === member.id;
                    return (
                      <Pressable
                        key={member.id}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        onPress={() => setSuccessor(member.id)}
                        style={({ pressed }) => [
                          styles.heirRow,
                          index > 0 && styles.rowDivider,
                          selected && styles.heirRowSelected,
                          pressed && !selected && styles.rowPressed,
                        ]}
                      >
                        <View style={styles.memberAvatar} accessible={false}>
                          <Text style={styles.memberAvatarText}>
                            {initialOf(member.displayName)}
                          </Text>
                        </View>
                        <Text style={styles.heirName}>{member.displayName}</Text>
                        <View
                          style={[styles.radioOuter, selected && styles.radioOuterActive]}
                          accessible={false}
                        >
                          {selected ? <View style={styles.radioInner} /> : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          ) : null}
          {sheetNotice ? (
            <View accessibilityRole="alert" style={styles.errorBox}>
              <Text style={styles.errorText}>{sheetNotice}</Text>
            </View>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: action.busy || (leaveNeedsHeir && !successor) }}
            disabled={action.busy || (leaveNeedsHeir && !successor)}
            onPress={() =>
              void runInSheet(async signal => {
                await social.leaveGroup(cid, leaveNeedsHeir ? successor : undefined, signal);
                closeSheet();
                onLeft();
              })
            }
            style={({ pressed }) => [
              styles.dangerBtn,
              (action.busy || (leaveNeedsHeir && !successor)) && styles.dangerBtnDisabled,
              pressed && !(action.busy || (leaveNeedsHeir && !successor)) && styles.pressed,
            ]}
          >
            <Text
              style={[
                styles.dangerBtnText,
                (action.busy || (leaveNeedsHeir && !successor)) && styles.dangerBtnTextDisabled,
              ]}
            >
              {tg('group.leaveYes')}
            </Text>
          </Pressable>
          <QuietButton fullWidth label={t('safety.cancel')} onPress={closeSheet} />
        </GroupSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 4,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 32,
  },
  inner: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: 20,
  },
  identity: {
    alignItems: 'center',
    gap: 6,
    paddingTop: 4,
  },
  heroAvatar: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: theme.colors.zoneFriends,
    borderWidth: 1,
    borderColor: theme.colors.panelEdge,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginBottom: 4,
  },
  heroAvatarImage: {
    width: 82,
    height: 82,
  },
  groupName: {
    fontFamily: theme.fonts.display,
    fontSize: 25,
    lineHeight: 31,
    color: theme.colors.heading,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  groupCount: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkMuted,
    textAlign: 'center',
  },
  quickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'flex-start',
    columnGap: 12,
    rowGap: 12,
  },
  quickItem: {
    minWidth: 76,
    maxWidth: 108,
    flexShrink: 1,
    minHeight: 44,
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 2,
  },
  quickCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderColor: theme.colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickCircleActive: {
    backgroundColor: theme.colors.accentSoft,
    borderColor: theme.colors.panelEdge,
  },
  quickLabel: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkSoft,
    textAlign: 'center',
  },
  quickLabelActive: {
    color: theme.colors.accentText,
  },
  mutedBig: {
    fontFamily: theme.fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    marginTop: -8,
    paddingHorizontal: 12,
  },
  section: {
    gap: 8,
  },
  sectionLabel: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
    paddingHorizontal: 4,
  },
  listSurface: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
  },
  stateText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkMuted,
    padding: 16,
  },
  stateStack: {
    padding: 16,
    gap: 10,
    alignItems: 'flex-start',
  },
  memberRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
  },
  rowPressed: {
    backgroundColor: theme.colors.surface2,
  },
  memberAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  memberAvatarText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 15,
    lineHeight: 19,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  memberCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  memberName: {
    flexShrink: 1,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  memberRole: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
  },
  moreIcon: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  loadMoreRow: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  loadMoreText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.accentText,
  },
  actionRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  actionIcon: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionRowText: {
    flex: 1,
    minWidth: 0,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  dangerText: {
    color: theme.colors.danger,
  },
  stack: {
    gap: 10,
  },
  fieldLabel: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.ink,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  confirmText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14.5,
    lineHeight: 21,
    color: theme.colors.ink,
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
  sheetRow: {
    minHeight: 50,
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 12,
    borderRadius: theme.radius.md,
  },
  sheetRowText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  dangerBtn: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.danger,
  },
  dangerBtnDisabled: {
    backgroundColor: theme.colors.line,
  },
  dangerBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 20,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  dangerBtnTextDisabled: {
    color: theme.colors.inkMuted,
  },
  heirRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 12,
  },
  heirRowSelected: {
    backgroundColor: theme.colors.surface2,
  },
  heirName: {
    flex: 1,
    minWidth: 0,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: theme.colors.inkMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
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
  dimmed: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.8,
  },
});
