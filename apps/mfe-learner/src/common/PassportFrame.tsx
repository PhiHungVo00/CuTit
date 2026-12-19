import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CU_CAST, CuFrame, CuProp } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-settings.css';

/**
 * Khung của nhóm màn phụ trong Hồ sơ (Cài đặt, Góp ý, Góp ý của tôi) theo bản thiết kế "hộ chiếu":
 * đầu trang có dòng nhãn + tem, nút quay lại dạng `quiet`, nội dung nằm trong `.panel`.
 */
export function PassportFrame({
  eyebrow,
  title,
  letterIntro,
  folio,
  backTo,
  backLabel,
  social,
  children
}: {
  eyebrow: string;
  title: string;
  letterIntro?: string;
  folio?: { prop: string; label: string };
  backTo?: string;
  backLabel?: string;
  social?: boolean;
  children: ReactNode;
}) {
  const back =
    backTo && backLabel ? (
      <Link to={backTo} className="quiet detail-back">
        {backLabel}
      </Link>
    ) : undefined;
  const intro = letterIntro ? {
    copy: letterIntro,
    art: (
      <div className="mock-art" aria-hidden="true">
        <img className="cast" src={CU_CAST.wave} alt="" width={96} height={96} />
        <CuProp id="letter-note" />
      </div>
    )
  } : undefined;
  return (
    <CuFrame zone="passport" eyebrow={eyebrow} title={title} intro={intro} folio={folio} back={back} social={social}>
      {children}
    </CuFrame>
  );
}
