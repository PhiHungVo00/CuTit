import { useState, type ReactNode } from 'react';
import '@vietlearning/ui/cu-call.css';

/**
 * Chỗ để thả ảnh Cu Tít mới của chủ dự án: đặt tệp WebP vuông vào apps/host-shell/public/img/cu-tit-moi.webp là hiện
 * (không cần sửa mã). Chưa có tệp ⇒ ảnh tự ẩn, thẻ hiện biểu tượng tạm.
 */
export const CU_TIT_MOI = '/img/cu-tit-moi.webp';

/**
 * Khung cuộc gọi toàn màn hình theo mẫu thiết kế (tên lớn + chip loại gọi ở trên, avatar chibi tròn nét đứt, thẻ, nút), nội dung
 * xếp từ trên xuống như mẫu. Avatar = chữ cái đầu của tên người gọi (app/Gateway chưa có trường ảnh đại diện); `avatar` = tên người, bỏ trống ⇒ không vẽ.
 */
export function CallStage({ title, status, pill, avatar, role, label, children, bar }: { title: string; status?: string; pill?: boolean; avatar?: string; role?: 'alertdialog'; label?: string; children?: ReactNode; bar?: ReactNode }) {
  return (
    <div className="cu call-stage" data-zone="friends" role={role} aria-label={label}>
      <header>
        <h1>{title}</h1>
        {status && <p className={pill ? 'chip' : undefined}>{status}</p>}
      </header>
      {avatar !== undefined && (
        <span className="av" aria-hidden="true">
          {avatar.trim().slice(0, 1).toUpperCase() || '?'}
        </span>
      )}
      {children}
      {bar && <div className="stage-bar">{bar}</div>}
    </div>
  );
}

/** Nút tròn có nhãn chữ nhỏ bên dưới (nhãn đọc đã nằm trong nút); `big` = nút lớn của cuộc gọi đến */
export function Ctl({ caption, big, children }: { caption: string; big?: boolean; children: ReactNode }) {
  return (
    <div className={big ? 'ctl big' : 'ctl'}>
      {children}
      <span aria-hidden="true">{caption}</span>
    </div>
  );
}

/** Thẻ gợi ý (kiểu mẫu: hình nhỏ bên trái + câu ngắn). `mascot` = hiện chỗ thả Cu Tít mới; còn lại hiện biểu tượng `icon`. */
export function Hint({ icon, mascot, text }: { icon: string; mascot?: boolean; text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="card friend-event hint">
      {mascot && <img className="friend-sticker" src={CU_TIT_MOI} alt="" width={65} height={65} hidden={!ok} onLoad={() => setOk(true)} onError={() => setOk(false)} />}
      {!ok && <span aria-hidden="true">{icon}</span>}
      <p role="status">{text}</p>
    </div>
  );
}
