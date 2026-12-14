import type { MediaDeps } from './usePermissions';

type Facing = 'user' | 'environment';

export function facingOf(track: MediaStreamTrack, fallback: Facing): Facing {
  const f = track.getSettings?.().facingMode;
  return f === 'environment' || f === 'user' ? f : fallback;
}

/** Giữ kênh hình và thay khung cuối bằng màu đen, KHÔNG giữ thiết bị camera.
 * Không có captureStream: track cũ đã dừng vẫn giữ vị trí để replaceTrack khi bật lại. */
export function blackFrame(): { track: MediaStreamTrack; cancel: () => void } | undefined {
  try {
    const canvas = document.createElement('canvas');
    if (!canvas.captureStream) return;
    canvas.width = 160;
    canvas.height = 120;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const [track] = canvas.captureStream(2).getVideoTracks();
    if (!track) return;
    track.enabled = false;
    // replaceTrack có thể làm rơi khung đầu. Phát lại để máy nhận không đứng ở hình camera cuối.
    const paint = () => {
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      (track as CanvasCaptureMediaStreamTrack).requestFrame?.();
    };
    paint();
    const timer = setInterval(paint, 500);
    return { track, cancel: () => clearInterval(timer) };
  } catch {
    return;
  }
}

/** Đổi: thử đúng hướng đối diện, không được thì khôi phục hướng cũ.
 * Bật lại: giữ hướng cũ. Không hỏi lại micro hay lặp hộp quyền đã từ chối. */
export async function openCamera(media: MediaDeps, facing: Facing, flip: boolean, active: () => boolean) {
  const other: Facing = facing === 'user' ? 'environment' : 'user';
  const attempts: Array<[Facing, boolean]> = [[facing, true], [facing, false]];
  if (flip) attempts.unshift([other, true]);
  for (const [direction, exact] of attempts) {
    if (!active()) return {};
    try {
      const stream = await media.getUserMedia({ video: { facingMode: exact ? { exact: direction } : direction } });
      const [track] = stream.getVideoTracks();
      if (track) return { track, facing: facingOf(track, direction), fallback: flip && direction === facing };
    } catch (error) {
      if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes((error as Error)?.name)) return { denied: true };
    }
  }
  return {};
}
