import type { CallJoinInfo } from '@vietlearning/contracts/api';
import type { CallTransport, CallTransportEvents, PeerInfo, TransportState } from './CallTransport';

/**
 * Bản giả của CallTransport cho test màn gọi (KHÔNG nằm trong bundle: chỉ test import).
 * `FakeSfuTransport` giả bản SFU: bộ test hợp đồng của màn gọi chạy với cả hai => màn gọi chỉ dùng giao diện chung (spec 7.4).
 */
type Listeners = { [E in keyof CallTransportEvents]: Set<(p: CallTransportEvents[E]) => void> };

export class FakeTransport implements CallTransport {
  joinedWith: CallJoinInfo | null = null;
  local: MediaStream | null = null;
  joins = 0;
  leaves = 0;
  quality: number[] = [];
  peers: string[] = [];
  private l: Listeners = { participants: new Set(), track: new Set(), state: new Set(), stats: new Set() };

  constructor(private readonly mode: 'mesh' | 'sfu' = 'mesh') {}

  on<E extends keyof CallTransportEvents>(ev: E, cb: (p: CallTransportEvents[E]) => void) {
    const set = this.l[ev] as Set<(p: CallTransportEvents[E]) => void>;
    set.add(cb);
    return () => void set.delete(cb);
  }
  emit<E extends keyof CallTransportEvents>(ev: E, p: CallTransportEvents[E]) {
    (this.l[ev] as Set<(p: CallTransportEvents[E]) => void>).forEach((fn) => fn(p));
  }
  async join(info: CallJoinInfo, local: MediaStream) {
    if (info.mode !== this.mode) throw new Error('sai chế độ');
    this.joinedWith = info;
    this.local = local;
    this.joins++;
    this.emit('state', 'active' as TransportState);
  }
  leave() {
    this.leaves++;
    this.emit('state', 'closed');
  }
  setQuality(n: number) {
    this.quality.push(n);
  }
  setParticipants(ids: string[]) {
    this.peers = ids;
  }
  simulatePeers(list: PeerInfo[]) {
    this.emit('participants', list);
  }
}

export class FakeSfuTransport extends FakeTransport {
  constructor() {
    super('sfu');
  }
  /** SFU: máy chủ lo danh sách người, không cần màn gọi báo từng người */
  override setParticipants() {}
}
