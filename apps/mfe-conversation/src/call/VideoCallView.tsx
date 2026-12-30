import { useEffect, useRef, useState } from 'react';
import { isFrontPreview, openPreview } from '@vietlearning/native';
import { CallIcon } from './CallIcon';
import type { CameraOffReason } from './callMachine';
import { useT } from './i18n';

/**
 * Hình camera phủ kín màn trong cuộc gọi video; nút tắt camera nằm ở thanh gọi (gỡ khung này là đóng camera). Mở bằng `openPreview` (native, Task 2), tắt đèn camera khi rời màn.
 * Lỗi mở camera (từ chối quyền, không có camera…) ⇒ `onCameraOff`, cuộc gọi chuyển sang gọi thường chứ không treo.
 * Không tự chụp: việc chụp khung hình theo lượt do useCall điều khiển qua phần tử video nhận từ `onVideo`.
 */
export function VideoCallView({ onVideo, onCameraOff }: { onVideo: (video: HTMLVideoElement | null) => void; onCameraOff: (reason: CameraOffReason) => void }) {
  const t = useT();
  const ref = useRef<HTMLVideoElement>(null);
  // Đổi camera trước/sau (lỗi #4 điện thoại thật). Đóng camera cũ rồi mới mở camera kia: nhiều máy không mở được hai cái cùng lúc
  // Yêu cầu mở và hướng thực có thể khác nhau: lúc mở lần đầu camera trước chỉ là ưu tiên.
  const [request, setRequest] = useState<[front: boolean, exact: boolean]>([true, false]);
  // Chỉ cho đổi hướng khi đúng yêu cầu hiện tại đã mở xong, kể cả lúc mở dự phòng.
  const [ready, setReady] = useState<typeof request | null>(null);
  const [front, setFront] = useState(true);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const controller = new AbortController();
    setReady(null);
    let close: (() => void) | undefined;
    const [wantFront, exact] = request;
    openPreview(video, wantFront ? 'user' : 'environment', exact, controller.signal).then(
      (stop) => {
        if (controller.signal.aborted) return stop();
        close = stop;
        setFront(isFrontPreview(video, wantFront));
        setReady(request);
        onVideo(video);
      },
      (e: unknown) => {
        if (controller.signal.aborted) return;
        // Không mở được camera kia: quay về camera cũ, cuộc gọi vẫn có hình
        if (exact) return setRequest([!wantFront, false]);
        onCameraOff((e as { code?: string } | null)?.code === 'permission-denied' ? 'permission-denied' : 'failed');
      }
    );
    return () => {
      controller.abort();
      close?.();
      onVideo(null);
    };
  }, [request, onVideo, onCameraOff]);

  const flip = () => setRequest([!front, true]);

  return (
    <div className="cl-cam">
      <video ref={ref} aria-label={t('videoPreview')} className={front ? '-scale-x-100' : undefined} playsInline muted autoPlay />
      <button type="button" className="cl-ib cl-flip" aria-label={t('switchCamera')} title={t('switchCamera')} disabled={ready !== request} onClick={flip}>
        <CallIcon name="xoayCamera" />
      </button>
    </div>
  );
}
