import { defineMessages } from '@vietlearning/state';

const { useT } = defineMessages(
  { aiPaused: 'Tính năng AI đang tạm ngưng' },
  { aiPaused: 'AI features are temporarily paused' }
);

export interface ServiceBannerProps {
  /** Câu thông báo bảo trì dạng chữ thuần đã chọn đúng ngôn ngữ; null khi không trong khung bảo trì. */
  maintenanceText: string | null;
  /** true khi chủ app tạm tắt ít nhất một tính năng AI (tutor/stt/tts/vision). */
  aiPaused: boolean;
  /** false khi phía trên đã có dải chừa safe-area-inset-top (ngoại tuyến hoặc ép cập nhật offline). */
  padTop: boolean;
}

/**
 * Dải thông báo bảo trì và/hoặc tạm ngưng AI (chunk lười — không vào gói đầu hay gói chat).
 * Theo bảng màu sáng Cu Tít, nằm trên <main> trong luồng thường nên không che thanh tab hay nút.
 */
export default function ServiceBanner({ maintenanceText, aiPaused, padTop }: ServiceBannerProps) {
  const t = useT();
  if (!maintenanceText && !aiPaused) return null;
  return (
    <div
      className="offline-banner"
      role="status"
      style={{
        background: 'var(--ct-chip2-bg)',
        color: 'var(--ct-chip2-ink)',
        borderBottom: '1px solid var(--ct-chip2-line)',
        overflowWrap: 'anywhere',
        ...(padTop ? null : { position: 'static', paddingTop: 6 })
      }}
    >
      {maintenanceText && <p style={{ margin: 0 }}>{maintenanceText}</p>}
      {aiPaused && <p style={{ margin: maintenanceText ? '2px 0 0' : 0 }}>{t('aiPaused')}</p>}
    </div>
  );
}
