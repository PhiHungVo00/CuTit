import { acquireAudio } from '@vietlearning/shared/audio/focus';

/** Báo điều phối âm thanh: nhạc nền dừng suốt cuộc gọi. Trả hàm nhả (gọi hai lần cũng an toàn). */
export const holdCallAudio = (): (() => void) => acquireAudio('call');

/** Xin micro/camera đúng lúc (người dùng vừa bấm bắt đầu) và phân loại lỗi; không bao giờ để cuộc gọi treo. */
export interface MediaDeps {
  getUserMedia(c: MediaStreamConstraints): Promise<MediaStream>;
  /** Giải phóng camera đang bị chỗ khác giữ (AR) rồi mới xin lại */
  releaseCamera?(): Promise<void> | void;
  /** Mở Cài đặt ứng dụng (Android) để cấp quyền lại */
  openSettings?(): Promise<unknown> | void;
  /** Luồng rỗng cho chế độ chỉ nghe */
  emptyStream?(): MediaStream;
}

export type AcquireResult =
  | { kind: 'ok'; stream: MediaStream; note?: 'camDenied' | 'camBusy' }
  | { kind: 'denied' }
  | { kind: 'error' };

const nameOf = (e: unknown) => (e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : '');
const isDenied = (e: unknown) => ['NotAllowedError', 'SecurityError', 'PermissionDeniedError'].includes(nameOf(e));
const isBusy = (e: unknown) => ['NotReadableError', 'TrackStartError', 'AbortError'].includes(nameOf(e));

export const defaultMedia: MediaDeps = {
  getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c),
  openSettings: async () => {
    const { openAppSettings } = await import('@vietlearning/native');
    return openAppSettings();
  },
  emptyStream: () => new MediaStream()
};

export async function acquireMedia(media: MediaDeps, wantVideo: boolean): Promise<AcquireResult> {
  const audioOnly = async (note?: 'camDenied' | 'camBusy'): Promise<AcquireResult> => {
    try {
      return { kind: 'ok', stream: await media.getUserMedia({ audio: true }), note };
    } catch (e) {
      return isDenied(e) ? { kind: 'denied' } : { kind: 'error' };
    }
  };
  if (!wantVideo) return audioOnly();
  try {
    return { kind: 'ok', stream: await media.getUserMedia({ audio: true, video: true }) };
  } catch (e) {
    if (isBusy(e)) {
      // camera bị AR (hoặc màn khác) giữ: giải phóng rồi xin lại một lần
      try {
        await media.releaseCamera?.();
        return { kind: 'ok', stream: await media.getUserMedia({ audio: true, video: true }) };
      } catch (e2) {
        if (isDenied(e2)) return audioOnly('camDenied');
        return audioOnly('camBusy');
      }
    }
    // micro hoặc camera bị từ chối / không có camera: thử lại chỉ có tiếng; micro cũng từ chối thì ra 'denied'
    return audioOnly('camDenied');
  }
}
