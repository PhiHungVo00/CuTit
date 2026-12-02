import type { CallJoinInfo } from '@vietlearning/contracts/api';
import type { CallTransport, PcLike } from './CallTransport';
import { MeshTransport, type MeshDeps } from './MeshTransport';

/** Phần màn gọi cấp cho transport: báo hiệu qua WebSocket của Gateway */
export type TransportDeps = Pick<MeshDeps, 'selfId' | 'send' | 'onSignal'>;
export type TransportFactory = (info: CallJoinInfo, deps: TransportDeps) => CallTransport | Promise<CallTransport>;

/**
 * Chọn transport theo `info.mode` (spec 7.4). Hiện chỉ có `mesh`; khi Gateway chuyển sang SFU, thêm nhánh `sfu` ở ĐÂY
 * (LiveKit nạp lười), màn gọi không đổi.
 */
export const createTransport: TransportFactory = (info, deps) => {
  if (info.mode === 'mesh') {
    if (typeof RTCPeerConnection === 'undefined') throw new Error('unsupported');
    return new MeshTransport({ ...deps, createPc: (cfg) => new RTCPeerConnection(cfg as RTCConfiguration) as unknown as PcLike });
  }
  throw new Error('unsupported');
};
