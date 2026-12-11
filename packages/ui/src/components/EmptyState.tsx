import type { ReactNode } from 'react';
import { CU_CAST } from '../cu/CuIcon.js';
import { CuTit, type CuTitMood } from '../mascot/CuTit.js';

export interface EmptyStateProps {
  /** Tư thế Cu Tít: `ngu` rỗng · `buon` lỗi · `suy-nghi` đang tải · `khen` xong hết */
  mood: CuTitMood;
  /** Nhân vật chibi của prototype (thay Cu Tít cũ khi có): chào, nghĩ, cổ vũ, vui, Mai, Bà Năm */
  cast?: keyof typeof CU_CAST;
  title: string;
  body?: string;
  /** Nút/liên kết hành động (chỉ một hành động chính) */
  action?: ReactNode;
  /** Cạnh ảnh Cu Tít, px (mặc định 96) */
  size?: number;
  /** `error` => role="alert" (đọc ngay); còn lại role="status" */
  tone?: 'neutral' | 'error';
  /** Mức tiêu đề (mặc định h2, vì h1 là tên màn) */
  as?: 'h2' | 'h3';
}

/**
 * Trạng thái rỗng / lỗi / đang tải có Cu Tít (P1-3). Dùng chung cho mọi MFE; vì đi cùng `CuTit`
 * (ảnh và CSS nạp lười) nên không thêm vào gói đầu.
 */
export function EmptyState({ mood, cast, title, body, action, size = 96, tone = 'neutral', as: Heading = 'h2' }: EmptyStateProps) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className="flex flex-col items-center gap-2 px-2 py-3 text-center">
      {cast ? <img src={CU_CAST[cast]} alt="" width={size} height={size} className="object-contain" /> : <CuTit mood={mood} size={size} />}
      <Heading className="m-0 text-lg font-extrabold text-heading">{title}</Heading>
      {body && <p className="m-0 text-[15px] text-ink-soft">{body}</p>}
      {action && <div className="mt-1 flex w-full max-w-[320px] flex-col gap-2">{action}</div>}
    </div>
  );
}
