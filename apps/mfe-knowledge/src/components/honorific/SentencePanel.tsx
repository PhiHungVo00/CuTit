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
  /** người đối diện lớn tuổi hơn mình => Bà Năm, còn lại => Mai */
  elder: boolean;
}

/** Câu mẫu trực quan + 3 thành tố ngữ pháp + nghe phát âm. */
export const SentencePanel = memo(function SentencePanel({ result, contextLabel, fromTable, elder }: SentencePanelProps) {
  const t = useT();
  const [speaking, setSpeaking] = useState(false);
  const [speed, setSpeed] = useState<number>(1.0);
  const [error, setError] = useState<SpeechFailure | null>(null);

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
    <section aria-labelledby="ct-sentence-title" className="card ex [contain-intrinsic-size:auto_520px] [content-visibility:auto]">
      <div className="feedback lookup-note">
        <img className="cast" src={elder ? CU_CAST.elder : CU_CAST.mai} alt="" width="74" height="91" loading="lazy" decoding="async" />
        <div>
          <p id="ct-sentence-title" className="eyebrow">
            {t('sample')} · {result.speaker} → {result.listener}
          </p>
          <blockquote lang="vi" style={{ margin: 0 }}>
            <strong>“{result.sampleSentence}”</strong>
          </blockquote>
          <p className="caption">
            {t('fits')} <b>{contextLabel}</b>
            {fromTable && <> · {t('fromTable')}</>}
          </p>
        </div>
      </div>

      <div>
        <h3 className="tray-label">{t('grammar')}</h3>
        <dl className="replies" style={{ margin: 0 }}>
          {[
            [t('firstPerson'), result.speaker],
            [t('secondPerson'), result.listener],
            [t('particle'), result.politeParticle]
          ].map(([term, value]) => (
            <div key={term} className="pill" style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '6px 11px' }}>
              <dt className="eyebrow">{term}</dt>
              <dd style={{ margin: 0, fontWeight: 800 }}>{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <button type="button" className="cta urgent" onClick={toggleSpeak} aria-pressed={speaking}>
        <Icon name={speaking ? 'tat-loa' : 'loa'} size={20} />
        {speaking ? t('speaking') : t('listenSample')}
      </button>

      <div className="chips c3" role="group" aria-label={t('speedGroup')}>
        {SPEEDS.map((s) => (
          <button key={s} type="button" className="quiet" aria-pressed={speed === s} onClick={() => setSpeed(s)}>
            {s}x
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="feedback wrong">
          {t(`speech.${error}`)}
        </p>
      )}
    </section>
  );
});
