/** Bản giả RTCPeerConnection cho test (KHÔNG vào bundle: chỉ test import). Mô phỏng đúng máy trạng thái SDP, gồm rollback ngầm. */
import type { PcLike } from './CallTransport';

export class FakeSender {
  params: { encodings: Record<string, unknown>[] } = { encodings: [{}] };
  setParameters = (p: { encodings: Record<string, unknown>[] }) => {
    this.params = p;
    return Promise.resolve();
  };
  getParameters = () => this.params;
  replaceTrack = (t: { kind: string; getSettings?: () => { height?: number } }) => {
    this.track = t;
    return Promise.resolve();
  };
  constructor(public track: { kind: string; getSettings?: () => { height?: number } }) {}
}

let seq = 0;
export class FakePc implements PcLike {
  signalingState = 'stable';
  connectionState = 'new';
  localDescription: { type: string; sdp?: string } | null = null;
  remoteDescription: { type: string; sdp?: string } | null = null;
  onnegotiationneeded: (() => void) | null = null;
  onicecandidate: ((e: { candidate: unknown }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  ontrack: ((e: { streams: unknown[]; track: unknown }) => void) | null = null;
  senders: FakeSender[] = [];
  restartIceCalls = 0;
  offersMade = 0;
  rollbacks = 0;
  closed = false;
  stats = new Map<string, Record<string, unknown>>();
  constructor(public config?: unknown) {}
  async setLocalDescription(d?: { type: string; sdp?: string }) {
    if (d?.type === 'rollback') {
      this.rollbacks++;
      this.signalingState = 'stable';
      this.localDescription = null;
      return;
    }
    if (this.signalingState === 'have-remote-offer') {
      this.localDescription = { type: 'answer', sdp: `answer-${++seq}` };
      this.signalingState = 'stable';
    } else {
      this.offersMade++;
      this.localDescription = { type: 'offer', sdp: `offer-${++seq}` };
      this.signalingState = 'have-local-offer';
    }
  }
  async setRemoteDescription(d: { type: string; sdp?: string }) {
    if (d.type === 'offer') {
      if (this.signalingState === 'have-remote-offer') throw new Error('offer thứ hai khi đã có offer');
      if (this.signalingState === 'have-local-offer') this.rollbacks++;
      this.signalingState = 'have-remote-offer'; // từ have-local-offer: rollback ngầm như trình duyệt
      this.localDescription = null;
    } else {
      if (this.signalingState !== 'have-local-offer') throw new Error('answer sai trạng thái: ' + this.signalingState);
      this.signalingState = 'stable';
    }
    this.remoteDescription = d;
  }
  async addIceCandidate() {}
  addTrack(track: { kind: string; getSettings?: () => { height?: number } }) {
    const s = new FakeSender(track);
    // Như trình duyệt: addTrack giữa lúc có offer của bên kia dùng lại transceiver cùng loại vừa nhận => không cần thương lượng lại
    const reused = this.signalingState === 'have-remote-offer' && !this.senders.some((x) => x.track.kind === track.kind);
    this.senders.push(s);
    if (!reused) queueMicrotask(() => this.onnegotiationneeded?.());
    return s;
  }
  getSenders() {
    return this.senders;
  }
  getStats() {
    return Promise.resolve(this.stats);
  }
  restartIce() {
    this.restartIceCalls++;
  }
  close() {
    this.closed = true;
    this.connectionState = 'closed';
  }
  setConn(s: string) {
    this.connectionState = s;
    this.onconnectionstatechange?.();
  }
}

export const flush = async (n = 60) => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};
