import { useEffect, useRef, useState } from 'react';
import { isFrontPreview, openPreview } from '@vietlearning/native';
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
  // Đổi camera trước/sau (lỗi #4 điện thoại thật). Đóng camera cũ rồi mới mở camera kia: nhiều máy không mở được hai cái cùng lúc
  // Yêu cầu mở và hướng thực có thể khác nhau: lúc mở lần đầu camera trước chỉ là ưu tiên.
  const [request, setRequest] = useState<[front: boolean, exact: boolean] | null>([true, false]);
  const [front, setFront] = useState(true);

  useEffect(() => {
    let live = true;
    const video = ref.current;
    if (!video || !request) return;
    let close: (() => void) | undefined;
    const [wantFront, exact] = request;
    openPreview(video, wantFront ? 'user' : 'environment', exact).then(
      (stop) => {
        if (!live) return stop();
        close = stop;
        setFront(isFrontPreview(video, wantFront));
        onVideo(video);
      },
      (e: unknown) => {
        if (!live) return;
        // Không mở được camera kia: quay về camera cũ, cuộc gọi vẫn có hình
        if (exact) return setRequest([!wantFront, false]);
        onCameraOff((e as { code?: string } | null)?.code === 'permission-denied' ? 'permission-denied' : 'failed');
      }
    );
    return () => {
      live = false;
      close?.();
      onVideo(null);
    };
  }, [request, onVideo, onCameraOff]);

  const flip = () => setRequest([!front, true]);

  const turnOff = () => {
    setRequest(null); // Đóng đúng luồng trong hàm dọn của hiệu ứng, kể cả khi camera chưa mở xong.
    onCameraOff('user');
  };

  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-line-strong bg-surface-2">
      <video ref={ref} aria-label={t('videoPreview')} className={front ? 'block aspect-[4/3] w-full -scale-x-100 object-cover' : 'block aspect-[4/3] w-full object-cover'} playsInline muted autoPlay />
      <Button variant="secondary" aria-label={t('switchCamera')} onClick={flip} style={{ position: 'absolute', right: 8, top: 8 }}>
        <Icon name="doi-camera" size={20} />
      </Button>
      <Button variant="secondary" aria-label={t('cameraOff')} onClick={turnOff} style={{ position: 'absolute', right: 8, bottom: 8 }}>
        <Icon name="camera" size={18} />
        {t('cameraOff')}
      </Button>
    </div>
  );
}
