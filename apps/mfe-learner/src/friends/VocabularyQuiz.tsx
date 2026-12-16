import { useId, useRef, useState } from 'react';
import { defineMessages } from '@vietlearning/state';

const { useT } = defineMessages({
  question: 'Câu {i}/{n} · Chọn nghĩa tiếng Anh', next: 'Câu tiếp', back: 'Câu trước', submit: 'Nộp bài',
}, {
  question: 'Question {i}/{n} · Choose the English meaning', next: 'Next question', back: 'Previous question', submit: 'Submit',
});

export function VocabularyQuiz({ round, busy, submit }: { round: { questions: { prompt: string; options: string[] }[] }; busy: boolean; submit: (answers: number[]) => void }) {
  const t = useT();
  const group = useId();
  const [answers, setAnswers] = useState<number[]>([]);
  const [i, setIndex] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const current = round.questions[i];
  const last = i === round.questions.length - 1;
  const go = (index: number) => {
    setIndex(index);
    heading.current?.focus();
  };
  return (
    <>
      <div aria-hidden="true" className="qbar" style={{ height: 6 }}>
        <div style={{ width: ((i + 1) / round.questions.length) * 100 + '%' }} />
      </div>
      <h3 ref={heading} lang="vi" tabIndex={-1} style={{ fontSize: '1.6rem', textAlign: 'center' }} aria-live="polite">{current.prompt}</h3>
      <fieldset key={i} className="pref-choice" disabled={busy}>
        <legend>{t('question', { i: i + 1, n: round.questions.length })}</legend>
        {current.options.map((option, at) => (
          <label key={at} className={answers[i] === at ? 'on' : ''}>
            <input type="radio" name={group} value={at} checked={answers[i] === at}
              onChange={() => {
                const next = [...answers];
                next[i] = at;
                setAnswers(next);
              }} />
            <span lang="en">{option}</span>
          </label>
        ))}
      </fieldset>
      <div style={{ display: 'flex', gap: 8 }}>
        {i > 0 && <button type="button" className="quiet block" disabled={busy} onClick={() => go(i - 1)}>{t('back')}</button>}
        <button type="button" className="cta block" disabled={busy || answers[i] === undefined}
          onClick={() => last ? submit(answers) : go(i + 1)}>{t(last ? 'submit' : 'next')}</button>
      </div>
    </>
  );
}
