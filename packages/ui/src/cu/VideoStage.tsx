import type { ReactNode } from 'react';
import { useHideControls } from './videoCall.js';

/**
 * Khung gọi video toàn màn hình (chủ dự án duyệt 13/12/2026, bố cục kiểu ứng dụng nhắn tin), dùng chung cho gọi video bạn bè và Cu Tít.
 * `children` (hình) phủ kín màn; `back` + `info` (tên, trạng thái, giờ) ở trên; `side` (nút nhỏ) ở góc trên phải; `bar` ở đáy.
 * Chạm vào hình ⇒ ẩn/hiện nút; nút bị ẩn vẫn nằm trong thứ tự Tab và hiện lại khi dùng bàn phím. Cần `@vietlearning/ui/cu-vcall.css`.
 */
export function VideoStage({ back, info, side, children, bar }: { back?: ReactNode; info: ReactNode; side?: ReactNode; children?: ReactNode; bar?: ReactNode }) {
  const hide = useHideControls();
  // Chạm vào hình chỉ ẩn/hiện nút (không phải thao tác chính), nên khung không cần vai trò nút hay phím riêng
  return (
    <div className={hide.off ? 'cu vcall off' : 'cu vcall'} onClick={hide.onClick}>
      {children}
      <header className="vtop">
        {back}
        <div>{info}</div>
      </header>
      {side && <div className="vside">{side}</div>}
      <div className="vbot">{bar}</div>
    </div>
  );
}

/** Nút tròn ở đáy màn gọi video: nhãn đọc nằm trong nút, chữ bên dưới chỉ để nhìn. `end` = nút đỏ kết thúc. */
export function VideoButton({ caption, pressed, end, disabled, onClick, children }: { caption: string; pressed?: boolean; end?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <div className="ctl">
      <button type="button" aria-label={caption} aria-pressed={pressed} className={end ? 'no' : pressed ? 'on' : undefined} disabled={disabled} onClick={onClick}>
        {children}
      </button>
      <span aria-hidden="true">{caption}</span>
    </div>
  );
}
