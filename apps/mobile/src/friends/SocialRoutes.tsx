import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GatewayRequestError } from '@vietlearning/api-client';
import { createSocialRest } from '@vietlearning/api-client/social';
import { AgeDeclareRequestSchema, HandleSchema } from '@vietlearning/contracts/api/account';
import type { SocialMeSchema } from '@vietlearning/contracts/api/chat-social';
import type { FriendRequest } from '@vietlearning/contracts/api/friends';
import type { z } from 'zod';
import { View } from 'react-native';
import { authErrorMessage, session } from '../auth/session';
import { DetailButton, DetailCard, DetailField, DetailPage, DetailText } from '../more/DetailParts';
import type { SubRouteProps } from '../more';
import { dayKey, friendsApi } from './friendsApi';
import { ConversationPage, InboxPage, CreateGroupPage, OpenDirectPage } from './SocialChat';

export const social = createSocialRest();

export function useSocialAction() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const running = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const run = async (action: (signal: AbortSignal) => Promise<string | void>, errorText?: (err: unknown) => string) => {
    if (running.current) return;
    const operation = new AbortController();
    controller.current = operation;
    running.current = true;
    setBusy(true);
    setNotice('');
    try {
      const text = await action(operation.signal);
      if (!operation.signal.aborted && text) setNotice(text);
    } catch (err) {
      if (!operation.signal.aborted) setNotice(errorText ? errorText(err) : authErrorMessage(err));
    } finally {
      running.current = false;
      if (!operation.signal.aborted) setBusy(false);
    }
  };
  return { busy, notice, run };
}

export function useSocialChatAvailable(enabled: boolean) {
  const [available, setAvailable] = useState<boolean>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void social.getSocialMe(controller.signal).then(me => {
      if (!controller.signal.aborted) setAvailable(me.chatAvailable !== false);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [enabled]);
  return available;
}

export type SocialProps = SubRouteProps & { route: string };
type Me = z.infer<typeof SocialMeSchema>;

function Gate({ title, friendsOnly, children, onBack, open }: SubRouteProps & {
  title: string; friendsOnly: boolean; children: ReactNode;
}) {
  const [me, setMe] = useState<Me>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [input, setInput] = useState('');
  const action = useSocialAction();
  const reload = () => { setFailed(false); setRevision(value => value + 1); };

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const fetchMe = () => {
      void social.getSocialMe(controller.signal).then(data => {
        if (active) {
          setMe(data);
          setInput(data.ineligible === 'age_unknown' && !friendsOnly ? '' : data.suggestedHandle ?? '');
        }
      }).catch(() => { if (active) setFailed(true); });
    };
    const off = session.onUserChange(() => {
      if (!active) return;
      setMe(undefined);
      setFailed(false);
      setRevision(value => value + 1);
    });
    fetchMe();
    return () => { active = false; off(); controller.abort(); };
  }, [revision, friendsOnly]);

  const reason = me?.ineligible;
  const blocked = !friendsOnly && me?.chatAvailable === false;
  if (!failed && me && !blocked && (reason === null || (friendsOnly && Boolean(me.handle) && (reason === 'minor' || reason === 'age_unknown')))) {
    return <>{children}</>;
  }

  return <DetailPage title={title} eyebrow="Bạn bè" zone="friends" onBack={onBack}>
    <DetailCard>
      {failed ? <>
        <DetailText>Chưa tải được. Hãy thử lại.</DetailText><DetailButton label="Thử lại" onPress={reload} />
      </> : !me ? <DetailText>Đang tải…</DetailText>
      : blocked ? <DetailText>Tin nhắn chưa hoạt động.</DetailText>
      : reason === 'guest' ? <>
        <DetailText title>Tạo tài khoản để nhắn tin</DetailText>
        <DetailText>Tin nhắn cần một tài khoản riêng để bạn không mất bạn bè khi đổi máy. Bạn vẫn học và dùng nhiệm vụ bạn học như bình thường.</DetailText>
        <DetailButton primary label="Tạo tài khoản" onPress={() => open('/dang-nhap?tab=dang-ky')} />
        <DetailButton label="Đăng nhập" onPress={() => open('/dang-nhap')} />
      </> : reason === 'restricted' ? <DetailText>Tài khoản của bạn đang bị tạm khóa tin nhắn. Bạn vẫn học bình thường.</DetailText>
      : reason === 'pending_deletion' ? <DetailText>Tài khoản đang chờ xóa nên chưa nhắn tin được. Bạn có thể hủy xóa trong Cài đặt.</DetailText>
      : reason === 'minor' && !friendsOnly ? <DetailText>Tài khoản chưa đủ tuổi để sử dụng tin nhắn.</DetailText>
      : reason === 'age_unknown' && !friendsOnly ? <>
        <DetailText title>Xác nhận độ tuổi</DetailText>
        <DetailText>Nhập năm sinh để kiểm tra điều kiện nhắn tin.</DetailText>
        <DetailField accessibilityLabel="Năm sinh" placeholder="Năm sinh" keyboardType="number-pad"
          value={input} onChangeText={setInput} maxLength={4} editable={!action.busy} />
        <DetailButton primary label="Tiếp tục" disabled={action.busy || !/^\d{4}$/.test(input)}
          onPress={() => void action.run(async signal => {
            const parsed = AgeDeclareRequestSchema.safeParse({ birthYear: Number(input) });
            if (!parsed.success) return 'Năm sinh chưa hợp lệ.';
            await social.declareAge(parsed.data.birthYear, signal);
            setInput('');
            reload();
          })} />
      </> : <>
        <DetailText title>Chọn tên bạn bè</DetailText>
        <DetailText>Bạn bè sẽ tìm bạn bằng tên này. Đổi được một lần mỗi 30 ngày.</DetailText>
        <DetailField accessibilityLabel="Tên bạn (handle)" value={input} onChangeText={setInput}
          autoCapitalize="none" autoCorrect={false} maxLength={24} editable={!action.busy} />
        <DetailText>3–24 ký tự: chữ thường, số, dấu chấm hoặc gạch dưới.</DetailText>
        <DetailButton primary label="Lưu tên" disabled={action.busy || !HandleSchema.safeParse(input.trim()).success}
          onPress={() => void action.run(async signal => {
            await social.setHandle(input.trim(), signal); reload();
          }, error => error instanceof GatewayRequestError && error.code === 'display_name_required'
            ? 'Hãy đặt tên hiển thị trong Hồ sơ trước.' : authErrorMessage(error))} />
        <DetailButton label="Mở Hồ sơ để đặt tên" onPress={() => open('/ho-so/ten-hien-thi')} />
      </>}
      {action.notice && <DetailText>{action.notice}</DetailText>}
      {friendsOnly && <DetailButton label="Nhập mã mời" onPress={() => open('/moi')} />}
    </DetailCard>
  </DetailPage>;
}

function FindFriendPage({ onBack, open, route }: SocialProps) {
  const [handle, setHandle] = useState('');
  const [requests, setRequests] = useState<FriendRequest[]>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const action = useSocialAction();
  const showRequests = route === '/ban-be/tim/loi-moi';
  useEffect(() => {
    const controller = new AbortController();
    void social.listFriendRequests(controller.signal).then(result => {
      if (!controller.signal.aborted) setRequests(result.requests);
    }).catch(err => { if (!controller.signal.aborted) setError(authErrorMessage(err)); });
    return () => controller.abort();
  }, [revision]);
  const respond = (item: FriendRequest, accepted: boolean) => void action.run(async signal => {
    await (accepted ? social.acceptFriendRequest(item.id, signal) : social.declineFriendRequest(item.id, signal));
    setRequests(list => list?.filter(entry => entry.id !== item.id));
    return accepted ? `Đã chấp nhận ${item.from.displayName}.` : 'Đã từ chối.';
  });

  return <DetailPage title={showRequests ? 'Lời mời' : 'Thêm bạn'} eyebrow="Bạn bè" zone="friends" onBack={onBack}>
    {showRequests ? <>
      {!requests && !error && <DetailText>Đang tải…</DetailText>}
      {error && <DetailCard><DetailText>{error}</DetailText><DetailButton label="Thử lại" onPress={() => {
        setError(''); setRevision(n => n + 1);
      }} /></DetailCard>}
      {requests?.length === 0 && <DetailText>Chưa có lời mời nào.</DetailText>}
      {requests?.map(item => <DetailCard key={item.id}>
        <DetailText>{item.from.displayName} · Muốn kết bạn với bạn</DetailText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <DetailButton primary label="Chấp nhận" disabled={action.busy} onPress={() => respond(item, true)} />
          <DetailButton label="Từ chối" disabled={action.busy} onPress={() => respond(item, false)} />
        </View>
      </DetailCard>)}
    </> : <DetailCard>
      <DetailText title>Tên bạn (handle)</DetailText>
      <DetailField accessibilityLabel="Tên bạn (handle)" autoCapitalize="none" autoCorrect={false}
        value={handle} onChangeText={setHandle} editable={!action.busy} maxLength={24} />
      <DetailText>Nhập đúng tên, không có khoảng trắng. Tên dùng để tìm bạn, không hiện email hay số điện thoại.</DetailText>
      <DetailButton primary label={action.busy ? 'Đang gửi…' : 'Gửi lời mời'} disabled={action.busy || !handle.trim()}
        onPress={() => void action.run(async signal => {
          const parsed = HandleSchema.safeParse(handle.trim());
          if (!parsed.success) return 'Tên chưa hợp lệ: 3–24 ký tự gồm chữ thường, số, dấu chấm hoặc gạch dưới.';
          await social.sendFriendRequest(parsed.data, signal);
          setHandle('');
          return 'Đã gửi lời mời. Khi bạn ấy chấp nhận, hai bạn nhắn tin được ngay.';
        }, err => err instanceof GatewayRequestError && err.code === 'handle_not_found'
          ? 'Không tìm thấy người này. Kiểm tra lại tên bạn.' : authErrorMessage(err))} />
      <DetailButton label={requests?.length ? `Lời mời đến (${requests.length})` : 'Lời mời đến'}
        onPress={() => open('/ban-be/tim/loi-moi')} />
      <DetailButton label="Nhập mã mời" onPress={() => open('/moi')} />
    </DetailCard>}
    {action.notice && <DetailText>{action.notice}</DetailText>}
  </DetailPage>;
}

function InvitePage({ route, onBack, open }: SocialProps) {
  const [code, setCode] = useState(route.slice('/moi/'.length));
  const [done, setDone] = useState(false);
  const action = useSocialAction();
  return <DetailPage title="Kết bạn bằng mã mời" eyebrow="Bạn bè" zone="friends" onBack={onBack}>
    <DetailCard>
      <DetailText title>Mã mời của bạn bè</DetailText>
      <DetailField value={code} onChangeText={setCode} accessibilityLabel="Mã mời của bạn bè"
        maxLength={8} editable={!action.busy && !done} autoCapitalize="characters" autoCorrect={false} />
      <DetailText>Mã gồm 8 ký tự, dùng một lần.</DetailText>
      {done ? <DetailButton label="Về màn Bạn bè" onPress={() => open('/ban-be')} />
        : <DetailButton primary label={action.busy ? 'Đang kết bạn…' : 'Kết bạn'} disabled={action.busy || code.trim().length !== 8}
          onPress={() => void action.run(async signal => {
            const friend = await friendsApi.accept(code.trim(), dayKey(), signal);
            setDone(true);
            return `Đã kết bạn với ${friend.displayName}!`;
          }, error => {
            if (error instanceof GatewayRequestError && error.code === 'invite_invalid') {
              return 'Mã không đúng, đã dùng hoặc đã hết hạn. Hãy xin bạn một mã mới.';
            }
            if (error instanceof GatewayRequestError && error.code === 'display_name_required') {
              return 'Hãy đặt tên hiển thị trong Hồ sơ trước.';
            }
            return authErrorMessage(error);
          })} />}
      {!done && <DetailButton label="Tên hiển thị" onPress={() => open('/ho-so/ten-hien-thi')} />}
      {action.notice && <DetailText>{action.notice}</DetailText>}
    </DetailCard>
  </DetailPage>;
}

export function isSocialRoute(route: string) {
  return route === '/ban-be/tim' || route === '/ban-be/tim/loi-moi' ||
    route === '/moi' || route.startsWith('/moi/') || route === '/tin-nhan' || route.startsWith('/tin-nhan/');
}

export function SocialRoutes(props: SocialProps) {
  const { route } = props;
  if (route === '/moi' || route.startsWith('/moi/')) return <InvitePage {...props} />;
  const find = route.startsWith('/ban-be/tim');
  const friend = /^\/tin-nhan\/ban-be\/([0-9a-f-]+)$/i.exec(route)?.[1];
  const cid = /^\/tin-nhan\/([0-9a-f-]+)$/i.exec(route)?.[1];
  return <Gate {...props} title={find ? 'Thêm bạn' : 'Tin nhắn'} friendsOnly={find}>
    {find ? <FindFriendPage {...props} /> : friend ? <OpenDirectPage {...props} friendshipId={friend} />
      : route === '/tin-nhan/moi' ? <CreateGroupPage {...props} />
      : cid ? <ConversationPage {...props} cid={cid} /> : <InboxPage {...props} />}
  </Gate>;
}
