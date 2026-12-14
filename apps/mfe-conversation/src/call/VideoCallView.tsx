import { useEffect, useRef, useState } from 'react';
import { isFrontPreview, openPreview } from '@vietlearning/native';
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
    <>
      <div {...pip}>
        <video ref={ref} aria-label={t('videoPreview')} className={front ? '-scale-x-100' : undefined} playsInline muted autoPlay />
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
