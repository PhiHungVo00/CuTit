import { findMedia } from '@vietlearning/content';
import { useLearner, useUiLanguage } from '@vietlearning/state';
import { Button, Icon } from '@vietlearning/ui';
import { playText } from '../audio/coursePlayer';
import { useT } from '../i18n';
import { MediaImage } from '../media/MediaImage';
import type { ExerciseItem, ExerciseResult } from '../types';

type TeachItem = Extract<ExerciseItem, { kind: 'teach' }>;

export function TeachCard({ item, onDone, headingId }: { item: TeachItem; onDone(r: ExerciseResult): void; headingId?: string }) {
  const t = useT();
  const { sound } = item;
  const media = item.image && findMedia(item.image);
  const language = useUiLanguage();
  const dialect = useLearner((s) => s.preferences.dialect);
  return (
    <div className="flex flex-col items-start gap-3">
      <h2 id={headingId} lang="vi" className="m-0 break-words text-5xl font-black text-ink">{item.text}</h2>
      {media && <MediaImage id={media.id} alt={language === 'en' ? media.altEn : media.altVi} className="size-32 object-contain" />}
      {sound && (
        <Button variant="secondary" onClick={() => void playText(sound, item.voice ?? dialect)}>
          <Icon name="loa" size={20} />
          {t('teachListen')}
        </Button>
      )}
      {item.meaning && <p lang="en" className="m-0 text-xl font-bold text-ink">{item.meaning}</p>}
      {item.note && <p className="m-0 text-sm text-ink-soft">{item.note}</p>}
      <Button
        className="w-full"
        onClick={() => onDone({ key: item.key, correct: true, skipped: false, quality: 5, answer: item.text })}
      >
        {t('teachContinue')}
      </Button>
    </div>
  );
}
