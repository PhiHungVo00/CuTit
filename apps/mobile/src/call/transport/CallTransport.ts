// Đồng bộ từ apps/mfe-social/src/call/transport khi cập nhật giao thức gọi.
import type { CallJoinInfo } from '@vietlearning/contracts/api';

/**
 * Lớp trừu tượng truyền media của cuộc gọi (spec 7.2/7.4). Màn gọi CHỈ biết giao diện này: bản đầu là `MeshTransport`
 * (P2P, tối đa 6 người); sau này thay bằng bản SFU (LiveKit) mà không sửa màn gọi.
 */
export type PeerState = 'connecting' | 'connected' | 'unstable';
export interface PeerInfo {
  userId: string;
  state: PeerState;
}
export type TransportState = 'idle' | 'connecting' | 'active' | 'closed';

export interface CallTransportEvents {
  /** Danh sách người đang nối media với mình và tình trạng từng người */
  participants: PeerInfo[];
  /** Có luồng media mới (hoặc đổi) của một người */
  track: { userId: string; stream: MediaStream };
  state: TransportState;
  /** `relaySeconds`: TỔNG cộng dồn số giây đi qua relay (Gateway nhận tổng, không phải số gia) */
  stats: { relaySeconds: number };
}

export interface CallTransport {
  join(info: CallJoinInfo, local: MediaStream): Promise<void>;
  leave(): void;
  on<E extends keyof CallTransportEvents>(ev: E, cb: (payload: CallTransportEvents[E]) => void): () => void;
  /** Số người trong cuộc gọi đổi: áp chính sách chất lượng (qualityPolicy) */
  setQuality(nParticipants: number): void;
  /** Danh sách userId đang ở trong cuộc gọi (gồm cả mình). Bản SFU có thể bỏ qua. */
  setParticipants(userIds: string[]): void;
  /** Đổi camera trước/sau giữa cuộc gọi: thay track hình đang gửi cho mọi người, không thương lượng lại (lỗi #4 điện thoại thật) */
  replaceVideoTrack?(track: MediaStreamTrack): Promise<void>;
}

/** Phần RTCPeerConnection mà MeshTransport dùng: viết thành giao diện để test bằng bản giả (jsdom không có WebRTC) */
export interface RtpSenderLike {
  track: { kind: string; getSettings?: () => { height?: number } } | null;
  getParameters(): { encodings?: Record<string, unknown>[] };
  setParameters(p: { encodings?: Record<string, unknown>[] }): Promise<void>;
  replaceTrack?(track: never): Promise<void>;
}
export interface PcLike {
  readonly signalingState: string;
  readonly connectionState: string;
  readonly localDescription: { type: string; sdp?: string } | null;
  onnegotiationneeded: (() => void) | null;
  onicecandidate: ((e: { candidate: unknown }) => void) | null;
  onconnectionstatechange: (() => void) | null;
  ontrack: ((e: { streams: unknown[]; track: unknown }) => void) | null;
  setLocalDescription(d?: { type: string; sdp?: string }): Promise<void>;
  setRemoteDescription(d: { type: string; sdp?: string }): Promise<void>;
  addIceCandidate(c: unknown): Promise<void>;
  addTrack(track: never, ...streams: never[]): RtpSenderLike;
  getSenders(): RtpSenderLike[];
  /** Chế độ chỉ nghe: không có track để gửi nhưng vẫn phải nhận */
  addTransceiver?(kind: 'audio' | 'video', init: { direction: 'recvonly' }): unknown;
  getStats(): Promise<Map<string, Record<string, unknown>>>;
  restartIce(): void;
  close(): void;
}
