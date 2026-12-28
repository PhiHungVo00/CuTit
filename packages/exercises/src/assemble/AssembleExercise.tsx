import { Fragment, lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { findLetter, rimeText, type ToneId } from '@vietlearning/content';
import { useUiLanguage } from '@vietlearning/state';
import { Icon } from '@vietlearning/ui';
import { playText } from '../audio/coursePlayer';
import { toneName } from '../build';
import { answerFeedback, AudioUnavailable, FeedbackMascot } from '../feedback';
import { useT } from '../i18n';
import type { ExerciseItem, ExerciseResult } from '../types';
import { composeSyllable, TONE_GLYPHS } from './composeSyllable';

type AssembleItem = Extract<ExerciseItem, { kind: 'assemble' }>;
type Piece = { id: string; text: string; label?: string; glyph?: string };
const SyllableDetails = lazy(() => import('../teach/SyllableDetails'));

const FONT_UI = "'Be Vietnam Pro', system-ui, sans-serif";
const FONT_MARK = "'Be Vietnam Pro', Arial, sans-serif";

const PREVIEW_BOX_STYLE: CSSProperties = {
  minHeight: 132,
  padding: '18px 16px 14px',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  border: '1.5px dashed var(--green)',
  borderRadius: 16,
  background: 'var(--paper)',
  boxShadow: 'none',
  marginBottom: 2,
};

const SYLLABLE_STYLE: CSSProperties = {
  fontFamily: 'var(--display)',
  fontWeight: 800,
  fontSize: 'clamp(48px, 16vw, 68px)',
  lineHeight: 1.2,
  letterSpacing: '0.01em',
  display: 'block',
  textAlign: 'center',
  overflowWrap: 'anywhere',
};

const FORMULA_STYLE: CSSProperties = {
  fontFamily: FONT_UI,
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--muted)',
  display: 'inline-flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  justifyContent: 'center',
  gap: 6,
  minHeight: 24,
};

const FORMULA_TONE_STYLE: CSSProperties = {
  fontFamily: FONT_MARK,
  fontSize: 20,
  fontWeight: 800,
  lineHeight: 1,
  color: 'var(--ct-chip2-ink)',
  background: 'var(--ct-chip2-bg)',
  borderRadius: 6,
  padding: '2px 7px 1px',
};

const TRAY_STYLE: CSSProperties = {
  background: 'var(--ct-sunken)',
  borderRadius: 16,
  padding: 12,
  display: 'grid',
  gap: 10,
};

const TILE_STYLE: CSSProperties = {
  width: '100%',
  minWidth: 48,
  minHeight: 58,
  padding: '8px 6px',
  fontSize: 'clamp(18px, 5.8vw, 24px)',
  lineHeight: 1.2,
  borderRadius: 12,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  overflowWrap: 'anywhere',
};

const TONE_TILE_BASE: CSSProperties = {
  width: '100%',
  minWidth: 48,
  minHeight: 68,
  padding: '7px 6px 6px',
  borderRadius: 12,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 2,
  background: 'var(--ct-chip2-bg)',
  border: '1px solid var(--ct-chip2-line)',
  color: 'var(--ct-chip2-ink)',
  boxShadow: '0 2px 0 color-mix(in srgb, var(--ct-chip2-line), #8b551e 28%)',
};

const TONE_TILE_CHECKED: CSSProperties = {
  ...TONE_TILE_BASE,
  background: 'color-mix(in srgb, var(--ct-chip2-bg), var(--ct-chip2-line) 26%)',
  border: '1.5px solid var(--green)',
  color: 'var(--ink)',
  boxShadow: 'inset 0 -3px var(--green)',
};

const TONE_GLYPH_STYLE: CSSProperties = {
  fontFamily: FONT_MARK,
  fontSize: 30,
  lineHeight: 1.15,
  fontWeight: 800,
  color: 'inherit',
  display: 'block',
};

const TONE_NAME_STYLE: CSSProperties = {
  fontFamily: FONT_UI,
  fontSize: 12,
  lineHeight: 1.15,
  fontWeight: 700,
  display: 'block',
};

const LEGEND_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 14,
  marginTop: -2,
  fontFamily: FONT_UI,
  fontSize: 12,
  fontWeight: 700,
  color: 'var(--muted)',
};

const DOT_BASE: CSSProperties = {
  display: 'inline-block',
  width: 10,
  height: 10,
  borderRadius: '50%',
  marginRight: 6,
  verticalAlign: -1,
};

function shortToneName(fullName: string, language: 'vi' | 'en'): string {
  return language === 'vi' ? fullName.replace(/^thanh /, '') : fullName.replace(/ tone$/, '');
}

function Pieces<T extends string>({ label, pieces, selected, checked, isTone, onSelect }: {
  label: string;
  pieces: Array<Piece & { id: T }>;
  selected: T | undefined;
  checked: boolean;
  isTone?: boolean;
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
  const gridTemplateColumns = pieces.length <= 3
    ? `repeat(${Math.max(1, pieces.length)}, minmax(0, 1fr))`
    : isTone
      ? 'repeat(auto-fit, minmax(68px, 1fr))'
      : 'repeat(auto-fit, minmax(52px, 1fr))';
  return (
    <div role="radiogroup" aria-label={label} style={{ display: 'grid', gridTemplateColumns, gap: pieces.length > 3 ? 8 : 10 }}>
      {pieces.map((piece, index) => {
        const isChecked = selected === piece.id;
        return (
          <button
            key={piece.id}
            type="button"
            role="radio"
            aria-label={piece.label}
            aria-checked={isChecked}
            tabIndex={(selected === undefined ? index === 0 : isChecked) ? 0 : -1}
            disabled={checked}
            onClick={() => onSelect(piece.id)}
            onKeyDown={(event) => moveFocus(event, index)}
            className="quiet word"
            style={isTone ? (isChecked ? TONE_TILE_CHECKED : TONE_TILE_BASE) : TILE_STYLE}
          >
            {isTone && piece.glyph ? (
              <>
                <span aria-hidden="true" style={TONE_GLYPH_STYLE}>{piece.glyph}</span>
                <span aria-hidden="true" style={{ ...TONE_NAME_STYLE, color: isChecked ? 'var(--green)' : 'var(--ct-chip2-ink)' }}>
                  {piece.text}
                </span>
              </>
            ) : piece.text}
          </button>
        );
      })}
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
  const tones = item.pieces.tones.map((id) => {
    const full = toneName(id, language);
    return { id, text: shortToneName(full, language), label: full, glyph: TONE_GLYPHS[id] };
  });
  const solution = [
    item.target.onset ? findLetter(item.target.onset)?.glyph : t('assembleNoOnset'),
    rimeText(item.target.rime),
    toneName(item.target.tone, language)
  ];

  const selectedOnset = onsets.find((piece) => piece.id === onset);
  const selectedRime = rimes.find((piece) => piece.id === rime);
  const selectedTone = tones.find((piece) => piece.id === tone);
  const composed = composeSyllable(
    onset === undefined ? undefined : onset === '' ? '' : selectedOnset?.text,
    selectedRime?.text,
    tone,
  );
  const formulaParts: Array<{ key: string; text: string; isTone?: boolean }> = [];
  if (selectedOnset) formulaParts.push({ key: 'o', text: selectedOnset.text });
  if (selectedRime) formulaParts.push({ key: 'r', text: selectedRime.text });
  if (selectedTone) formulaParts.push({ key: 't', text: selectedTone.glyph, isTone: true });

  return (
    <div className="ex-stack assemble" style={{ gap: 12 }}>
      <button type="button" className="quiet" style={{ minHeight: 48 }} onClick={listen}>
        <Icon name="loa" size={20} />
        {t('playSample')}
      </button>
      {unavailable && <AudioUnavailable />}
      <div role="group" aria-label={t('assembleSelection')} className="phrase assemble-preview" style={PREVIEW_BOX_STYLE}>
        {composed ? (
          <span lang="vi" style={{ ...SYLLABLE_STYLE, color: 'var(--ink)' }}>{composed}</span>
        ) : tone !== undefined ? (
          <span style={{ ...SYLLABLE_STYLE, color: 'var(--ct-chip2-ink)' }}>{TONE_GLYPHS[tone]}</span>
        ) : (
          <span style={{ ...SYLLABLE_STYLE, color: 'var(--muted)' }}>{onset === '' ? '∅' : '—'}</span>
        )}
        <span aria-hidden="true" style={FORMULA_STYLE}>
          {formulaParts.map((part, index) => (
            <Fragment key={part.key}>
              {index > 0 && <span>+</span>}
              <span style={part.isTone ? FORMULA_TONE_STYLE : undefined}>{part.text}</span>
            </Fragment>
          ))}
        </span>
      </div>
      <div style={TRAY_STYLE}>
        <Pieces label={t('assembleOnset')} pieces={onsets} selected={onset} checked={checked} onSelect={setOnset} />
        <Pieces label={t('assembleRime')} pieces={rimes} selected={rime} checked={checked} onSelect={setRime} />
        <Pieces<ToneId> label={t('assembleTone')} pieces={tones} selected={tone} checked={checked} isTone onSelect={setTone} />
      </div>
      <div aria-hidden="true" style={LEGEND_STYLE}>
        <span><i style={{ ...DOT_BASE, background: 'var(--card)', border: '1px solid var(--line)' }} />{t('assembleLegendLetter')}</span>
        <span><i style={{ ...DOT_BASE, background: 'var(--ct-chip2-bg)', border: '1px solid var(--ct-chip2-line)' }} />{t('assembleLegendTone')}</span>
      </div>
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
        <div className="thumb-bar" style={{ marginTop: 8 }}>
          <button type="button" className="cta urgent" disabled={!ready} onClick={() => {
            setChecked(true);
            answerFeedback(correct);
          }}>
            {t('assembleCheck')}
          </button>
          {onSkip && (
            <button type="button" onClick={onSkip} style={{ minHeight: 48 }} className="mt-3 block min-h-[46px] w-full rounded-xl border border-line bg-surface px-4 text-[17px] font-extrabold text-ink-soft">
              {t('cantListen')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
