import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CallJoinInfo, CallParticipant, SocialClient } from '../client/types';
import { errCode } from '../client/errors';
import { Gate } from '../privacy/Gate';
import { useCallClock, VideoStage } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-vcall.css';
import { CallStage, Hint, Ico } from './CallStage';
import { ScreenFrame, Notice, primaryBtn, secondaryBtn } from '../ui';
import { CallControls } from './CallControls';
import { CallAudio, ParticipantGrid, VideoGrid, type Tile } from './ParticipantGrid';
import { cMsg, useCT } from './i18n';
import { forgetJoinedCall, getActiveCall, leaveOrphanCall, rememberJoinedCall, setActiveCall } from './activeCall';
import type { CallTransport, PeerState } from './transport/CallTransport';
import { createTransport as defaultCreateTransport, type TransportFactory } from './transport/createTransport';
import { qualityPolicy } from './transport/qualityPolicy';
import { blackFrame, facingOf, openCamera } from './callCamera';
import { acquireMedia, defaultMedia, holdCallAudio, type MediaDeps } from './usePermissions';

/** Cầu nối năng lực thiết bị cho cuộc gọi (Task 16 cấp bản Android; mặc định không làm gì, web bỏ qua) */
export interface CallNative {
  startCallService(o: { title: string; peerName: string; video: boolean; hangupLabel: string }): Promise<unknown> | void;
  stopCallService(): Promise<unknown> | void;
  /** Xin quyền native (micro/camera/bluetooth/thông báo) ngay trước khi lấy micro; từ chối không chặn */
  requestCallPermissions?(o: { video: boolean }): Promise<unknown>;
  setSpeaker?(on: boolean): Promise<unknown> | void;
  /** Nút "Kết thúc" trên thông báo dịch vụ nền */
  onHangup?(cb: () => void): () => void;
  onAudioRouteChanged?(cb: (route: string) => void): () => void;
}
/** Chờ WebSocket online trước khi vào cuộc gọi: offer/ICE gửi lúc chưa online bị mất. Quá hạn thì vẫn đi tiếp. */
const ONLINE_WAIT_MS = 8000;
function waitOnline(rt: SocialClient['realtime']): Promise<void> {
  if (rt.state === 'online') return Promise.resolve();
  return new Promise((resolve) => {
    let off: (() => void) | undefined;
    const done = () => {
      clearTimeout(timer);
      off?.();
      resolve();
    };
    const timer = setTimeout(done, ONLINE_WAIT_MS);
    off = rt.onState((s) => s === 'online' && done());
  });
}
/** Phiên tài khoản do Host cấp: đổi người dùng hay phiên bị kết thúc giữa cuộc gọi thì màn gọi phải tắt hết */
export interface CallSession {
  onUserChange(cb: (e: { userId: string | null; reason: string }) => void): () => void;
  /** Chạy TRƯỚC khi đăng xuất / xóa tài khoản (còn phiên để rời cuộc gọi ở máy chủ) */
  onBeforeEnd(cb: () => Promise<void>): () => void;
}
type CallEndReasonValue = 'hangup' | 'no_answer' | 'declined' | 'busy' | 'timeout' | 'error';
const noNative: CallNative = { startCallService: () => undefined, stopCallService: () => undefined };

const ERR_KEYS = {
  call_full: 'call.err.call_full',
  call_busy: 'call.err.call_busy',
  adult_required: 'call.err.adult_required',
  call_rate: 'call.err.call_rate',
  call_not_found: 'call.err.call_not_found',
  not_a_member: 'call.err.not_a_member',
  peer_unavailable: 'call.err.peer_unavailable',
  blocked: 'call.err.blocked',
  chat_restricted: 'call.err.chat_restricted'
} as const;
const END_KEYS: Record<CallEndReasonValue, Parameters<typeof cMsg>[0]> = {
  hangup: 'call.endedHangup',
  no_answer: 'call.endedNoAnswer',
  declined: 'call.endedDeclined',
  busy: 'call.endedBusy',
  timeout: 'call.endedTimeout',
  error: 'call.endedError'
};
const STATS_EVERY_S = 30;
/** Trần số gói báo hiệu giữ tạm khi transport chưa kịp nghe */
const EARLY_SIGNALS_MAX = 100;

export interface CallScreenProps {
  client: SocialClient;
  /** userId của mình (host lấy từ phiên tài khoản): quyết định bên nhường khi hai bên cùng gửi offer */
  selfId: string;
  /** Vào cuộc gọi sẵn có (người được mời trả lời) */
  callId?: string;
  /** Hoặc bắt đầu cuộc gọi mới trong một cuộc trò chuyện */
  start?: { conversationId: string; kind: 'voice' | 'video'; peerName?: string };
  /** Khi vào cuộc gọi sẵn có: có dùng camera không (từ lời mời) */
  video?: boolean;
  /** Tên người bên kia (từ lời mời) để hiện trên màn gọi trước khi biết danh sách người */
  peerName?: string;
  /** Id người bên kia (từ lời mời) để lấy ảnh đại diện */
  peerId?: string;
  native?: CallNative;
  session?: CallSession;
  media?: MediaDeps;
  createTransport?: TransportFactory;
  backTo?: string;
}

type Phase = 'prepare' | 'acquiring' | 'denied' | 'joining' | 'active' | 'ended';

/** Màn gọi. Chỉ dùng giao diện `CallTransport` (không biết mesh hay sfu). Chỉ người đủ 18 tuổi (Gate + Gateway kiểm). */
export function CallScreen(props: CallScreenProps) {
  const t = useCT();
  return (
    <Gate client={props.client} title={t('call.title')}>
      <CallInner {...props} />
    </Gate>
  );
}

function CallInner({ client, selfId, callId: callIdProp, start, video, peerName, peerId: peerIdProp, native = noNative, session, media = defaultMedia, createTransport = defaultCreateTransport, backTo = '/tin-nhan' }: CallScreenProps) {
  const t = useCT();
  const navigate = useNavigate();
  const wantVideo = start ? start.kind === 'video' : !!video;
  const [peer, setPeer] = useState(peerName ?? start?.peerName ?? '');
  const [peerId, setPeerId] = useState(peerIdProp);
  const startCid = start?.conversationId;
  // gọi mới: lấy tên người kia từ danh sách trò chuyện (nguồn duy nhất của tên/peer)
  useEffect(() => {
    if (!startCid || peer) return;
    let alive = true;
    client.rest.listConversations().then(
      (r) => {
        const c = r.conversations.find((x) => x.id === startCid);
        if (!alive || !c) return;
        setPeer(c.peer?.displayName ?? c.title ?? '');
        setPeerId(c.peer?.id);
      },
      () => undefined
    );
    return () => {
      alive = false;
    };
  }, [client, startCid, peer]);
  const toVideo = start && !wantVideo ? () => (teardown(true), navigate(`/goi/moi?cid=${encodeURIComponent(start.conversationId)}&video=1`)) : undefined;
  const [phase, setPhase] = useState<Phase>('prepare');
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [endMsg, setEndMsg] = useState<string | null>(null);
  const [relayOff, setRelayOff] = useState(false);
  const [people, setPeople] = useState<CallParticipant[]>([]);
  const [peerState, setPeerState] = useState<Record<string, PeerState>>({});
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [muted, setMuted] = useState(false);
  const [camOn, setCamOn] = useState(true);
  const [listenOnly, setListenOnly] = useState(false);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [speaker, setSpeakerOn] = useState(wantVideo);

  const r = useRef({
    transport: null as CallTransport | null,
    local: null as MediaStream | null,
    cameraEnabled: true,
    cancelBlank: null as (() => void) | null,
    callId: null as string | null,
    offs: [] as (() => void)[],
    nativeOn: false,
    releaseAudio: null as (() => void) | null,
    releaseHold: null as (() => void) | null,
    done: false,
    joinedServer: false,
    sessionGone: false,
    relay: 0,
    reported: 0,
    n: 0,
    run: 0
  });

  const reportStats = useCallback(() => {
    const s = r.current;
    if (s.callId && s.relay > s.reported) {
      s.reported = s.relay;
      void client.rest.reportCallStats(s.callId, s.relay).catch(() => undefined);
    }
  }, [client]);

  /** Dọn MỌI thứ của cuộc gọi (idempotent): transport, nghe khung, track micro/camera, dịch vụ nền, cờ cuộc gọi đang diễn ra. */
  const teardown = useCallback(
    (sendLeave: boolean) => {
      const s = r.current;
      s.run++;
      if (s.done) return;
      s.done = true;
      reportStats();
      s.offs.forEach((off) => off());
      s.offs = [];
      if (sendLeave && s.joinedServer && s.callId) {
        // WebSocket có thể đã đứt lúc gác máy: luôn báo thêm qua REST (idempotent) để máy chủ không giữ ta trong cuộc gọi tới 6 giờ
        client.realtime.send({ t: 'call.leave', callId: s.callId });
        void client.rest.leaveCall(s.callId).catch(() => undefined);
      }
      s.cancelBlank?.();
      s.cancelBlank = null;
      s.transport?.leave();
      s.transport = null;
      s.local?.getTracks().forEach((tr) => tr.stop());
      s.local = null;
      if (s.nativeOn) void Promise.resolve(native.stopCallService()).catch(() => undefined);
      s.nativeOn = false;
      if (getActiveCall() === s.callId) setActiveCall(null);
      forgetJoinedCall(s.callId);
      s.releaseHold?.();
      s.releaseHold = null;
      s.releaseAudio?.();
      s.releaseAudio = null;
    },
    [client, native, reportStats]
  );

  useEffect(() => () => teardown(true), [teardown]);

  useEffect(() => {
    if (!session) return;
    const end = () => {
      const s = r.current;
      s.sessionGone = true;
      s.reported = s.relay; // không gửi gì thêm bằng phiên mới (có thể tự tạo tài khoản khách)
      teardown(false);
      setEndMsg(cMsg('call.endedSession'));
      setPhase('ended');
    };
    const offChange = session.onUserChange((e) => {
      if (e.userId !== selfId || e.reason === 'pending-deletion') end();
    });
    const offBefore = session.onBeforeEnd(async () => {
      const s = r.current;
      const id = !s.done && s.joinedServer ? s.callId : null;
      if (id) client.realtime.send({ t: 'call.leave', callId: id });
      const left = id ? client.rest.leaveCall(id).catch(() => undefined) : undefined;
      end();
      await left;
    });
    return () => {
      offChange();
      offBefore();
    };
  }, [session, selfId, teardown, client]);

  const facing = useRef<'user' | 'environment'>('user');
  const opening = useRef(false);
  const cameraOff = useCallback(() => {
    const s = r.current;
    if (!s.cameraEnabled) return;
    s.cameraEnabled = false;
    setCamOn(false);
    const stream = s.local;
    const old = stream?.getVideoTracks()[0];
    if (!stream || !old) return;
    facing.current = facingOf(old, facing.current);
    // Chỉ gán enabled=false vẫn khiến Android WebView giữ camera và hiện đèn xanh.
    old.enabled = false;
    old.stop();
    s.cancelBlank?.();
    const blank = blackFrame();
    s.cancelBlank = blank?.cancel ?? null;
    if (blank) {
      stream.removeTrack(old);
      stream.addTrack(blank.track);
      void s.transport?.replaceVideoTrack?.(blank.track);
    }
  }, []);

  const applyParticipants = useCallback(
    (list: CallParticipant[]) => {
      setPeople(list);
      const s = r.current;
      const joined = list.filter((p) => p.state === 'joined').map((p) => p.userId);
      s.transport?.setParticipants(joined);
      const n = Math.max(2, joined.length);
      s.transport?.setQuality(n);
      // 5–6 người: camera tắt sẵn (chuyển từ ít người sang đông thì tắt một lần)
      const vt = s.local?.getVideoTracks()[0];
      if (vt && qualityPolicy(n, 'video').cameraOffByDefault && s.n < 5) {
        cameraOff();
        setNote(cMsg('call.camOffMany'));
      }
      s.n = joined.length;
    },
    [cameraOff]
  );

  const finishRemote = useCallback(
    (reason: CallEndReasonValue) => {
      teardown(false);
      setEndMsg(cMsg(END_KEYS[reason]));
      setPhase('ended');
    },
    [teardown]
  );

  const go = async (asListenOnly = false) => {
    const s = r.current;
    s.done = false;
    const run = ++s.run;
    const stale = () => s.run !== run || s.done;
    setErr(null);
    setPhase('acquiring');
    s.releaseAudio ??= holdCallAudio();
    let stream: MediaStream;
    if (asListenOnly) {
      stream = (media.emptyStream ?? defaultMedia.emptyStream!)();
      setListenOnly(true);
    } else {
      await native.requestCallPermissions?.({ video: wantVideo }).catch(() => undefined);
      if (stale()) return;
      const got = await acquireMedia(media, wantVideo);
      if (stale()) {
        if (got.kind === 'ok') got.stream.getTracks().forEach((x) => x.stop());
        return;
      }
      if (got.kind !== 'ok') {
        s.releaseAudio?.();
        s.releaseAudio = null;
        if (got.kind === 'denied') return setPhase('denied');
        setErr(cMsg('call.err.generic'));
        return setPhase('prepare');
      }
      stream = got.stream;
      setNote(got.note === 'camDenied' ? cMsg('call.camDenied') : got.note === 'camBusy' ? cMsg('call.camBusy') : null);
    }
    s.local = stream;
    setLocal(stream);
    setPhase('joining');
    try {
      let id = callIdProp ?? '';
      let join: CallJoinInfo;
      let parts: CallParticipant[] = [];
      // Nghe khung NGAY (trước mọi yêu cầu chờ): call.state/call.end đến sớm được giữ lại rồi áp dụng khi transport sẵn sàng
      let ready = false;
      const early = {
        state: new Map<string, CallParticipant[]>(),
        end: new Map<string, CallEndReasonValue>(),
        // Người trong cuộc gửi offer ngay khi thấy ta vào, có thể trước khi transport được tạo (đang xin ICE): mất gói là hai bên chờ nhau mãi
        signals: [] as { callId: string; from: string; data: Record<string, unknown> }[] | null
      };
      const offFrames = client.realtime.on((f) => {
        if (f.t === 'call.state') {
          if (ready && f.callId === s.callId) applyParticipants(f.participants);
          else early.state.set(f.callId, f.participants);
        } else if (f.t === 'call.signal') {
          if (early.signals && early.signals.length < EARLY_SIGNALS_MAX) early.signals.push(f);
        } else if (f.t === 'call.end') {
          if (ready && f.callId === s.callId) finishRemote(f.reason);
          else early.end.set(f.callId, f.reason);
        }
      });
      s.offs.push(offFrames);
      // Mở thẳng màn gọi (deep link, app mở nguội) thì chưa màn nào nối WebSocket; connect() gọi lặp vô hại
      client.realtime.connect();
      await waitOnline(client.realtime);
      if (stale()) return offFrames();
      let transport: CallTransport | null = null;
      /** Lượt khởi tạo đã bị hủy (rời màn): dọn phần đã tạo và rời cuộc gọi ở máy chủ, không bỏ sót */
      const abandon = () => {
        offFrames();
        transport?.leave();
        if (id && !s.sessionGone) {
          client.realtime.send({ t: 'call.leave', callId: id });
          void client.rest.leaveCall(id).catch(() => undefined);
        }
        if (id) forgetJoinedCall(id);
      };
      // Lần chạy trước bị tắt giữa cuộc gọi (lỗi #8): rời cuộc mồ côi trước, nếu không máy chủ báo call_busy
      await leaveOrphanCall((orphan) => client.rest.leaveCall(orphan), start ? null : id);
      if (stale()) return offFrames();
      if (start) {
        const res = await client.rest.startCall({ conversationId: start.conversationId, kind: start.kind });
        id = res.callId;
        join = res.join;
      } else {
        const res = await client.rest.joinCall(id);
        join = res.join;
        parts = res.participants;
      }
      if (stale()) return abandon();
      s.callId = id;
      s.joinedServer = true;
      rememberJoinedCall(id);
      let info = join;
      if (join.mode === 'mesh') {
        try {
          const ice = await client.rest.getIceServers(id);
          if (ice.iceServers.length) info = { ...join, iceServers: ice.iceServers };
          if (!ice.relayAvailable) setRelayOff(true);
        } catch {
          /* dùng máy chủ ICE trong thông tin vào cuộc gọi */
        }
        if (stale()) return abandon();
      }
      transport = await createTransport(info, {
        selfId,
        send: (to, data) => void client.realtime.send({ t: 'call.signal', callId: id, to, data }),
        onSignal: (fn) => {
          const buffered = early.signals ?? [];
          early.signals = null;
          for (const x of buffered) if (x.callId === id) fn(x.from, x.data);
          return client.realtime.on((f) => f.t === 'call.signal' && f.callId === id && fn(f.from, f.data));
        }
      });
      if (stale()) return abandon();
      s.transport = transport;
      s.offs.push(
        transport.on('track', ({ userId, stream: st }) => setStreams((m) => ({ ...m, [userId]: st }))),
        transport.on('participants', (list) => setPeerState(Object.fromEntries(list.map((p) => [p.userId, p.state])))),
        transport.on('stats', ({ relaySeconds }) => {
          s.relay = relaySeconds;
          if (relaySeconds - s.reported >= STATS_EVERY_S) reportStats();
        })
      );
      await transport.join(info, stream);
      if (stale()) return abandon();
      ready = true;
      const endedEarly = early.end.get(id);
      if (endedEarly) return finishRemote(endedEarly);
      setActiveCall(id);
      applyParticipants(early.state.get(id) ?? (parts.length ? parts : [{ userId: selfId, displayName: t('call.you'), state: 'joined' }]));
      s.nativeOn = true;
      s.releaseHold = client.realtime.holdBackground?.() ?? null;
      const offHang = native.onHangup?.(() => hangupRef.current());
      const offRoute = native.onAudioRouteChanged?.((route) => setSpeakerOn(route === 'speaker'));
      s.offs.push(...[offHang, offRoute].filter((off): off is () => void => !!off));
      const video = wantVideo && !!stream.getVideoTracks().length;
      void Promise.resolve(native.startCallService({ title: t('call.active'), peerName: start?.peerName || parts.filter((p) => p.userId !== selfId).map((p) => p.displayName).join(', '), video, hangupLabel: t('call.hangup') })).catch(() => undefined);
      // Lỗi #8: mất mạng lâu thì Gateway cho ta rời (call.end gửi lúc ta mất kết nối, không tới). Nối lại thì hỏi lại máy chủ;
      // không còn trong cuộc => kết thúc màn gọi thay vì ngồi trong cuộc gọi chết. Lỗi mạng thì thôi (lần nối sau hỏi tiếp).
      // Chỉ hỏi khi mất kết nối từ 60 giây (Gateway cho rời sau 90 giây): mỗi lần hỏi tốn một lượt ICE trong hạn mức theo giờ.
      let offAt = 0;
      s.offs.push(
        client.realtime.onState((st) => {
          if (st !== 'online') return void (offAt ||= Date.now());
          const long = offAt > 0 && Date.now() - offAt >= 60_000;
          offAt = 0;
          if (!long || stale()) return;
          client.rest.getIceServers(id).catch((e: unknown) => {
            const c = errCode(e);
            if (!stale() && (c === 'call_not_found' || c === 'not_a_member')) finishRemote('timeout');
          });
        })
      );
      setPhase('active');
    } catch (e) {
      if (s.done) return;
      teardown(true);
      s.done = false;
      s.callId = null;
      s.joinedServer = false;
      const code = errCode(e) as keyof typeof ERR_KEYS | undefined;
      setErr(cMsg(code && ERR_KEYS[code] ? ERR_KEYS[code] : (e as Error)?.message === 'unsupported' ? 'call.err.unsupported' : 'call.err.generic'));
      setLocal(null);
      setPhase('prepare');
    }
  };

  const hangup = () => {
    teardown(true);
    navigate(backTo);
  };
  const hangupRef = useRef(hangup);
  hangupRef.current = hangup;
  const toggleSpeaker = () => {
    const next = !speaker;
    setSpeakerOn(next);
    void Promise.resolve(native.setSpeaker?.(next)).catch(() => undefined);
  };
  const toggleMute = () => {
    const next = !muted;
    r.current.local?.getAudioTracks().forEach((x) => (x.enabled = !next));
    setMuted(next);
  };
  const startCamera = async (flip: boolean) => {
    const s = r.current;
    const stream = s.local;
    if (!stream || s.done) return;
    s.cameraEnabled = true;
    setCamOn(true);
    if (opening.current) return; // lần đang xin sẽ đọc lại lựa chọn mới nhất
    opening.current = true;
    const run = s.run;
    const active = () => s.run === run && s.local === stream && s.cameraEnabled;
    try {
      const old = stream.getVideoTracks()[0];
      if (old && flip) {
        facing.current = facingOf(old, facing.current);
        old.stop(); // Android thường chỉ mở được một camera cùng lúc
      }
      const got = await openCamera(media, facing.current, flip, active);
      const tr = got.track;
      if (!active()) {
        if (tr) {
          tr.enabled = false;
          tr.stop();
        }
        return;
      }
      if (!tr) {
        s.cameraEnabled = false;
        setCamOn(false);
        if (flip && old) stream.removeTrack(old);
        setNote(cMsg(got.denied ? 'call.camDenied' : 'call.camBusy'));
        return;
      }
      facing.current = got.facing;
      setNote(got.fallback ? cMsg('call.flipFail') : null);
      s.cancelBlank?.();
      s.cancelBlank = null;
      const previous = stream.getVideoTracks()[0]; // có thể đã được thay bằng hình đen
      if (previous) {
        if (!flip || old !== previous) previous.stop();
        stream.removeTrack(previous);
      }
      stream.addTrack(tr);
      void s.transport?.replaceVideoTrack?.(tr);
    } finally {
      opening.current = false;
    }
  };
  const toggleCam = () => r.current.cameraEnabled ? cameraOff() : void startCamera(false);
  const flipCam = () => startCamera(true);

  const title = wantVideo ? t('call.prepareVideo') : t('call.prepareVoice');
  // Giờ gọi (gọi video toàn màn hình) đếm từ lúc người kia vào cuộc gọi
  const clock = useCallClock(phase === 'active' && people.filter((p) => p.state === 'joined').length > 1);

  if (phase === 'ended')
    return (
      <ScreenFrame title={t('call.title')}>
        <Notice>{endMsg}</Notice>
        <button type="button" className={primaryBtn} onClick={() => navigate(backTo)}>
          {t('call.back')}
        </button>
      </ScreenFrame>
    );

  if (phase === 'denied')
    return (
      <ScreenFrame title={t('call.deniedTitle')} back={backTo}>
        <Notice tone="error">{t('call.deniedBody')}</Notice>
        {media.openSettings && (
          <button type="button" className={primaryBtn} onClick={() => void media.openSettings?.()}>
            {t('call.openSettings')}
          </button>
        )}
        <button type="button" className={secondaryBtn} onClick={() => void go(false)}>
          {t('call.tryAgain')}
        </button>
        <button type="button" className={secondaryBtn} onClick={() => void go(true)}>
          {t('call.listenOnly')}
        </button>
      </ScreenFrame>
    );

  if (phase !== 'active')
    return (
      <CallStage
        title={peer || title}
        status={
          <>
            <Ico n={wantVideo ? 'video' : 'phone'} />
            {title}
          </>
        }
        pill
        avatar={peer || '?'}
        avatarId={peerId}
        blue={!start}
        onBack={() => navigate(backTo)}
        backLabel={t('call.back')}
        bar={
          <>
            {toVideo ? (
              <button type="button" className="quiet" disabled={phase !== 'prepare'} onClick={toVideo}>
                <Ico n="video" />
                {t('call.toVideo')}
              </button>
            ) : (
              <button type="button" className="quiet" onClick={() => navigate(backTo)}>
                <Ico n="chat" />
                {t('call.back')}
              </button>
            )}
            <button type="button" className="cta" disabled={phase !== 'prepare'} onClick={() => void go(false)}>
              <Ico n={wantVideo ? 'video' : 'phone'} />
              {start ? t('call.start') : t('call.join')}
            </button>
          </>
        }
      >
        <Hint pose={start ? 'chao' : 'vui'} text={wantVideo ? t('call.rationaleCam') : t('call.rationaleMic')} />
        {err && <Notice tone="error">{err}</Notice>}
        {phase === 'acquiring' && <Notice>{t('call.acquiring')}</Notice>}
        {phase === 'joining' && <Notice>{t('call.connecting')}</Notice>}
      </CallStage>
    );

  const joined = people.filter((p) => p.state === 'joined');
  const names = new Map(people.map((p) => [p.userId, p.displayName]));
  const tiles: Tile[] = [
    { userId: selfId, name: t('call.you'), self: true, stream: local, videoOn: camOn && !!local?.getVideoTracks().length },
    ...joined
      .filter((p) => p.userId !== selfId)
      .map((p): Tile => {
        const st = peerState[p.userId];
        return {
          userId: p.userId,
          name: p.displayName,
          stream: streams[p.userId],
          videoOn: !!streams[p.userId]?.getVideoTracks().length,
          status: st === 'unstable' ? t('call.peerUnstable', { name: names.get(p.userId) ?? '' }) : st === 'connecting' ? t('call.peerConnecting', { name: p.displayName }) : undefined
        };
      })
  ];
  const otherId = joined.find((p) => p.userId !== selfId)?.userId;
  const otherName = joined.filter((p) => p.userId !== selfId).map((p) => p.displayName).join(', ') || peer;
  const status = joined.length > 1 ? t('call.active') : t('call.ringing');
  const camAvailable = !!local?.getVideoTracks().length;
  // Tiếng đứng đầu, cùng vị trí ở cả hai khung: đổi khung không tạo lại thẻ <audio>
  const audio = <CallAudio tiles={tiles} />;
  if (tiles.some((x) => x.videoOn))
    return (
      <>
        {audio}
        <VideoStage
          back={
            <button type="button" aria-label={t('call.back')} onClick={hangup}>
              <Ico n="back" />
            </button>
          }
          info={
            <>
              <h1>{otherName || t('call.title')}</h1>
              <p>
                {status}
                {clock && ` · ${clock}`}
              </p>
            </>
          }
          side={
            camAvailable &&
            camOn && (
              <button type="button" aria-label={t('call.flipCam')} onClick={() => void flipCam()}>
                <Ico n="flip" />
              </button>
            )
          }
          bar={
            <>
              {listenOnly && <Notice>{t('call.listenOnlyBadge')}</Notice>}
              {note && <Notice>{note}</Notice>}
              {relayOff && <Notice>{t('call.relayOff')}</Notice>}
              <CallControls muted={muted} camAvailable={camAvailable} camOn={camOn} onMute={toggleMute} onCam={toggleCam} onHangup={hangup} speakerOn={speaker} onSpeaker={native.setSpeaker ? toggleSpeaker : undefined} onVideo={toVideo} />
            </>
          }
        >
          <VideoGrid tiles={tiles} />
        </VideoStage>
      </>
    );
  const compact = tiles.length <= 2;
  return (
    <>
      {audio}
      <CallStage onBack={hangup} backLabel={t('call.back')} ring={joined.length <= 1} blue={!start} avatar={compact ? otherName || '?' : undefined} avatarId={otherId ?? peerId} title={otherName || t('call.title')} status={status}>
        {listenOnly && <Notice>{t('call.listenOnlyBadge')}</Notice>}
        {note && <Notice>{note}</Notice>}
        {relayOff && <Hint pose="nghi" icon={<Ico n="bars" />} text={t('call.relayOff')} />}
        <ParticipantGrid tiles={tiles} compact={compact} />
        <CallControls muted={muted} camAvailable={camAvailable} camOn={camOn} onMute={toggleMute} onCam={toggleCam} onHangup={hangup} speakerOn={speaker} onSpeaker={native.setSpeaker ? toggleSpeaker : undefined} onVideo={toVideo} onFlip={() => void flipCam()} />
      </CallStage>
    </>
  );
}
