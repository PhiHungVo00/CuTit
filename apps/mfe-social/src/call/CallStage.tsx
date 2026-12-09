import type { ReactNode } from 'react';
import { CU_CAST } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-call.css';

/** App chưa có ảnh người dùng: mỗi người được gán một chibi có sẵn (Mai hoặc Cu Tít) theo tên, ổn định giữa các màn */
const avatarOf = (name: string) => ([...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 2 ? CU_CAST.cutit : CU_CAST.mai);

/**
 * Khung cuộc gọi toàn màn hình theo mẫu thiết kế (tên lớn + chip loại gọi ở trên, avatar chibi tròn nét đứt ở giữa, nút ở đáy),
 * dùng chibi/font/màu của app. `avatar` = tên người để chọn chibi; bỏ trống ⇒ không vẽ avatar (lưới video chiếm chỗ).
 */
export function CallStage({ title, status, pill, avatar, role, label, children, bar }: { title: string; status?: string; pill?: boolean; avatar?: string; role?: 'alertdialog'; label?: string; children?: ReactNode; bar?: ReactNode }) {
  return (
    <div className="cu call-stage" data-zone="friends" role={role} aria-label={label}>
      <header>
        <h1>{title}</h1>
        {status && <p className={pill ? 'chip' : undefined}>{status}</p>}
      </header>
      {avatar !== undefined && (
        <div className="stage-art">
          <img className="av" src={avatarOf(avatar)} alt="" width={200} height={200} />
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

/** Thẻ hướng dẫn xin quyền: Cu Tít nghe + câu ngắn */
export function Hint({ children }: { children: ReactNode }) {
  return (
    <div className="card friend-event">
      <img className="cast friend-sticker" src={CU_CAST.cutitNghe} alt="" width={65} height={65} />
      {children}
    </div>
  );
}
