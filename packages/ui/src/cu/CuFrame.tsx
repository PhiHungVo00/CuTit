import type { CSSProperties, ReactNode } from 'react';
import { CuProp } from './CuIcon.js';
import { CuSprite } from './CuSprite.js';

export interface CuFrameProps {
  /** Vùng màu của đầu trang: trail (Học), practice (Luyện), story (Cu Tít), passport (Hồ sơ, Tiến độ, Cài đặt, Góp ý, Riêng tư, Xóa tài khoản) */
  zone: 'trail' | 'practice' | 'story' | 'passport' | 'friends';
  /** Dòng nhãn nhỏ phía trên tiêu đề */
  eyebrow?: string;
  title: string;
  /** Hiển thị lời dẫn và tranh cùng tiêu đề thay vì lặp tiêu đề ở thẻ bên dưới. */
  intro?: { copy: string; art: ReactNode };
  /** Tem nhỏ bên phải đầu trang: vật phẩm + nhãn (ẩn trên màn hẹp) */
  folio?: { prop: string; label: string };
  /** Nút quay lại hiển thị ngay dưới đầu trang */
  back?: ReactNode;
  /** Chiếm đúng chiều cao khung (màn chat: nội dung tự cuộn, ô soạn dính đáy) thay vì cuộn cả trang */
  fill?: boolean;
  /** Không làm mờ nội dung cần đọc ngay từ khung hình đầu. */
  steadyPanel?: boolean;
  /** Thuộc nhóm màn dùng `cu-social.css` (Bạn bè, Cài đặt): gắn lớp gốc để luật của tệp chỉ áp ở đây. */
  social?: boolean;
  children: ReactNode;
}

/**
 * Khung dùng chung của nhóm màn Tra cứu / Luyện nói trong giao diện mới: sprite + đầu trang theo vùng + khung nội dung.
 * Nhớ nạp `@vietlearning/ui/cu-know.css` ở màn dùng khung này (CSS tải lười, chỉ đi cùng chunk màn).
 */
export function CuFrame({ zone, eyebrow, title, intro, folio, back, fill, steadyPanel, social, children }: CuFrameProps) {
  return (
    <div className={fill ? 'cu cu-screen fill' : social ? 'cu cu-screen cu-social' : 'cu cu-screen'} style={{ minHeight: '100dvh' }}>
      <CuSprite />
      <div className="workspace" data-zone={zone} style={{ '--workspace-top': '14px' } as CSSProperties}>
        <header className="app-head">
          <div>
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            <h1 id="view-title">{title}</h1>
            {intro && <p className="caption">{intro.copy}</p>}
          </div>
          {intro?.art}
          {folio && (
            <div id="section-folio">
              <CuProp id={folio.prop} />
              <span>{folio.label}</span>
            </div>
          )}
        </header>
        {back}
        <div className="panel" style={steadyPanel ? { animation: 'none' } : undefined}>{children}</div>
      </div>
    </div>
  );
}
