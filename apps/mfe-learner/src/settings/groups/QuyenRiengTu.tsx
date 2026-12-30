import { lazy, Suspense } from 'react';
import { chatEnabled, sharingEnabled } from '../../events/gate';
import { Link } from 'react-router-dom';
import { learnerStore, useLearner } from '@vietlearning/state';
import { useT } from '../../i18n';
import { Rows, SettingBlock, SwitchRow } from '../parts';

// Nạp lười: nhóm Cài đặt đang sát ngân sách gói
const DownloadData = lazy(() => import('../../account/DownloadData').then((m) => ({ default: m.DownloadData })));

/** Rút lại đồng ý (Luật 91/2025 Điều 4, 10): có hiệu lực ngay trên máy, lên server ở lần đồng bộ kế. Chỉ rút, không cấp lại ở đây (app hỏi khi dùng tính năng). */
export function QuyenRiengTu() {
  const t = useT();
  const vi = useLearner((s) => s.preferences.uiLanguage === 'vi');
  const consents = useLearner((s) => s.consents);
  const env = (import.meta as ImportMeta & { env: { VITE_CHAT_ENABLED?: string; VITE_DILIGENCE_ENABLED?: string } }).env;
  return (
    <>
      {sharingEnabled && <Link className="quiet block" to="/cai-dat/quyen-rieng-tu?muc=bang-diem">
        {vi ? 'Người khác thấy gì' : 'What others see'}
      </Link>}
      {chatEnabled && <Link className="quiet block" to="/cai-dat/quyen-rieng-tu?muc=da-chan">
        {vi ? 'Người đã chặn' : 'Blocked people'}
      </Link>}
      <p className="note">{t('privacyAi')}</p>
      <p className="note">{t('privacyLocal')}</p>
      {env.VITE_CHAT_ENABLED === 'true' && env.VITE_DILIGENCE_ENABLED === 'true' && <p className="note">{vi
        ? 'Khi bạn bật chia sẻ ở Chăm chỉ và đã đồng ý gửi giọng nói, bản ghi luyện thanh được gửi lên máy chủ Bé Cu Tít để chấm. Bản ghi bị xóa ngay sau khi chấm, không gửi cho AI; máy chủ chỉ lưu đúng hay sai.'
        : 'When you turn on sharing in Study habits and have agreed to send your voice, tone practice recordings go to the Bé Cu Tít server for scoring. They are deleted right after scoring and never sent to AI; the server only keeps whether each answer was right.'}</p>}
      <SettingBlock title={t('consentHeading')} id="ct-consent">
        <Rows>
          {(['voice', 'camera', 'live', 'liveVideo'] as const).filter((key) =>
            key === 'voice' || key === 'camera' || consents[key] !== undefined
          ).map((key) => (
            <SwitchRow
              key={key}
              icon={key === 'voice' || key === 'live' ? 'mic' : 'camera'}
              label={t(`consent.${key}`)}
              hint={consents[key] ? t('consentOn') : t('consentOff')}
              checked={Boolean(consents[key])}
              disabled={!consents[key]}
              onChange={(on) => !on && learnerStore.getState().revokeConsent(key)}
            />
          ))}
        </Rows>
      </SettingBlock>
      <div data-chat-push="revoke" hidden />
      <div data-announcement-push="toggle" hidden />
      <p className="note">{t('consentRevokeHint')}</p>
      <Suspense fallback={null}>
        <DownloadData />
      </Suspense>
      {/* Trang chính sách nằm ở Host: chỉ link bằng URL (không import chéo) */}
      <Link to="/quyen-rieng-tu" className="quiet">
        {t('privacyPolicy')}
      </Link>
      <Link to="/dieu-khoan" className="quiet">
        {vi ? 'Điều khoản sử dụng' : 'Terms of use'}
      </Link>
    </>
  );
}
