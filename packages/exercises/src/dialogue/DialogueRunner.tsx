import { useEffect, useRef, useState } from 'react';
import { localizeText, type Dialogue } from '@vietlearning/content';
import { useLearner, useUiLanguage } from '@vietlearning/state';
import { playSfx } from '@vietlearning/shared/audio';
import { CuTit, Icon, scrollExerciseFeedback } from '@vietlearning/ui';
import { playText, stopPlayback } from '../audio/coursePlayer';
import { FeedbackMascot } from '../feedback';
import { useT } from '../i18n';
import { findNode, runStep, scoreRun, type StepResult } from './engine';

export interface DialogueOutcome {
  passed: boolean;
  /** tỉ lệ nút chấm xưng hô được chọn đúng ngay lần đầu, 0–1 */
  honorificScore: number;
}

const isRight = (result: StepResult) => result.honorificOk && result.next !== 'end-retry';

// Tô xanh câu đúng, chỉ ở tình huống: viết tại chỗ để không đổi các bài khác và không tăng CSS dùng chung.
const RIGHT_STYLE = { background: 'var(--moss)', borderColor: 'var(--green)', boxShadow: 'inset 0 0 0 1px var(--green)' };

function ListenButton({ text, label }: { text: string; label: string }) {
  return (
    <button type="button" aria-label={label} className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg border border-line bg-surface" onClick={() => {
      stopPlayback();
      void playText(text);
    }}>
      <Icon name="loa" size={20} />
    </button>
  );
}

/**
 * Chạy tình huống rẽ nhánh (dự án 2, Task 3): Cu Tít nói, người học chọn câu, rẽ nhánh theo lựa chọn, chấm xưng hô (A6).
 * Không cần AI/mạng. `onDone` chỉ gọi khi tới `end-ok`; `end-retry` cho làm lại (không ghi tiến độ).
 * Nút “Luyện với Cu Tít” gọi `onPractice(aiScenarioId)`: MFE cha điều hướng (gói này không biết router, Nguyên tắc 7).
 */
export function DialogueRunner({ dialogue, onDone, onPractice }: { dialogue: Dialogue; onDone(o: DialogueOutcome): void; onPractice?(aiScenarioId: string): void }) {
  const t = useT();
  const en = useUiLanguage() === 'en';
  const dialect = useLearner((s) => s.preferences.dialect);
  const [nodeId, setNodeId] = useState(dialogue.start);
  const [pending, setPending] = useState<{ index: number; result: StepResult } | null>(null);
  const [steps, setSteps] = useState<StepResult[]>([]);
  const [end, setEnd] = useState<'end-ok' | 'end-retry' | null>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);

  useEffect(() => stopPlayback, []);
  useEffect(() => {
    if (pending) scrollExerciseFeedback(feedbackRef.current);
  }, [pending]);

  const node = findNode(dialogue, nodeId);
  const score = scoreRun(steps);

  const choose = (index: number, result: StepResult) => {
    stopPlayback();
    setSteps([...steps, result]);
    setPending({ index, result });
  };
  const advance = (r: StepResult) => {
    stopPlayback();
    setPending(null);
    if (r.next === 'end-ok') {
      setEnd('end-ok');
      playSfx('hoan-thanh');
      onDone({ passed: true, honorificScore: score.honorificScore });
    } else if (r.next === 'end-retry') setEnd('end-retry');
    else setNodeId(r.next);
  };
  const restart = () => {
    stopPlayback();
    setNodeId(dialogue.start);
    setSteps([]);
    setPending(null);
    setEnd(null);
  };

  const practice = onPractice && (
    <div className="flex w-full flex-col gap-1">
      <button type="button" className="quiet min-h-12 w-full" onClick={() => {
        stopPlayback();
        onPractice(dialogue.aiScenarioId);
      }}>
        {t('dlgPractice')}
      </button>
      <p className="m-0 text-center text-xs text-ink-soft">{t('dlgPracticeHint')}</p>
    </div>
  );

  if (end === 'end-ok')
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <CuTit mood="an-mung" size={96} />
        <h2 className="m-0 text-xl font-black text-heading">{t('dlgDoneTitle')}</h2>
        {score.total > 0 && <p className="m-0 text-ink">{t('dlgDoneScore', { ok: score.ok, total: score.total })}</p>}
        {practice}
      </div>
    );
  if (end === 'end-retry')
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <CuTit mood="suy-nghi" size={96} />
        <h2 className="m-0 text-xl font-black text-heading">{t('dlgRetryTitle')}</h2>
        <p className="m-0 text-ink">{t('dlgRetryBody')}</p>
        <button type="button" onClick={restart} className="cta urgent" style={{ color: '#fff' }}>
          {t('dlgRetry')}
        </button>
        {practice}
      </div>
    );

  const sceneText = localizeText(node.cutit, dialect);
  const options = node.options.map((option, index) => ({
    text: localizeText(option.text, dialect),
    textEn: option.textEn,
    result: runStep(dialogue, nodeId, index)
  }));
  const correct = pending !== null && isRight(pending.result);
  let feedback: string | undefined;
  if (pending) {
    if (node.a6 && !pending.result.honorificOk) {
      feedback = t('dlgHonorFix', { speaker: node.a6.speaker, listener: node.a6.listener });
    } else if (correct) {
      feedback = t(pending.result.graded ? 'dlgHonorOk' : 'right');
    } else {
      feedback = t('wrong', { answer: options.find((option) => isRight(option.result))?.text ?? '' });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 rounded-2xl bg-surface-2 p-3 text-ink">
        <div className="shrink-0"><CuTit mood="chan-dung" size={56} /></div>
        <div className="min-w-0 flex-1 break-words">
          <p lang="vi" className="m-0">{sceneText}</p>
          {en && <p lang="en" className="m-0 mt-1 text-sm text-ink-soft">{node.cutitEn}</p>}
        </div>
        <ListenButton text={sceneText} label={t('listenSentence')} />
      </div>
      <div className="choices" role="group" aria-label={t('dlgChoose')}>
        {options.map(({ text, textEn, result }, index) => {
          const letter = String.fromCharCode(65 + index);
          const selected = pending?.index === index;
          const mark = pending ? (isRight(result) ? 'right' : selected ? 'wrong' : undefined) : undefined;
          return (
            <div key={`${nodeId}-${index}`} className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                className="choice min-w-0 flex-1"
                aria-pressed={selected}
                data-result={mark}
                style={mark === 'right' ? RIGHT_STYLE : undefined}
                disabled={pending !== null}
                onClick={() => choose(index, result)}
              >
                <span aria-hidden="true">{letter}</span>
                <small className="flex min-w-0 flex-col break-words text-base">
                  <b lang="vi">{text}</b>
                  {en && <small lang="en" className="text-sm font-normal text-ink-soft">{textEn}</small>}
                </small>
              </button>
              <ListenButton text={text} label={t('storyLine', { i: letter })} />
            </div>
          );
        })}
      </div>
      {pending && (
        <div ref={feedbackRef} role="status" className={`ct-feedback feedback scroll-mb-[calc(80px+env(safe-area-inset-bottom))]${correct ? '' : ' wrong'}`}>
          <div className={`reaction ${correct ? 'praise' : 'coach'}`}>
            <FeedbackMascot correct={correct} />
            <strong>{feedback}</strong>
          </div>
          <button type="button" onClick={() => advance(pending.result)} className="cta urgent" style={{ color: '#fff' }}>
            {t('dlgNext')}
          </button>
        </div>
      )}
    </div>
  );
}
