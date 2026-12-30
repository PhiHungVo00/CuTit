import { useNavigate } from 'react-router-dom';
import { DialogueRunner, type DialogueOutcome } from '@vietlearning/exercises';
import { getCourse, type Lesson } from '@vietlearning/content';
import { useUiLanguage } from '@vietlearning/state';
import { Button } from '@vietlearning/ui';
import { useState, type ComponentProps } from 'react';
import { useT } from '../i18n';
import type { SessionOutcome } from '../session/SessionRunner';
import { LessonScene } from './Cast';

export default function LessonDialogue({ dialogue, lesson, onDone, onSeeSummary }: {
  dialogue: ComponentProps<typeof DialogueRunner>['dialogue'];
  lesson: Lesson;
  onDone(outcome: SessionOutcome): void;
  onSeeSummary?: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const en = useUiLanguage() === 'en';
  const [tourStarted, setTourStarted] = useState(false);
  const tourReady = !tourStarted && !onSeeSummary;
  const unit = getCourse().units.find((entry) => entry.id === dialogue.unit);
  const finish = (outcome: DialogueOutcome) => {
    // Điểm xưng hô dùng cùng thang 10 câu của bài thường để xét huy hiệu.
    const total = 10;
    const firstTryCorrect = Math.round(outcome.honorificScore * total);
    onDone({ total, firstTryCorrect, accuracy: outcome.honorificScore, skipped: 0, pending: 0, pendingSpeak: 0, mistakes: [], weakTones: [] });
  };

  return (
    <>
      <header className="app-head" data-tour={tourReady ? 'lesson-progress' : undefined}>
        <div>
          <p className="eyebrow">{en ? unit?.titleEn : unit?.title}</p>
          <h1 id="view-title">{en ? lesson.titleEn : lesson.title}</h1>
        </div>
        <LessonScene />
      </header>
      <section className="q-card card lesson-paper" data-tour={tourReady ? 'lesson-activity' : undefined}
        onClickCapture={tourReady ? () => setTourStarted(true) : undefined}>
        <div className="q-top">
          <button type="button" className="quiet" onClick={() => navigate('/')} aria-label={t('close')}>
            <span aria-hidden="true">←</span>
          </button>
        </div>
        <DialogueRunner dialogue={dialogue} onDone={finish} onPractice={(id) => navigate(`/hoi-thoai?tinh-huong=${encodeURIComponent(id)}`)} />
        {onSeeSummary && <Button onClick={onSeeSummary} style={{ marginTop: 12 }}>{t('seeSummary')}</Button>}
        {!dialogue.reviewed && <p className="m-0 text-center text-xs italic text-ink-muted">{t('draftContent')}</p>}
      </section>
    </>
  );
}
