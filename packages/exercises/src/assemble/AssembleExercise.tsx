import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { findLetter, rimeText, type ToneId } from '@vietlearning/content';
import { useUiLanguage } from '@vietlearning/state';
import { Icon } from '@vietlearning/ui';
import { playText } from '../audio/coursePlayer';
import { toneName } from '../build';
import { answerFeedback, AudioUnavailable, FeedbackMascot } from '../feedback';
import { useT } from '../i18n';
import type { ExerciseItem, ExerciseResult } from '../types';

type AssembleItem = Extract<ExerciseItem, { kind: 'assemble' }>;
type Piece = { id: string; text: string; label?: string };
const SyllableDetails = lazy(() => import('../teach/SyllableDetails'));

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
      <p className="tray-label">{label}</p>
      <div role="radiogroup" aria-label={label} className="replies">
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
            className="quiet word"
          >
            {piece.text}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function AssembleExercise({ item, retryAtEnd, onDone, onSkip }: { item: AssembleItem; retryAtEnd?: boolean; onDone(r: ExerciseResult): void; onSkip?(): void }) {
  const t = useT();
  const language = useUiLanguage();
  const [onset, setOnset] = useState<string>();
  const [rime, setRime] = useState<string>();
  const [tone, setTone] = useState<ToneId>();
  const [checked, setChecked] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const sample = useRef<AbortController>();
  useEffect(() => () => sample.current?.abort(), []);

  async function listen() {
    sample.current?.abort();
    sample.current = new AbortController();
    const { signal } = sample.current;
    setUnavailable(false);
    const played = await playText(item.text, item.voice, { signal });
    if (!signal.aborted) setUnavailable(!played);
  }

  const ready = onset !== undefined && rime !== undefined && tone !== undefined;
  const correct = onset === (item.target.onset ?? '') && rime === item.target.rime && tone === item.target.tone;
  const onsets = item.pieces.onsets.map((id) => id ? { id, text: findLetter(id)?.glyph ?? id } : { id, text: '∅', label: t('assembleNoOnset') });
  const rimes = item.pieces.rimes.map((id) => ({ id, text: rimeText(id) ?? id }));
  const tones = item.pieces.tones.map((id) => ({ id, text: toneName(id, language) }));
  const solution = [
    item.target.onset ? findLetter(item.target.onset)?.glyph : t('assembleNoOnset'),
    rimeText(item.target.rime),
    toneName(item.target.tone, language)
  ];
  const preview = [
    onsets.find((piece) => piece.id === onset)?.text,
    rimes.find((piece) => piece.id === rime)?.text,
    tones.find((piece) => piece.id === tone)?.text
  ];
  return (
    <div className="ex-stack assemble">
      <button type="button" className="quiet" onClick={listen}>
        <Icon name="loa" size={20} />
        {t('playSample')}
      </button>
      {unavailable && <AudioUnavailable />}
      <div role="group" aria-label={t('assembleSelection')} className="phrase assemble-preview">
        {preview.map((piece, index) => <span key={index} className="quiet word">{piece ?? '—'}</span>)}
      </div>
      <Pieces label={t('assembleOnset')} pieces={onsets} selected={onset} checked={checked} onSelect={setOnset} />
      <Pieces label={t('assembleRime')} pieces={rimes} selected={rime} checked={checked} onSelect={setRime} />
      <Pieces<ToneId> label={t('assembleTone')} pieces={tones} selected={tone} checked={checked} onSelect={setTone} />
      {checked ? (
        <div role="status" className={`ct-feedback feedback${correct ? '' : ' wrong'}`}>
          <div className={`reaction ${correct ? 'praise' : 'coach'}`}>
            <FeedbackMascot correct={correct} />
            <div>
              <strong>{t(correct ? 'right' : 'assembleWrong')}</strong>
              <strong lang="vi" className="ex-word">{item.text}</strong>
              {!correct && retryAtEnd !== undefined && solution.every(Boolean) && <span className="block">{solution.join(' + ')}</span>}
              {onset && onset !== item.target.onset && (
                <Suspense fallback={null}>
                  <SyllableDetails syllableId={item.key.slice('assemble:'.length)} chosenOnset={onset} targetOnset={item.target.onset} />
                </Suspense>
              )}
              {!correct && retryAtEnd && <span className="mt-1 block font-bold">{t('retryAtEnd')}</span>}
            </div>
          </div>
          <button type="button" autoFocus className="cta urgent" onClick={() => onDone({ key: item.key, correct, skipped: false, quality: correct ? 5 : 1, answer: item.text })}>
            {t('next')}
          </button>
        </div>
      ) : (
        <>
          <div className="thumb-bar">
            <button type="button" className="cta urgent" disabled={!ready} onClick={() => {
              setChecked(true);
              answerFeedback(correct);
            }}>
              {t('assembleCheck')}
            </button>
            {onSkip && (
              <button type="button" onClick={onSkip} className="mt-3 block min-h-[46px] w-full rounded-xl border border-line bg-surface px-4 text-[17px] font-extrabold text-ink-soft">
                {t('cantListen')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
