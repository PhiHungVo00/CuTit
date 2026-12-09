import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { CuScreen } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-social.css';
import { useT } from './i18n';

/** Khung màn hình Bạn bè/Tin nhắn (giao diện mới: đầu trang khu “bảng tin”, tờ giấy nội dung). `back` = nơi quay lại; không có thì không hiện nút. */
export function ScreenFrame({ title, back, action, children }: { title: string; back?: string; action?: ReactNode; children: ReactNode }) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <CuScreen zone="friends" eyebrow={t('frame.eyebrow')} title={title} action={action}>
      {back && (
        <button type="button" className="quiet detail-back" onClick={() => navigate(back)}>
          <span aria-hidden="true">←</span> {t('back')}
        </button>
      )}
      {children}
    </CuScreen>
  );
}

/** Lớp của giao diện mới (cu-social.css): thẻ, nút chính/phụ, liên kết dạng nút, nút tròn, ô nhập */
export const card = 'card stack';
export const primaryBtn = 'cta block';
export const secondaryBtn = 'quiet block';
export const linkBtn = 'quiet';
export const ctaLink = 'cta';
export const iconBtn = 'quiet icon-btn';
export const input = 'field';

/** Thông báo trạng thái có chữ (không chỉ báo bằng màu). */
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error'; children: ReactNode }) {
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={`msg ${tone === 'error' ? 'error' : ''}`}>
      {children}
    </p>
  );
}
