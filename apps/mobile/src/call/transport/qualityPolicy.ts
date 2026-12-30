// Đồng bộ từ apps/mfe-social/src/call/transport khi cập nhật giao thức gọi.
/**
 * Chính sách chất lượng theo số người trong cuộc gọi (spec 7.2). Bản đầu chỉ đổi theo số người, không tự thích nghi băng thông.
 * Số liệu khởi điểm, chỉnh bằng đo thật trên máy yếu.
 */
export interface Quality {
  /** bit/giây tối đa mỗi luồng gửi đi */
  maxBitrate: number;
  /** chỉ video: chiều cao mục tiêu và số khung/giây */
  height?: number;
  fps?: number;
  /** 5–6 người: camera tắt sẵn (bật tay được ở mức thấp) */
  cameraOffByDefault: boolean;
}

export function qualityPolicy(nParticipants: number, kind: 'audio' | 'video'): Quality {
  const n = Math.min(6, Math.max(2, Math.round(nParticipants) || 2));
  if (kind === 'audio') return { maxBitrate: n === 2 ? 32_000 : n <= 4 ? 24_000 : 20_000, cameraOffByDefault: n >= 5 };
  if (n === 2) return { maxBitrate: 600_000, height: 360, fps: 24, cameraOffByDefault: false };
  if (n <= 4) return { maxBitrate: 250_000, height: 240, fps: 15, cameraOffByDefault: false };
  return { maxBitrate: 120_000, height: 160, fps: 10, cameraOffByDefault: true };
}
