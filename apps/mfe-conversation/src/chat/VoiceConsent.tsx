import { Link } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { MediaConsent } from '@vietlearning/ui';
import { useT } from '../i18n';

type ConsentCopy = { title: string; summary: string; cancel: string; agree: string };

/**
 * Thông báo quyền riêng tư trước lần ghi âm đầu tiên (đồng ý `voice` dùng chung cho chat, nhập vai, gọi thoại).
 * `text` khác nhau theo màn: chat cho sửa chữ trước khi gửi, gọi thoại gửi ngay khi ngừng nói.
 */
export function VoiceConsent({ text, onAgree, onCancel }: { text: string; onAgree: () => void; onCancel: () => void }) {
  const t = useT();
  return <CallMediaConsent
    text={text}
    copy={{ title: t('voicePrivacyTitle'), summary: t('voicePrivacyShort'), cancel: t('notNow'), agree: t('agreeRecord') }}
    onCancel={onCancel}
    onAgree={() => {
      learnerStore.getState().giveConsent('voice');
      onAgree();
    }}
  />;
}

export function CallMediaConsent({ text, copy, onAgree, onCancel }: {
  text: string; copy: ConsentCopy; onAgree: () => void; onCancel: () => void;
}) {
  const t = useT();
  return (
    <MediaConsent
      titleId="ct-voice-privacy"
      text={text}
      copy={{ ...copy, details: t('consentDetails') }}
      lockIcon
      onCancel={onCancel}
      onAgree={onAgree}
      privacyLink={<Link to="/quyen-rieng-tu" className="self-start text-sm font-bold text-ink underline">{t('privacyPolicy')}</Link>}
    />
  );
}
