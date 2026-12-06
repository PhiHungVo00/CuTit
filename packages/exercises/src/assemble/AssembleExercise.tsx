import { useState, type KeyboardEvent } from 'react';
import { findLetter, rimeText, type ToneId } from '@vietlearning/content';
import { useUiLanguage } from '@vietlearning/state';
import { Button, Icon } from '@vietlearning/ui';
import { playText } from '../audio/coursePlayer';
import { toneName } from '../build';
import { answerFeedback, FeedbackMascot } from '../feedback';
import { useT } from '../i18n';
import type { ExerciseItem, ExerciseResult } from '../types';

type AssembleItem = Extract<ExerciseItem, { kind: 'assemble' }>;
type Piece = { id: string; text: string; label?: string };

function Pieces<T extends string>({ label, pieces, selected, checked, onSelect }: {
  label: string;
  pieces: Array<Piece & { id: T }>;
  selected: T | undefined;
  checked: boolean;
  onSelect(id: T): void;
}) {
  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const { key } = event;
    const step = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + pieces.length) % pieces.length;
    onSelect(pieces[next]!.id);
    event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
  }
  return (
    <div>
      <p className="mb-2 mt-0 text-sm font-bold text-ink-soft">{label}</p>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        {pieces.map((piece, index) => (
          <button
            key={piece.id}
            type="button"
            role="radio"
            aria-label={piece.label}
            aria-checked={selected === piece.id}
            tabIndex={(selected === undefined ? index === 0 : selected === piece.id) ? 0 : -1}
            disabled={checked}
            onClick={() => onSelect(piece.id)}
            onKeyDown={(event) => moveFocus(event, index)}
            className={`min-h-12 min-w-12 rounded-xl border-2 px-3 py-1 font-bold ${selected === piece.id ? 'border-accent bg-accent-soft text-heading' : 'border-line bg-surface-2 text-ink'}`}
          >
            {piece.text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AssembleExercise({ item, onDone }: { item: AssembleItem; onDone(r: ExerciseResult): void }) {
  const t = useT();
  const language = useUiLanguage();
  const [onset, setOnset] = useState<string>();
  const [rime, setRime] = useState<string>();
  const [tone, setTone] = useState<ToneId>();
  const [checked, setChecked] = useState(false);
  const ready = onset !== undefined && rime !== undefined && tone !== undefined;
  const correct = onset === (item.target.onset ?? '') && rime === item.target.rime && tone === item.target.tone;
  const onsets = item.pieces.onsets.map((id) => id ? { id, text: findLetter(id)?.glyph ?? id } : { id, text: '∅', label: t('assembleNoOnset') });
  const rimes = item.pieces.rimes.map((id) => ({ id, text: rimeText(id) ?? id }));
  const tones = item.pieces.tones.map((id) => ({ id, text: toneName(id, language) }));
  const preview = [
    onsets.find((piece) => piece.id === onset)?.text,
    rimes.find((piece) => piece.id === rime)?.text,
    tones.find((piece) => piece.id === tone)?.text
  ];
  return (
    <div className="flex flex-col gap-3">
      <Button variant="secondary" className="self-start" onClick={() => void playText(item.text, item.voice)}>
        <Icon name="loa" size={20} />
        {t('playSample')}
      </Button>
      <div role="group" aria-label={t('assembleSelection')} className="flex flex-wrap items-center justify-center gap-2 rounded-xl bg-sunken p-3 font-bold text-ink">
        {preview.map((piece, index) => <span key={index} className="min-w-12 rounded-md bg-surface px-2 py-1 text-center">{piece ?? '—'}</span>)}
      </div>
      <Pieces label={t('assembleOnset')} pieces={onsets} selected={onset} checked={checked} onSelect={setOnset} />
      <Pieces label={t('assembleRime')} pieces={rimes} selected={rime} checked={checked} onSelect={setRime} />
      <Pieces<ToneId> label={t('assembleTone')} pieces={tones} selected={tone} checked={checked} onSelect={setTone} />
      {checked ? (
        <>
          <div role="status" className={`flex items-center gap-3 rounded-xl p-3 ${correct ? 'bg-accent-soft text-heading' : 'bg-danger-soft text-danger-ink'}`}>
            <FeedbackMascot correct={correct} />
            <strong>{correct ? `${t('right')}${item.text}` : t('wrong', { answer: item.text })}</strong>
          </div>
          <Button autoFocus onClick={() => onDone({ key: item.key, correct, skipped: false, quality: correct ? 5 : 1, answer: item.text })}>
            {t('next')}
          </Button>
        </>
      ) : (
        <Button disabled={!ready} onClick={() => {
          setChecked(true);
          answerFeedback(correct);
        }}>
          {t('assembleCheck')}
        </Button>
      )}
    </div>
  );
}
