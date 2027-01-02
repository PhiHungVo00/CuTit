import { useEffect, useRef, useState } from 'react';
import { GatewayRequestError } from '@vietlearning/api-client';
import { AppState, PermissionsAndroid, Platform, type AppStateStatus } from 'react-native';
import { createRealtime, createSocialRest } from '@vietlearning/api-client/social';
import type { CallJoinInfo, CallParticipant, WsServerFrame } from '@vietlearning/contracts/api';
import type { MediaStream as NativeStream } from 'react-native-webrtc';
import { MeshTransport } from './transport/MeshTransport';
import type { PcLike } from './transport/CallTransport';
import { currentUser, session } from '../auth/session';
import { appRealtimeDefaults } from '../update/realtime';
import { getUiLanguage } from '../i18n';
import { socialCallMessages } from '../i18n/social';
import {
  createNativePeer,
  openMicrophone,
  readAudioStats,
  restoreCallAudio,
  setSpeakerphone,
  stopMicrophone,
  switchCameraTrack,
  toggleCameraTrack,
  type CallStats,
} from './nativeMedia';

type Status = 'signed-out' | 'loading' | 'ready' | 'prepare' | 'calling' | 'ringing' | 'connecting' | 'connected' | 'denied' | 'ended' | 'error';
type Friend = { id: string; name: string };
export type CallTarget = { callId?: string; conversationId?: string; video: boolean; accept?: boolean };
type CallView = {
  status: Status;
  detail: string | null;
  friends: Friend[];
  peerName: string | null;
  peerId: string | null;
  lastCallId: string | null;
  muted: boolean;
  camOn: boolean;
  camAvailable: boolean;
  speaker: boolean;
  listenOnly: boolean;
  relayOff: boolean;
  stats: CallStats | null;
  video: boolean;
  streams: Record<string, NativeStream>;
  localStream: NativeStream | null;
  frontCamera: boolean;
};

type CallFrame = Extract<WsServerFrame, { t: 'call.state' | 'call.signal' | 'call.end' }>;
type Signal = Extract<CallFrame, { t: 'call.signal' }>;
type Exit = 'leave' | 'decline';
type Attempt = {
  id: string | null;
  cid?: string;
  exit: Exit;
  stream: NativeStream | null;
  switchingCamera?: boolean;
  mesh: MeshTransport | null;
  peer: PcLike | null;
  video: boolean;
  participants: CallParticipant[] | null;
  early: CallFrame[];
  receiveSignal?: (from: string, data: Signal['data']) => void;
  statsTimer?: ReturnType<typeof setInterval>;
  connectTimer?: ReturnType<typeof setTimeout>;
};

const initialView: CallView = {
  status: 'loading',
  detail: null,
  friends: [],
  peerName: null,
  peerId: null,
  lastCallId: null,
  muted: false,
  camOn: true,
  camAvailable: false,
  speaker: false,
  listenOnly: false,
  relayOff: false,
  stats: null,
  video: false,
  streams: {},
  localStream: null,
  frontCamera: false,
};
const endDetailKeys: Record<Extract<CallFrame, { t: 'call.end' }>['reason'], Parameters<typeof socialCallMessages.t>[0]> = {
  hangup: 'call.endedHangup',
  no_answer: 'call.endedNoAnswer',
  declined: 'call.endedDeclined',
  busy: 'call.endedBusy',
  timeout: 'call.endedTimeout',
  error: 'call.endedError',
};

const pickText = (vi: string, en: string) => (getUiLanguage() === 'en' ? en : vi);

const callErrors = {
  call_full: 'call.err.call_full',
  call_busy: 'call.err.call_busy',
  call_rate: 'call.err.call_rate',
  call_not_found: 'call.err.call_not_found',
  not_a_member: 'call.err.not_a_member',
  peer_unavailable: 'call.err.peer_unavailable',
  blocked: 'call.err.blocked',
  chat_restricted: 'call.err.chat_restricted',
} as const;

function describeError(error: unknown): string {
  if (error instanceof GatewayRequestError) {
    const code = error.code as keyof typeof callErrors | undefined;
    return socialCallMessages.t(code && Object.hasOwn(callErrors, code) ? callErrors[code] : 'call.err.generic');
  }
  return error instanceof Error ? error.message : socialCallMessages.t('call.err.generic');
}

const CAM_OFF_MANY_THRESHOLD = 5;
const PERMISSION_RESUME_GRACE_MS = 1_000;

function isPermissionDeniedError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.message === 'mic-permission-denied' ||
    err.name === 'NotAllowedError' ||
    err.name === 'PermissionDeniedError'
  );
}

function newAttempt(id: string | null, exit: Exit, cid?: string, video = false): Attempt {
  return { id, cid, exit, video, stream: null, mesh: null, peer: null, participants: null, early: [] };
}

function createTrialCall(publish: (view: CallView) => void, target?: CallTarget) {
  const rest = createSocialRest();
  let view = initialView;
  let closed = false;
  let selfId: string | null = null;
  let socket: ReturnType<typeof createRealtime> | null = null;
  let unsubscribe: (() => void)[] = [];
  let loading: AbortController | null = null;
  let friendsLoaded = false;
  let onlineTimer: ReturnType<typeof setTimeout> | undefined;
  let active: Attempt | null = null;
  let started = false;
  let requestingPermission = 0;
  let pendingBackground = false;
  let backgroundTimer: ReturnType<typeof setTimeout> | undefined;

  function clearBackgroundCheck() {
    pendingBackground = false;
    clearTimeout(backgroundTimer);
    backgroundTimer = undefined;
  }

  function scheduleBackgroundCheck() {
    if (closed || !active) {
      clearBackgroundCheck();
      return;
    }
    clearTimeout(backgroundTimer);
    backgroundTimer = setTimeout(() => {
      backgroundTimer = undefined;
      const shouldHangUp = pendingBackground && AppState.currentState === 'background';
      pendingBackground = false;
      if (!closed && shouldHangUp) finish('ended', socialCallMessages.t('call.endedHangup'));
    }, PERMISSION_RESUME_GRACE_MS);
  }

  function update(next: Partial<CallView>) {
    if (closed) return;
    view = { ...view, ...next };
    publish(view);
  }

  const isCurrent = (call: Attempt) => !closed && active === call;

  function exitCall(id: string, exit: Exit, preferRest = false, owner = selfId) {
    if (!preferRest && socket?.send({ t: exit === 'leave' ? 'call.leave' : 'call.decline', callId: id })) return;
    void currentUser().then((user) => {
      if (user?.userId !== owner) return;
      return exit === 'leave' ? rest.leaveCall(id) : rest.declineCall(id);
    }).catch(() => undefined);
  }

  function finish(status: 'ended' | 'error', detail: string, tellGateway = true, preferRest = false) {
    const call = active;
    if (!call) return;
    active = null;
    clearBackgroundCheck();
    clearTimeout(call.connectTimer);
    clearInterval(call.statsTimer);
    try {
      call.mesh?.leave();
    } finally {
      stopMicrophone(call.stream);
      void restoreCallAudio();
      if (tellGateway && call.id) exitCall(call.id, call.exit, preferRest);
      update({
        status,
        detail,
        lastCallId: call.id ?? view.lastCallId,
        muted: false,
        camOn: true,
        camAvailable: false,
        speaker: false,
        listenOnly: false,
        relayOff: false,
        streams: {},
        localStream: null,
        frontCamera: false,
      });
    }
  }

  function applyParticipants(call: Attempt, participants: CallParticipant[]) {
    call.participants = participants;
    const ids = participants.filter((p) => p.state === 'joined').map((p) => p.userId);
    const peer = participants.find(p => p.userId !== selfId && p.state === 'joined')
      ?? participants.find(p => p.userId !== selfId);
    if (peer) {
      const patch: Partial<CallView> = {};
      if (!view.peerName) patch.peerName = peer.displayName;
      if (peer.userId !== selfId && !view.peerId) patch.peerId = peer.userId;
      if (patch.peerName || patch.peerId) update(patch);
    }
    if (call.video) update({ streams: Object.fromEntries(Object.entries(view.streams).filter(([id]) => ids.includes(id))) });
    if (call.video && call.stream && ids.length >= CAM_OFF_MANY_THRESHOLD && view.camOn) {
      toggleCameraTrack(call.stream, false);
      update({ camOn: false, detail: socialCallMessages.t('call.camOffMany') });
    }
    if (ids.some((id) => id !== selfId) && view.status === 'calling') {
      update({ status: 'connecting', detail: socialCallMessages.t('call.connecting') });
      timeConnection(call);
    }
    if (call.mesh) call.mesh.setParticipants(ids);
  }

  function receiveCallFrame(call: Attempt, frame: CallFrame) {
    if (!call.id) {
      if (call.early.length < 64) call.early.push(frame);
      return;
    }
    if (frame.callId !== call.id) return;
    if (frame.t === 'call.end') {
      finish('ended', socialCallMessages.t(endDetailKeys[frame.reason]), false);
    } else if (frame.t === 'call.state') {
      applyParticipants(call, frame.participants);
    } else if (call.receiveSignal) {
      call.receiveSignal(frame.from, frame.data);
    } else if (call.early.length < 64) {
      call.early.push(frame);
    }
  }

  function onFrame(frame: WsServerFrame) {
    if (frame.t === 'call.invite') {
      if (active?.id === frame.callId) return;
      if (active) {
        exitCall(frame.callId, 'decline');
        return;
      }
      active = newAttempt(frame.callId, 'decline', frame.cid, frame.kind === 'video');
      update({
        status: 'ringing',
        detail: socialCallMessages.t('call.incoming'),
        peerName: frame.from.displayName,
        peerId: frame.from.id,
        lastCallId: frame.callId,
        muted: false,
        camOn: active.video,
        camAvailable: false,
        speaker: active.video,
        stats: null,
        video: active.video,
      });
    } else if (active && (frame.t === 'call.state' || frame.t === 'call.signal' || frame.t === 'call.end')) {
      try {
        receiveCallFrame(active, frame);
      } catch (error) {
        finish('error', describeError(error));
      }
    }
  }

  function closeSocket() {
    clearTimeout(onlineTimer);
    unsubscribe.forEach((off) => off());
    unsubscribe = [];
    socket?.close();
    socket = null;
  }

  function ready() {
    if (active || !friendsLoaded || socket?.state !== 'online') return;
    if (target?.callId) {
      active = newAttempt(target.callId, 'decline', undefined, target.video);
      update({ status: 'ringing', detail: null, video: target.video, lastCallId: target.callId });
      if (target.accept) update({ status: 'prepare', detail: null, video: target.video, lastCallId: target.callId });
    } else if (target?.conversationId && !started) {
      started = true;
      update({ status: 'prepare', detail: null, video: target.video });
      void rest.getConversation(target.conversationId).then((conversation) => {
        if (closed || active) return;
        update({
          peerName: conversation.peer?.displayName ?? conversation.title ?? null,
          peerId: conversation.peer?.id ?? null,
        });
      }).catch(() => undefined);
    } else {
      update({ status: 'ready', detail: null });
    }
  }

  function openSocket(owner: string) {
    const ws = createRealtime({
      ...appRealtimeDefaults(),
      getToken: () => session.getAccountToken(owner),
      refreshToken: async () => {
        if ((await currentUser())?.userId !== owner) return null;
        return await session.handleUnauthorized() ? session.getAccountToken(owner) : null;
      },
    });
    socket = ws;
    unsubscribe = [
      ws.on(onFrame),
      ws.onState((state) => {
        if (state === 'online') {
          clearTimeout(onlineTimer);
          ready();
        } else if (state === 'reconnecting') {
          if (active) finish('error', socialCallMessages.t('call.endedError'));
          else update({ status: 'loading', detail: socialCallMessages.t('call.connecting') });
        }
      }),
      ws.onNotice((notice) => {
        const signedOut = notice === 'signed_out';
        const detail = signedOut
          ? pickText('Phiên đăng nhập đã hết hạn.', 'Your session expired.')
          : socialCallMessages.t('call.err.generic');
        finish('error', detail);
        loading?.abort();
        closeSocket();
        update({ status: signedOut ? 'signed-out' : 'error', detail });
      }),
    ];
    onlineTimer = setTimeout(() => {
      if (ws.state !== 'online' && !active) {
        update({ status: 'error', detail: socialCallMessages.t('call.err.generic') });
      }
    }, 15_000);
    ws.connect();
  }

  async function refresh() {
    if (closed || active) return;
    loading?.abort();
    const request = new AbortController();
    loading = request;
    closeSocket();
    selfId = null;
    friendsLoaded = false;
    started = false;
    update(initialView);
    try {
      const user = await currentUser();
      if (request.signal.aborted) return;
      if (user?.kind !== 'account') {
        update({ status: 'signed-out', detail: pickText('Đăng nhập tài khoản để gọi thử.', 'Sign in with an account to make calls.') });
        return;
      }
      selfId = user.userId;
      const me = await rest.getSocialMe(request.signal);
      if (request.signal.aborted) return;
      if (me.chatAvailable === false || me.ineligible) {
        update({ status: 'error', detail: pickText('Mở Tin nhắn để kiểm tra điều kiện gọi.', 'Open Messages to check call eligibility.') });
        return;
      }
      openSocket(user.userId);
      const friends = target ? [] : (await rest.listFriends(undefined, request.signal)).friends;
      if (request.signal.aborted) return;
      friendsLoaded = true;
      update({ friends: friends.map(({ id, displayName }) => ({ id, name: displayName })) });
      ready();
    } catch (error) {
      if (!request.signal.aborted && !active) update({ status: 'error', detail: describeError(error) });
    }
  }

  async function attachMicrophone(call: Attempt, listenOnly = false) {
    if (listenOnly) {
      call.stream = null;
      void setSpeakerphone(call.video);
      update({ camAvailable: false, camOn: false, speaker: call.video, listenOnly: true, localStream: null, frontCamera: false });
      return true;
    }
    if (Platform.OS === 'android') {
      const permissions = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
      const requested = call.video ? [...permissions, PermissionsAndroid.PERMISSIONS.CAMERA] : permissions;
      requestingPermission += 1;
      const result = await PermissionsAndroid.requestMultiple(requested).finally(() => {
        requestingPermission -= 1;
        if (requestingPermission === 0 && pendingBackground && isCurrent(call)) {
          scheduleBackgroundCheck();
        }
      });
      if (result[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] !== PermissionsAndroid.RESULTS.GRANTED) {
        throw new Error('mic-permission-denied');
      }
      if (call.video && result[PermissionsAndroid.PERMISSIONS.CAMERA] !== PermissionsAndroid.RESULTS.GRANTED) {
        update({ detail: socialCallMessages.t('call.camDenied') });
      }
    }
    if (!isCurrent(call)) return false;
    let stream: NativeStream;
    try {
      stream = await openMicrophone(call.video);
    } catch (err) {
      if (isPermissionDeniedError(err)) throw new Error('mic-permission-denied');
      throw err;
    }
    if (!isCurrent(call)) {
      stopMicrophone(stream);
      return false;
    }
    call.stream = stream;
    const camera = stream.getVideoTracks()[0];
    const camAvailable = Boolean(camera);
    void setSpeakerphone(call.video);
    update({
      camAvailable,
      camOn: camAvailable,
      speaker: call.video,
      listenOnly: false,
      localStream: stream,
      frontCamera: camera?.getSettings().facingMode === 'user',
    });
    return true;
  }

  function handleMediaError(call: Attempt, error: unknown) {
    if (isPermissionDeniedError(error)) {
      if (active !== call) return;
      active = null;
      clearBackgroundCheck();
      stopMicrophone(call.stream);
      update({
        status: 'denied',
        detail: socialCallMessages.t('call.deniedBody'),
        muted: false,
        camOn: false,
        camAvailable: false,
        speaker: false,
        listenOnly: false,
        streams: {},
        localStream: null,
        frontCamera: false,
      });
      return;
    }
    finish('error', describeError(error));
  }

  async function connectMedia(call: Attempt, id: string, info: CallJoinInfo, stream: NativeStream | null) {
    if (info.mode !== 'mesh') throw new Error(socialCallMessages.t('call.err.generic'));
    const ws = socket;
    if (!ws || !selfId) throw new Error(socialCallMessages.t('call.endedError'));
    const ice = await rest.getIceServers(id).catch(() => null);
    if (!isCurrent(call)) return;
    // Gateway có thể trả STUN khi nhà cung cấp TURN lỗi ở lần cấp tiếp theo.
    const hasJoinRelay = info.iceServers.some(server => [server.urls].flat().some(url => /^turns?:/i.test(url)));
    const useFreshIce = ice && ice.iceServers.length > 0 && (ice.relayAvailable || !hasJoinRelay);
    const iceServers = useFreshIce ? ice.iceServers : info.iceServers;
    if (ice?.relayAvailable === false && !hasJoinRelay) update({ relayOff: true });
    const descriptions = new Set<string>();
    const pendingIce = new Map<string, Signal['data'][]>();
    const mesh = new MeshTransport({
      selfId,
      createPc: (_config, peerId) => {
        const pc = createNativePeer({ iceServers });
        call.peer = pc;
        descriptions.delete(peerId);
        pendingIce.delete(peerId);
        return pc;
      },
      send: (to, data) => {
        if (!isCurrent(call)) return;
        if (data.candidate && !descriptions.has(to)) {
          const queued = pendingIce.get(to) ?? [];
          if (queued.length < 64) queued.push(data);
          pendingIce.set(to, queued);
          return;
        }
        ws.send({ t: 'call.signal', callId: id, to, data });
        if (data.description && !descriptions.has(to)) {
          descriptions.add(to);
          for (const candidate of pendingIce.get(to) ?? []) ws.send({ t: 'call.signal', callId: id, to, data: candidate });
          pendingIce.delete(to);
        }
      },
      onSignal: (receive) => {
        call.receiveSignal = receive;
        for (const frame of call.early.splice(0)) {
          if (frame.t === 'call.signal' && frame.callId === id) receive(frame.from, frame.data);
        }
        return () => { call.receiveSignal = undefined; };
      },
    });
    // MeshTransport chỉ cần getTracks từ stream của react-native-webrtc.
    const mediaStream = (stream ?? { getTracks: () => [] }) as unknown as Parameters<MeshTransport['join']>[1];
    await mesh.join(info, mediaStream);
    if (!isCurrent(call)) {
      mesh.leave();
      return;
    }
    call.mesh = mesh;
    mesh.on('track', ({ userId, stream: remote }) => {
      if (isCurrent(call) && call.video) {
        update({ streams: { ...view.streams, [userId]: remote as unknown as NativeStream } });
      }
    });
    mesh.on('participants', (participants) => {
      if (!isCurrent(call)) return;
      if (participants.some((peer) => peer.state === 'connected')) {
        clearTimeout(call.connectTimer);
        call.connectTimer = undefined;
        update({ status: 'connected', detail: null });
      } else if (participants.some((peer) => peer.state === 'unstable')) {
        finish('error', socialCallMessages.t('call.endedError'));
      }
    });
    mesh.on('stats', ({ relaySeconds }) => {
      if (isCurrent(call) && relaySeconds % 15 === 0) void rest.reportCallStats(id, relaySeconds).catch(() => undefined);
    });
    call.statsTimer = setInterval(() => {
      const peer = call.peer;
      if (!peer) return;
      void readAudioStats(peer).then((stats) => {
        if (!isCurrent(call) || call.peer !== peer) return;
        update({ stats });
        console.info(`CuTitCall bytesSent=${stats.bytesSent} bytesReceived=${stats.bytesReceived}`);
      }).catch(() => undefined);
    }, 2_000);
    if (call.participants) applyParticipants(call, call.participants);
  }

  function timeConnection(call: Attempt) {
    clearTimeout(call.connectTimer);
    call.connectTimer = setTimeout(() => {
      if (isCurrent(call)) finish('error', socialCallMessages.t('call.endedTimeout'));
    }, 25_000);
  }

  async function startCall(friendId?: string, conversationId?: string, video = false, listenOnly = false) {
    if (active || socket?.state !== 'online') return;
    const friend = view.friends.find((candidate) => candidate.id === friendId);
    if (!friend && !conversationId) return;
    const call = newAttempt(null, 'leave', conversationId, video);
    const owner = selfId;
    active = call;
    update({
      status: 'calling',
      detail: socialCallMessages.t('call.connecting'),
      peerName: friend?.name ?? view.peerName ?? null,
      peerId: friend?.id ?? view.peerId ?? null,
      lastCallId: null,
      muted: false,
      camOn: video && !listenOnly,
      camAvailable: false,
      speaker: video,
      listenOnly,
      relayOff: false,
      stats: null,
      video,
      streams: {},
      localStream: null,
      frontCamera: false,
    });
    try {
      const conversation = conversationId ? await rest.getConversation(conversationId) : await rest.createDm(friend!.id);
      if (!isCurrent(call)) return;
      update({
        peerName: conversation.peer?.displayName ?? conversation.title ?? friend?.name ?? null,
        peerId: conversation.peer?.id ?? friend?.id ?? view.peerId ?? null,
      });
      if (!isCurrent(call) || !await attachMicrophone(call, listenOnly)) return;
      const result = await rest.startCall({ conversationId: conversation.id, kind: video ? 'video' : 'voice' });
      if (!isCurrent(call)) {
        exitCall(result.callId, 'leave', true, owner);
        return;
      }
      call.id = result.callId;
      update({ lastCallId: result.callId });
      for (const frame of call.early.splice(0)) {
        if (!isCurrent(call)) return;
        receiveCallFrame(call, frame);
      }
      if (isCurrent(call)) await connectMedia(call, result.callId, result.join, call.stream);
    } catch (error) {
      if (isCurrent(call)) handleMediaError(call, error);
    }
  }

  async function accept(listenOnly = false) {
    let call = active;
    let id = call?.id;
    if (!call && target?.callId && (view.status === 'prepare' || view.status === 'denied')) {
      call = newAttempt(target.callId, 'decline', undefined, view.video);
      active = call;
      id = call.id;
    }
    if (!call || !id || (view.status !== 'ringing' && view.status !== 'prepare' && view.status !== 'denied') || socket?.state !== 'online') return;
    update({ status: 'connecting', detail: socialCallMessages.t('call.connecting'), listenOnly, relayOff: false });
    const owner = selfId;
    try {
      if (!await attachMicrophone(call, listenOnly)) return;
      call.exit = 'leave';
      timeConnection(call);
      const result = await rest.joinCall(id);
      if (!isCurrent(call)) {
        exitCall(id, 'leave', true, owner);
        return;
      }
      call.participants ??= result.participants;
      applyParticipants(call, call.participants);
      await connectMedia(call, id, result.join, call.stream);
    } catch (error) {
      if (isCurrent(call)) handleMediaError(call, error);
    }
  }

  function begin(listenOnly = false, overrideVideo?: boolean) {
    const nextVideo = overrideVideo ?? view.video;
    if (overrideVideo !== undefined) update({ video: overrideVideo });
    if (target?.callId) {
      void accept(listenOnly);
    } else if (target?.conversationId) {
      void startCall(undefined, target.conversationId, nextVideo, listenOnly);
    }
  }

  function switchToVideo() {
    if (view.status === 'prepare' || view.status === 'denied') {
      update({ video: true });
      return;
    }
    const cid = active?.cid ?? target?.conversationId;
    if (!cid || view.video) return;
    finish('ended', '', true);
    void startCall(undefined, cid, true, false);
  }

  return {
    refresh,
    startCall,
    accept,
    begin,
    switchToVideo,
    decline() {
      if (view.status === 'ringing' || view.status === 'prepare') finish('ended', socialCallMessages.t('call.endedDeclined'));
    },
    hangUp() {
      finish('ended', socialCallMessages.t('call.endedHangup'));
    },
    toggleMute() {
      if (!active?.stream) return;
      const muted = !view.muted;
      active.stream.getAudioTracks().forEach((track) => { track.enabled = !muted; });
      update({ muted });
    },
    toggleCamera() {
      if (!active?.stream || !view.camAvailable) return;
      const next = !view.camOn;
      toggleCameraTrack(active.stream, next);
      update({ camOn: next });
    },
    async switchCamera() {
      const call = active;
      if (!call?.stream || !view.camAvailable || !view.camOn || call.switchingCamera) return;
      call.switchingCamera = true;
      try {
        const frontCamera = await switchCameraTrack(call.stream);
        if (isCurrent(call)) update({ frontCamera });
      } catch {
        if (isCurrent(call)) update({ detail: socialCallMessages.t('call.flipFail') });
      } finally {
        call.switchingCamera = false;
      }
    },
    toggleSpeaker() {
      const next = !view.speaker;
      update({ speaker: next });
      void setSpeakerphone(next);
    },
    onAppState(state: AppStateStatus) {
      if (state === 'active') {
        clearBackgroundCheck();
        return;
      }
      if (state !== 'background' || !active) return;
      if (requestingPermission > 0) {
        pendingBackground = true;
        return;
      }
      finish('ended', socialCallMessages.t('call.endedHangup'));
    },
    close() {
      closed = true;
      loading?.abort();
      clearBackgroundCheck();
      finish('ended', '', true, true);
      closeSocket();
    },
  };
}

export function useTrialCall(target?: CallTarget): CallView & {
  refresh(): void;
  startCall(friendId: string): void;
  accept(): void;
  begin(listenOnly?: boolean, overrideVideo?: boolean): void;
  switchToVideo(): void;
  decline(): void;
  hangUp(): void;
  toggleMute(): void;
  toggleCamera(): void;
  switchCamera(): void;
  toggleSpeaker(): void;
} {
  const [view, setView] = useState<CallView>(initialView);
  const controller = useRef<ReturnType<typeof createTrialCall> | null>(null);
  useEffect(() => {
    const trial = createTrialCall(setView, target);
    controller.current = trial;
    void trial.refresh();
    const off = session.onUserChange(() => { trial.hangUp(); void trial.refresh(); });
    const app = AppState.addEventListener('change', state => { trial.onAppState(state); });
    return () => {
      controller.current = null;
      app.remove();
      off();
      trial.close();
    };
  }, []);
  return {
    ...view,
    refresh: () => { void controller.current?.refresh(); },
    startCall: (id) => { void controller.current?.startCall(id); },
    accept: () => { void controller.current?.accept(); },
    begin: (listenOnly, overrideVideo) => controller.current?.begin(listenOnly, overrideVideo),
    switchToVideo: () => controller.current?.switchToVideo(),
    decline: () => controller.current?.decline(),
    hangUp: () => controller.current?.hangUp(),
    toggleMute: () => controller.current?.toggleMute(),
    toggleCamera: () => controller.current?.toggleCamera(),
    switchCamera: () => { void controller.current?.switchCamera(); },
    toggleSpeaker: () => controller.current?.toggleSpeaker(),
  };
}
