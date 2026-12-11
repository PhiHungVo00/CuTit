import type { ReactNode } from 'react';
import { CU_CAST } from './cast.js';
import { CuProp } from './CuIcon.js';

export interface CuMockCardProps {
  eyebrow: string;
  title: string;
  copy: string;
  /** Vật phẩm minh họa nhiều màu bên cạnh Cu Tít (letter-note, card-book…) */
  prop: string;
  /** Nội dung thật đặt dưới đầu thẻ */
  children: ReactNode;
  /** Hàng nút/liên kết cuối thẻ */
  actions?: ReactNode;
}

/**
 * Thẻ giấy "màn mẫu" của prototype (route-mock): đầu thẻ có chữ + Cu Tít chibi + vật phẩm, thân thẻ là nội dung thật.
 * Cần nạp `@vietlearning/ui/cu-settings.css` ở màn dùng thẻ này.
 */
export function CuMockCard({ eyebrow, title, copy, prop, children, actions }: CuMockCardProps) {
  return (
    <section className="card route-mock">
      <header className="mock-hero">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
          <p>{copy}</p>
        </div>
        <div className="mock-art" aria-hidden="true">
          <img className="cast" src={CU_CAST.wave} alt="" width={96} height={96} />
          <CuProp id={prop} />
        </div>
      </header>
      <div className="mock-body">{children}</div>
      {actions && <div className="mock-actions">{actions}</div>}
    </section>
  );
}
