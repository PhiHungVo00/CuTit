import { useNavigate } from 'react-router-dom';
import { DialogueRunner, type DialogueOutcome } from '@vietlearning/exercises';
import { Button } from '@vietlearning/ui';
import type { ComponentProps } from 'react';
import { useT } from '../i18n';
import type { SessionOutcome } from '../session/SessionRunner';

export default function LessonDialogue({ dialogue, onDone, onSeeSummary }: {
  dialogue: ComponentProps<typeof DialogueRunner>['dialogue'];
  onDone(outcome: SessionOutcome): void;
  onSeeSummary?: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const finish = (outcome: DialogueOutcome) => {
    // Điểm xưng hô dùng cùng thang 10 câu của bài thường để xét huy hiệu.
    const total = 10;
    const firstTryCorrect = Math.round(outcome.honorificScore * total);
    onDone({ total, firstTryCorrect, accuracy: outcome.honorificScore, skipped: 0, pending: 0, pendingSpeak: 0, mistakes: [], weakTones: [] });
  };

  return (
    <>
      <DialogueRunner dialogue={dialogue} onDone={finish} onPractice={(id) => navigate(`/hoi-thoai?tinh-huong=${encodeURIComponent(id)}`)} />
      {onSeeSummary && <Button onClick={onSeeSummary}>{t('seeSummary')}</Button>}
      {!dialogue.reviewed && <p className="m-0 text-center text-xs italic text-ink-muted">{t('draftContent')}</p>}
    </>
  );
}
