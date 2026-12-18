import { sharingEnabled } from '../../events/gate';
import { Link } from 'react-router-dom';
import { learnerStore, useLearner } from '@vietlearning/state';
import { useT } from '../../i18n';
import { Rows, SettingBlock, SwitchRow } from '../parts';

/** Rút lại đồng ý (Luật 91/2025 Điều 4, 10): có hiệu lực ngay trên máy, lên server ở lần đồng bộ kế. Chỉ rút, không cấp lại ở đây (app hỏi khi dùng tính năng). */
export function QuyenRiengTu() {
  const t = useT();
  const vi = useLearner((s) => s.preferences.uiLanguage === 'vi');
  const consents = useLearner((s) => s.consents);
  return (
    <>
      {sharingEnabled && <Link className="quiet block" to="/cai-dat/quyen-rieng-tu?muc=bang-diem">
        {vi ? 'Người khác thấy gì' : 'What others see'}
      </Link>}
      <p className="note">{t('privacyAi')}</p>
      <p className="note">{t('privacyLocal')}</p>
      <SettingBlock title={t('consentHeading')} id="ct-consent">
        <Rows>
          {(['voice', 'camera'] as const).map((key) => (
            <SwitchRow
              key={key}
              icon={key === 'voice' ? 'mic' : 'camera'}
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
      <p className="note">{t('consentRevokeHint')}</p>
      {/* Trang chính sách nằm ở Host: chỉ link bằng URL (không import chéo) */}
      <Link to="/quyen-rieng-tu" className="quiet">
        {t('privacyPolicy')}
      </Link>
    </>
  );
}
