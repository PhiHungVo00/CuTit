// Đồng bộ từ apps/mfe-social/src/call/transport khi cập nhật giao thức gọi.
import type { CallJoinInfo } from '@vietlearning/contracts/api';
import type { CallTransport, CallTransportEvents, PcLike, PeerInfo, PeerState, TransportState } from './CallTransport';
import { PerfectPeer } from './perfectNegotiation';
import { qualityPolicy } from './qualityPolicy';

/** Sau chừng này mà cặp vẫn chưa nối lại được thì báo "Mạng của <tên> không ổn" (spec 7.2) */
export const UNSTABLE_AFTER_MS = 15_000;
const STATS_EVERY_MS = 5000;
const PENDING_TTL_MS = 30_000;
const PENDING_MAX_PER_PEER = 20;
const PENDING_MAX_PEERS = 10;
/** Bên polite chờ offer đầu của bên impolite chừng này; quá hạn thì tự gắn track và gửi offer (không để cặp câm vĩnh viễn) */
export const FIRST_OFFER_WAIT_MS = 5_000;

export interface MeshDeps {
  selfId: string;
  /** Gửi dữ liệu báo hiệu (SDP/ICE) tới một thành viên qua khung `call.signal` */
  send: (to: string, data: Record<string, unknown>) => void;
  /** Nghe `call.signal` đến; trả hàm gỡ */
  onSignal: (fn: (from: string, data: Record<string, unknown>) => void) => () => void;
  /** Tạo RTCPeerConnection (test thay bằng bản giả) */
  createPc: (config: { iceServers: unknown[] }, peerId: string) => PcLike;
}

interface Link {
  pc: PcLike;
  peer: PerfectPeer;
  state: PeerState;
  restarted: boolean;
  /** Đã gắn track cục bộ vào kết nối chưa (bên polite gắn muộn, sau offer đầu của bên kia) */
  attached: boolean;
  firstOfferTimer: ReturnType<typeof setTimeout> | null;
  timer: ReturnType<typeof setTimeout> | null;
}

type Listeners = { [E in keyof CallTransportEvents]: Set<(p: CallTransportEvents[E]) => void> };

/**
 * Mesh P2P: mỗi cặp người một RTCPeerConnection (N người => N(N-1)/2 kết nối). Người có userId NHỎ HƠN là impolite
 * và là bên DUY NHẤT gửi offer đầu của cặp: bên polite chỉ gắn track sau khi nhận offer đó, nên track của họ đi trong answer
 * (tránh hai offer đụng độ khi vào nhóm đồng thời, làm hai đầu ICE kẹt và mất tiếng).
 * Một cặp lỗi không làm hỏng cặp khác. Không giữ/đóng track của người gọi: chủ của stream là màn gọi.
 */
export class MeshTransport implements CallTransport {
  private links = new Map<string, Link>();
  private listeners: Listeners = { participants: new Set(), track: new Set(), state: new Set(), stats: new Set() };
  private iceServers: unknown[] = [];
  private local: MediaStream | null = null;
  private offSignal: (() => void) | null = null;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private relaySeconds = 0;
  private n = 2;
  /** Báo hiệu từ người CHƯA có kết nối (call.state chậm hơn offer): giữ tạm rồi phát lại khi tạo kết nối */
  private pending = new Map<string, { at: number; data: Record<string, unknown> }[]>();
  private open = false;

  constructor(private readonly deps: MeshDeps) {}

  on<E extends keyof CallTransportEvents>(ev: E, cb: (p: CallTransportEvents[E]) => void): () => void {
    const set = this.listeners[ev] as Set<(p: CallTransportEvents[E]) => void>;
    set.add(cb);
    return () => void set.delete(cb);
  }

  private emit<E extends keyof CallTransportEvents>(ev: E, payload: CallTransportEvents[E]) {
    (this.listeners[ev] as Set<(p: CallTransportEvents[E]) => void>).forEach((fn) => fn(payload));
  }

  async join(info: CallJoinInfo, local: MediaStream): Promise<void> {
    if (info.mode !== 'mesh') throw new Error('MeshTransport chỉ dùng cho cuộc gọi mesh');
    this.iceServers = info.iceServers;
    this.local = local;
    this.open = true;
    this.setState('connecting');
    this.offSignal = this.deps.onSignal((from, data) => this.onSignal(from, data));
    this.statsTimer = setInterval(() => void this.sampleRelay(), STATS_EVERY_MS);
    this.setState('active');
  }

  private onSignal(from: string, data: Record<string, unknown>) {
    const link = this.links.get(from);
    if (link) return void link.peer.handleSignal(data);
    const now = Date.now();
    for (const [id, list] of this.pending) {
      const fresh = list.filter((x) => now - x.at < PENDING_TTL_MS);
      if (fresh.length) this.pending.set(id, fresh);
      else this.pending.delete(id);
    }
    const list = this.pending.get(from) ?? [];
    if (list.length >= PENDING_MAX_PER_PEER || (!this.pending.has(from) && this.pending.size >= PENDING_MAX_PEERS)) return;
    list.push({ at: now, data });
    this.pending.set(from, list);
  }

  setParticipants(userIds: string[]): void {
    if (!this.open) return;
    const others = new Set(userIds.filter((u) => u !== this.deps.selfId));
    for (const [id, link] of this.links)
      if (!others.has(id)) {
        this.dispose(link);
        this.links.delete(id);
      }
    for (const id of others)
      if (!this.links.has(id)) {
        const link = this.createLink(id);
        this.links.set(id, link);
        const early = this.pending.get(id);
        this.pending.delete(id);
        for (const x of early ?? []) if (Date.now() - x.at < PENDING_TTL_MS) void link.peer.handleSignal(x.data);
      }
    this.n = others.size + 1;
    this.setQuality(this.n);
    this.emitParticipants();
  }

  private createLink(peerId: string): Link {
    const pc = this.deps.createPc({ iceServers: this.iceServers }, peerId);
    const polite = this.deps.selfId > peerId; // userId nhỏ hơn là impolite
    const link: Link = {
      pc,
      state: 'connecting',
      restarted: false,
      attached: false,
      firstOfferTimer: null,
      timer: null,
      peer: new PerfectPeer(pc, { polite, send: (data) => this.deps.send(peerId, data), onRemoteOffer: () => this.attach(link, true) })
    };
    pc.ontrack = (e) => {
      const stream = e.streams[0] as MediaStream | undefined;
      if (stream) this.emit('track', { userId: peerId, stream });
    };
    pc.onconnectionstatechange = () => this.onConn(peerId, link);
    if (polite) {
      // Chờ offer đầu của bên impolite; quá hạn thì tự gửi để cặp không kẹt
      link.firstOfferTimer = setTimeout(() => {
        link.firstOfferTimer = null;
        if (this.links.get(peerId) === link) this.attach(link);
      }, FIRST_OFFER_WAIT_MS);
    } else this.attach(link);
    return link;
  }

  /** Thêm track SAU khi gắn onnegotiationneeded (PerfectPeer đã gắn) để kích hoạt thương lượng đầu (chỉ bên impolite) */
  private attach(link: Link, fromRemoteOffer = false) {
    if (link.attached) return;
    link.attached = true;
    if (link.firstOfferTimer) clearTimeout(link.firstOfferTimer);
    link.firstOfferTimer = null;
    const tracks = this.local?.getTracks() ?? [];
    for (const t of tracks) link.pc.addTrack(t as never, this.local as never);
    // Từ offer của bên kia mà không có track: answer tự là recvonly, không thêm transceiver (sẽ gây thương lượng lại)
    if (!tracks.length && !fromRemoteOffer) link.pc.addTransceiver?.('audio', { direction: 'recvonly' }); // chỉ nghe: vẫn nhận được tiếng
  }

  private onConn(peerId: string, link: Link) {
    const s = link.pc.connectionState;
    if (s === 'connected') {
      this.clearTimer(link);
      link.restarted = false;
      this.setPeer(link, 'connected');
    } else if (s === 'failed') {
      if (!link.restarted) {
        link.restarted = true;
        link.pc.restartIce();
      }
      if (!link.timer)
        link.timer = setTimeout(() => {
          link.timer = null;
          if (this.links.get(peerId) === link && link.pc.connectionState !== 'connected') this.setPeer(link, 'unstable');
        }, UNSTABLE_AFTER_MS);
    }
  }

  private setPeer(link: Link, state: PeerState) {
    if (link.state === state) return;
    link.state = state;
    this.emitParticipants();
  }

  private emitParticipants() {
    const list: PeerInfo[] = [...this.links].map(([userId, l]) => ({ userId, state: l.state }));
    this.emit('participants', list);
  }

  async replaceVideoTrack(track: MediaStreamTrack): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (const link of this.links.values())
      for (const sender of link.pc.getSenders()) if (sender.track?.kind === 'video' && sender.replaceTrack) jobs.push(sender.replaceTrack(track as never).catch(() => undefined));
    await Promise.all(jobs);
    this.setQuality(this.n);
  }

  setQuality(nParticipants: number): void {
    this.n = nParticipants;
    for (const link of this.links.values())
      for (const sender of link.pc.getSenders()) {
        const kind = sender.track?.kind === 'video' ? 'video' : 'audio';
        const q = qualityPolicy(nParticipants, kind);
        const params = sender.getParameters();
        const enc: Record<string, unknown> = params.encodings?.[0] ?? {};
        enc.maxBitrate = q.maxBitrate;
        if (kind === 'video' && q.height && q.fps) {
          const captured = sender.track?.getSettings?.().height ?? q.height;
          enc.scaleResolutionDownBy = Math.max(1, captured / q.height);
          enc.maxFramerate = q.fps;
        }
        void sender.setParameters({ ...params, encodings: [enc, ...(params.encodings?.slice(1) ?? [])] }).catch(() => undefined);
      }
  }

  private async sampleRelay() {
    let relayed = false;
    for (const link of this.links.values()) {
      try {
        const report = await link.pc.getStats();
        for (const r of report.values()) {
          if (r.type !== 'transport' || typeof r.selectedCandidatePairId !== 'string') continue;
          const pair = report.get(r.selectedCandidatePairId);
          const cand = pair && typeof pair.localCandidateId === 'string' ? report.get(pair.localCandidateId) : undefined;
          if (cand?.candidateType === 'relay') relayed = true;
        }
      } catch {
        /* getStats lỗi: bỏ qua mẫu này */
      }
    }
    if (relayed && this.open) {
      this.relaySeconds += STATS_EVERY_MS / 1000;
      this.emit('stats', { relaySeconds: this.relaySeconds });
    }
  }

  private clearTimer(link: Link) {
    if (link.timer) clearTimeout(link.timer);
    link.timer = null;
  }

  private dispose(link: Link) {
    this.clearTimer(link);
    if (link.firstOfferTimer) clearTimeout(link.firstOfferTimer);
    link.firstOfferTimer = null;
    link.peer.close();
    link.pc.onconnectionstatechange = null;
    link.pc.ontrack = null;
    link.pc.onnegotiationneeded = null;
    link.pc.onicecandidate = null;
    try {
      link.pc.close();
    } catch {
      /* đã đóng */
    }
  }

  private setState(s: TransportState) {
    this.emit('state', s);
  }

  leave(): void {
    this.open = false;
    this.offSignal?.();
    this.offSignal = null;
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.statsTimer = null;
    for (const link of this.links.values()) this.dispose(link);
    this.links.clear();
    this.pending.clear();
    this.local = null;
    this.setState('closed');
  }
}
