import { useNavigate } from 'react-router-dom';
import type { Remaining } from '@vietlearning/contracts/api';
import { Icon } from '@vietlearning/ui';
import { CU_CAST } from '@vietlearning/ui/cu';
import { useT } from '../i18n';
import { HistoryIcon, VideoIcon } from './icons';

function useTutorCall(ensureConsent: (cap: 'voice' | 'camera') => Promise<boolean>) {
  const navigate = useNavigate();
  return async (video: 0 | 1) => {
    if (await ensureConsent(video ? 'camera' : 'voice')) navigate(`/goi-thoai?video=${video}`);
  };
}

/** Thanh đầu gọn duy nhất của màn chat: ảnh + tên + lượt còn lại, gọi thoại, gọi video, lịch sử. */
export function ChatHeader({
  remaining,
  tutorName,
  avatar = true,
  onHistory,
  ensureConsent
}: {
  remaining?: Remaining;
  tutorName: string;
  /** hiện Cu Tít (tắt khi gia sư là cô giáo) */
  avatar?: boolean;
  onHistory: () => void;
  /** hỏi đồng ý AI trước khi dùng micro/camera; false = người học để sau */
  ensureConsent: (cap: 'voice' | 'camera') => Promise<boolean>;
}) {
  const t = useT();
  const call = useTutorCall(ensureConsent);
  const low = remaining !== undefined && remaining.turns <= 5;
  const noVideo = remaining !== undefined && remaining.visionImages === 0;
  return (
    <header className="chat-strip">
      {avatar && <img className="cast" src={CU_CAST.wave} alt="" width={40} height={40} />}
      <div className="chat-who">
        <h1 id="view-title" className="name">{tutorName}</h1>
        {remaining && (
          <p
            data-testid="remaining"
            className={low ? 'ct-remaining-low low' : undefined}
            title={t('remainingToday', { n: remaining.turns })}
          >
            {t('remainingShort', { n: remaining.turns })}
          </p>
        )}
        {noVideo && <p className="low">{t('noPhotoLeft')}</p>}
      </div>
      <div className="chat-tools" data-tour="chat-tools">
        <button type="button" className="chat-btn" aria-label={t('voiceCall')} title={t('voiceCall')} onClick={() => void call(0)}>
          <Icon name="goi" size={22} />
        </button>
        <button type="button" className="chat-btn" aria-label={t('videoCall')} title={t('videoCall')} disabled={noVideo} onClick={() => void call(1)}>
          <VideoIcon />
        </button>
        <button type="button" className="chat-btn" aria-label={t('openHistory')} title={t('openHistory')} onClick={onHistory}>
          <HistoryIcon />
        </button>
      </div>
    </header>
  );
}
