import { lazy, Suspense } from 'react';
import { findMedia, findRime } from '@vietlearning/content';
import { useLearner, useUiLanguage } from '@vietlearning/state';
import { Button, Icon } from '@vietlearning/ui';
import { playText } from '../audio/coursePlayer';
import { useT } from '../i18n';
import { MediaImage } from '../media/MediaImage';
import type { ExerciseItem, ExerciseResult } from '../types';

type TeachItem = Extract<ExerciseItem, { kind: 'teach' }>;
const SyllableDetails = lazy(() => import('./SyllableDetails'));

export function TeachCard({ item, onDone, headingId }: { item: TeachItem; onDone(r: ExerciseResult): void; headingId?: string }) {
  const t = useT();
  const [, kind, id] = item.key.split(':');
  const isRime = kind === 'rime';
  const sound = item.sound ?? (isRime ? item.text : undefined);
  const media = item.image && findMedia(item.image);
  const language = useUiLanguage();
  const rime = isRime && id ? findRime(id) : undefined;
  const note = item.note ?? (language === 'en' ? rime?.regionNoteEn : rime?.regionNote);
  const dialect = useLearner((s) => s.preferences.dialect);
  const listen = sound && (
    <Button variant="secondary" className="shrink-0" onClick={() => void playText(sound, item.voice ?? dialect)}>
      <Icon name="loa" size={20} />
      {t('teachListen')}
    </Button>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="encounter lesson-scene teach-scene">
        {media && (
          <div className="person">
            <MediaImage id={media.id} alt={language === 'en' ? media.altEn : media.altVi} className="teach-pic" />
          </div>
        )}
        <div className="teach-copy">
          <h2 id={headingId} lang="vi" className="teach-glyph">{item.text}</h2>
          {kind === 'syllable' && id && <Suspense fallback={null}><SyllableDetails syllableId={id} /></Suspense>}
          {item.meaning && <p lang="en" className="teach-meaning">{item.meaning}</p>}
        </div>
      </div>
      {note && <p lang={language} className="m-0 text-sm text-ink-soft">{note}</p>}
      {listen && <div className="flex">{listen}</div>}
      <Button
        className="w-full"
        onClick={() => onDone({ key: item.key, correct: true, skipped: false, quality: 5, answer: item.text })}
      >
        {t('teachContinue')}
      </Button>
    </div>
  );
}
