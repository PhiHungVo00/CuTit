import { useEffect, useRef, useState } from 'react';
import { openPreview } from '@vietlearning/native';
import { Icon } from '@vietlearning/ui';
import { usePipCorner } from '@vietlearning/ui/cu';
import type { CameraOffReason } from './callMachine';
import { useT } from './i18n';

/**
 * Khung camera trước trong cuộc gọi video. Mở bằng `openPreview` (native, Task 2), tắt đèn camera khi rời màn.
 * Lỗi mở camera (từ chối quyền, không có camera…) ⇒ `onCameraOff`, cuộc gọi chuyển sang gọi thường chứ không treo.
 * Không tự chụp: việc chụp khung hình theo lượt do useCall điều khiển qua phần tử video nhận từ `onVideo`.
 * Gọi video toàn màn hình (13/12/2026): hình của mình là ô nhỏ kéo được ở góc, nút đổi/tắt camera tròn ở góc trên phải
 * (đặt trong khung `.cu.vcall` của CallScreen).
 */
export function VideoCallView({ onVideo, onCameraOff }: { onVideo: (video: HTMLVideoElement | null) => void; onCameraOff: (reason: CameraOffReason) => void }) {
  const t = useT();
  const pip = usePipCorner();
  const ref = useRef<HTMLVideoElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const cbs = useRef({ onVideo, onCameraOff });
  cbs.current = { onVideo, onCameraOff };
  // Đổi camera trước/sau (lỗi #4 điện thoại thật). Đóng camera cũ rồi mới mở camera kia: nhiều máy không mở được hai cái cùng lúc
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const switched = useRef(false);

  useEffect(() => {
    let live = true;
    const video = ref.current;
    if (!video) return;
    openPreview(video, facing, switched.current).then(
      (stop) => {
        if (!live) return stop();
        stopRef.current = stop;
        switched.current = false;
        cbs.current.onVideo(video);
      },
      (e: unknown) => {
        if (!live) return;
        // Không mở được camera kia: quay về camera cũ, cuộc gọi vẫn có hình
        if (switched.current) {
          switched.current = false;
          setFacing((f) => (f === 'user' ? 'environment' : 'user'));
          return;
        }
        cbs.current.onCameraOff((e as { code?: string } | null)?.code === 'permission-denied' ? 'permission-denied' : 'failed');
      }
    );
    return () => {
      live = false;
      stopRef.current?.();
      stopRef.current = null;
      cbs.current.onVideo(null);
    };
  }, [facing]);

  const flip = () => {
    switched.current = true;
    setFacing((f) => (f === 'user' ? 'environment' : 'user'));
  };

  const turnOff = () => {
    stopRef.current?.();
    stopRef.current = null;
    cbs.current.onVideo(null);
    cbs.current.onCameraOff('user');
  };

  return (
    <>
      <div {...pip}>
        <video ref={ref} aria-label={t('videoPreview')} className={facing === 'user' ? '-scale-x-100' : undefined} playsInline muted autoPlay />
      </div>
      <div className="vside">
        <button type="button" aria-label={t('switchCamera')} onClick={flip}>
          <Icon name="doi-camera" />
        </button>
        <button type="button" aria-label={t('cameraOff')} onClick={turnOff}>
          <Icon name="camera" />
        </button>
      </div>
    </>
  );
}
