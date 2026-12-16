import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CuFrame } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-settings.css';

/**
 * Khung của nhóm màn phụ trong Hồ sơ (Cài đặt, Góp ý, Góp ý của tôi) theo bản thiết kế "hộ chiếu":
 * đầu trang có dòng nhãn + tem, nút quay lại dạng `quiet`, nội dung nằm trong `.panel`.
 */
export function PassportFrame({
  eyebrow,
  title,
  folio,
  backTo,
  backLabel,
  children
}: {
  eyebrow: string;
  title: string;
  folio?: { prop: string; label: string };
  backTo?: string;
  backLabel?: string;
  children: ReactNode;
}) {
  const back =
    backTo && backLabel ? (
      <Link to={backTo} className="quiet detail-back">
        {backLabel}
      </Link>
    ) : undefined;
  return (
    <CuFrame zone="passport" eyebrow={eyebrow} title={title} folio={folio} back={back}>
      {children}
    </CuFrame>
  );
}
