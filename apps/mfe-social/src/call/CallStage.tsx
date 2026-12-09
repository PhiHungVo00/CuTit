import type { ReactNode } from 'react';
import { CU_CAST } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-call.css';

/** Khung cuộc gọi toàn màn hình kiểu Zalo, giữ style app: nền khu Bạn bè + Mai chibi. `art=false` khi có lưới người (đang trong cuộc gọi). */
export function CallStage({ title, status, art = true, role, label, children, bar }: { title: string; status?: string; art?: boolean; role?: 'alertdialog'; label?: string; children?: ReactNode; bar?: ReactNode }) {
  return (
    <div className="cu call-stage" data-zone="friends" role={role} aria-label={label}>
      {art && (
        <div className="stage-art">
          <img className="cast" src={CU_CAST.mai} alt="" width={240} height={240} />
        </div>
      )}
      <h1>{title}</h1>
      {status && <p>{status}</p>}
      {children}
      {bar && <div className="stage-bar">{bar}</div>}
    </div>
  );
}
