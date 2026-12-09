import { Icon } from '@vietlearning/ui';
import { CU_CAST } from '@vietlearning/ui/cu';
import { memo, useEffect, useState } from 'react';
import type { HonorificInterpretationResult } from '@vietlearning/content';
import { speechService, type SpeechFailure } from '../../services/speechSynthesis';
import { useT } from '../../i18n';
import { SPEEDS } from './options';

interface SentencePanelProps {
  result: HonorificInterpretationResult;
  contextLabel: string;
  fromTable: boolean;
  /** Người nghe lớn tuổi hơn (chọn ảnh Bà Năm hoặc Mai) */
  ageStep: number;
}

/** Câu mẫu trực quan + 3 thành tố ngữ pháp + nghe phát âm. */
export const SentencePanel = memo(function SentencePanel({ result, contextLabel, fromTable, ageStep }: SentencePanelProps) {
  const t = useT();
  const [speaking, setSpeaking] = useState(false);
  const [speed, setSpeed] = useState<number>(1.0);
  const [error, setError] = useState<SpeechFailure | null>(null);
  const elder = ageStep <= 1;

  // Rời màn hình thì dừng đọc
  useEffect(() => () => speechService.stop(), []);

  const toggleSpeak = () => {
    if (speaking) {
      speechService.stop();
      setSpeaking(false);
      return;
    }
    setError(null);
    setSpeaking(true);
    speechService.speak(result.sampleSentence, {
      speed,
      onEnd: () => setSpeaking(false),
      onError: ({ code }) => {
        setSpeaking(false);
        setError(code);
      }
    });
  };

  return (
    <section aria-labelledby="ct-sentence-title" className="card" style={{ marginTop: 14 }}>
      <div className="replies" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 id="ct-sentence-title" className="eyebrow" style={{ fontSize: 11 }}>
          {t('sample')}
        </h2>
        <span className="pill">
          {result.speaker} → {result.listener}
        </span>
      </div>

      <figure className="lookup-note" style={{ margin: '10px 0 0' }}>
        <span aria-hidden="true">
          <img className="cast" src={elder ? CU_CAST.elder : CU_CAST.mai} alt="" width={57} height={60} />
        </span>
        <figcaption style={{ minWidth: 0 }}>
          <blockquote lang="vi" style={{ margin: 0 }}>
            <strong>“{result.sampleSentence}”</strong>
          </blockquote>
          <p>
            {t('fits')} <b>{contextLabel}</b>
            {fromTable && <span className="pill" style={{ marginLeft: 6 }}>{t('fromTable')}</span>}
          </p>
        </figcaption>
      </figure>

      <h3 className="field-label">{t('grammar')}</h3>
      <dl className="chips" style={{ margin: 0 }}>
        <div className="chip">
          <dt>{t('firstPerson')}</dt>
          <dd style={{ margin: 0 }}><b>{result.speaker}</b></dd>
        </div>
        <div className="chip">
          <dt>{t('secondPerson')}</dt>
          <dd style={{ margin: 0 }}><b>{result.listener}</b></dd>
        </div>
        <div className="chip wide">
          <dt>{t('particle')}</dt>
          <dd style={{ margin: 0 }}><b>{result.politeParticle}</b></dd>
        </div>
      </dl>

      <button type="button" className="cta urgent" style={{ marginTop: 14 }} onClick={toggleSpeak} aria-pressed={speaking}>
        <Icon name={speaking ? 'tat-loa' : 'loa'} size={20} />
        {speaking ? t('speaking') : t('listenSample')}
      </button>

      <div className="replies" role="group" aria-label={t('speedGroup')} style={{ marginTop: 10, alignItems: 'center' }}>
        <span className="caption" style={{ fontWeight: 700 }}>{t('speedLabel')}</span>
        {SPEEDS.map((s) => (
          <button key={s} type="button" className="quiet" aria-pressed={speed === s} onClick={() => setSpeed(s)}>
            {s}x
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="oops">
          {t(`speech.${error}`)}
        </p>
      )}
    </section>
  );
});
