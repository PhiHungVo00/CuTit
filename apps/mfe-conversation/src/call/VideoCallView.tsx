import { useEffect, useRef, useState } from 'react';
import { openPreview } from '@vietlearning/native';
import { Button, Icon } from '@vietlearning/ui';
import type { CameraOffReason } from './callMachine';
import { useT } from './i18n';

/**
 * Khung camera trước trong cuộc gọi video. Mở bằng `openPreview` (native, Task 2), tắt đèn camera khi rời màn.
 * Lỗi mở camera (từ chối quyền, không có camera…) ⇒ `onCameraOff`, cuộc gọi chuyển sang gọi thường chứ không treo.
 * Không tự chụp: việc chụp khung hình theo lượt do useCall điều khiển qua phần tử video nhận từ `onVideo`.
 */
export function VideoCallView({ onVideo, onCameraOff }: { onVideo: (video: HTMLVideoElement | null) => void; onCameraOff: (reason: CameraOffReason) => void }) {
  const t = useT();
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
    <div className="relative w-full overflow-hidden rounded-2xl border border-line-strong bg-surface-2">
      <video ref={ref} aria-label={t('videoPreview')} className={`block aspect-[4/3] w-full object-cover${facing === 'user' ? ' -scale-x-100' : ''}`} playsInline muted autoPlay />
      <Button variant="secondary" aria-label={t('switchCamera')} onClick={flip} style={{ position: 'absolute', left: 8, bottom: 8 }}>
        {t('switchCamera')}
      </Button>
      <Button variant="secondary" aria-label={t('cameraOff')} onClick={turnOff} style={{ position: 'absolute', right: 8, bottom: 8 }}>
        <Icon name="camera" size={18} />
        {t('cameraOff')}
      </Button>
    </div>
  );
}
