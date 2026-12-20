import { useNavigate } from 'react-router-dom';
import type { Remaining } from '@vietlearning/contracts/api';
import { Icon } from '@vietlearning/ui';
import { CU_CAST } from '@vietlearning/ui/cu';
import { useT } from '../i18n';
import { HistoryIcon, VideoIcon } from './icons';

export function useTutorCall(ensureConsent: (cap: 'voice' | 'camera') => Promise<boolean>) {
  const navigate = useNavigate();
  return async (video: 0 | 1) => {
    if (await ensureConsent(video ? 'camera' : 'voice')) navigate(`/goi-thoai?video=${video}`);
  };
}

/** Dải đầu thẻ chat: Cu Tít (nhân vật prototype), số lượt còn lại, lịch sử, gọi thường, gọi video. */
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
      {avatar && <img className="cast" src={CU_CAST.wave} alt="" width={44} height={44} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="name">{tutorName}</div>
        {remaining && (
          <p data-testid="remaining" className={low ? 'ct-remaining-low low' : undefined}>
            {t('remainingToday', { n: remaining.turns })}
          </p>
        )}
        {noVideo && <p>{t('noPhotoLeft')}</p>}
      </div>
      <div className="chat-tools">
        <button type="button" className="chat-btn" aria-label={t('openHistory')} title={t('openHistory')} onClick={onHistory}>
          <HistoryIcon />
        </button>
        <button type="button" className="chat-btn" aria-label={t('voiceCall')} title={t('voiceCall')} onClick={() => void call(0)}>
          <Icon name="goi" size={22} />
        </button>
        <button type="button" className="chat-btn" aria-label={t('videoCall')} title={t('videoCall')} disabled={noVideo} onClick={() => void call(1)}>
          <VideoIcon />
        </button>
      </div>
    </header>
  );
}
