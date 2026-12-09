import type { ReactNode } from 'react';
import '@vietlearning/ui/cu-call.css';

/** Chữ cái đầu làm ảnh đại diện (app chưa có ảnh người dùng); cùng kiểu vòng tròn với danh sách trò chuyện */
export const initialOf = (name: string) => name.trim().slice(0, 1).toUpperCase() || '?';

/**
 * Khung cuộc gọi toàn màn hình theo bố cục FaceTime/iMessage (tên + trạng thái ở trên, avatar lớn ở giữa, nút tròn ở đáy)
 * nhưng dùng style app: nền khu Bạn bè, font Baloo 2, vòng tròn viền nét đứt. `avatar` rỗng ⇒ không vẽ avatar (lưới video chiếm chỗ).
 */
export function CallStage({ title, status, avatar, role, label, children, bar }: { title: string; status?: string; avatar?: string; role?: 'alertdialog'; label?: string; children?: ReactNode; bar?: ReactNode }) {
  return (
    <div className="cu call-stage" data-zone="friends" role={role} aria-label={label}>
      <header>
        <h1>{title}</h1>
        {status && <p>{status}</p>}
      </header>
      {avatar !== undefined && (
        <div className="stage-art">
          <span className="av" aria-hidden="true">
            {initialOf(avatar)}
          </span>
        </div>
      )}
      {children}
      {bar && <div className="stage-bar">{bar}</div>}
    </div>
  );
}

/** Nút tròn có nhãn chữ nhỏ bên dưới (nhãn đọc đã nằm trong nút) */
export function Ctl({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div className="ctl">
      {children}
      <span aria-hidden="true">{caption}</span>
    </div>
  );
}
