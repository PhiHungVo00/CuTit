import type { CallBackend, IceService } from './CallBackend.js';

/** Bản đầu: mesh P2P (mỗi cặp một RTCPeerConnection). Server chỉ cấp máy chủ ICE; media không đi qua Gateway. */
export function createMeshBackend(ice: IceService, maxParticipants: number): CallBackend {
  return {
    async createRoom() {
      // mesh không có phòng phía server
    },
    async joinInfo(_call, userId) {
      const { iceServers } = await ice.iceFor(userId);
      return { mode: 'mesh', iceServers, maxParticipants };
    }
  };
}
