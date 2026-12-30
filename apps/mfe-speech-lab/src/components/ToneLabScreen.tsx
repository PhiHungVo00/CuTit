import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { playSfx } from '@vietlearning/shared/audio';
import { Icon, scrollExerciseFeedback } from '@vietlearning/ui';
import { CU_CAST, CuFrame, CuProp } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import type { ReactNode } from 'react';
import type { ToneId } from '@vietlearning/audio-dsp';
import { PitchReferenceFlyweight } from '@vietlearning/content';
import { canOpenAppSettings, getDeviceSpeech, openAppSettings } from '@vietlearning/native';
import { speechRate, useLearner } from '@vietlearning/state';
import { ContourChart, MAX_RECORD_MS, useToneRecorder, verdict } from '@vietlearning/exercises';
import { useT } from '../i18n';

const TONES = PitchReferenceFlyweight.all();

/**
 * Màn hình M2: luyện 6 thanh điệu.
 * Chọn thanh → nghe mẫu → ghi âm → Worker tính contour F0 (A1) và so với mẫu (A2) → biểu đồ + điểm.
 */
export function ToneLabScreen({ back }: { /** Nút quay lại do Host cấp (MFE không biết route) */ back?: ReactNode } = {}) {
  const t = useT();
  const en = useLearner((s) => s.preferences.uiLanguage) === 'en';
  const [target, setTarget] = useState<ToneId>('sac');
  const tone = PitchReferenceFlyweight.get(target);
  const nameOf = (x: typeof tone) => (en ? x.nameEn : x.name);
  const toneButtonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const { status, error, result, level, start, stop } = useToneRecorder(target);
  const recording = status === 'recording' || status === 'starting';
  const onToneKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const direction = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0;
    if (!direction) return;
    const currentIndex = TONES.findIndex((item) => item.id === target);
    const nextIndex = (currentIndex + direction + TONES.length) % TONES.length;
    event.preventDefault();
    setTarget(TONES[nextIndex].id);
    toneButtonsRef.current[nextIndex]?.focus();
  };

  // Trên điện thoại, kết quả/lỗi nằm dưới nút micro (ngoài màn hình): tự cuộn tới khi có
  const feedbackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status === 'done' || status === 'error') {
      scrollExerciseFeedback(feedbackRef.current);
    }
  }, [status]);

  const playSample = () => {
    getDeviceSpeech()
      .speak(tone.syllable, { rate: speechRate(0.8) })
      .catch(() => undefined); // máy không có giọng Việt: bỏ qua, người học vẫn xem được biểu đồ mẫu
  };

  const best = result ? PitchReferenceFlyweight.get(result.bestMatch) : null;
  const v = result ? verdict(result.targetScore.score, result.bestMatch === target) : null;

  // Có kết quả mới ⇒ âm hiệu ứng đúng/sai (playSfx tự im khi đang thu âm; kết quả chỉ có SAU khi thu xong)
  useEffect(() => {
    if (v === 'good') playSfx('dung');
    else if (v === 'bad') playSfx('sai');
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <CuFrame
      zone="practice"
      eyebrow={t('toneEyebrow')}
      title={t('toneTitle')}
      back={back}
    >
      <section aria-labelledby="ct-tone-pick" className="card">
        <header className="inset-head">
          <div>
            <p className="eyebrow">{t('toneRoom')}</p>
            <h2 id="ct-tone-pick">{t('pickTone')}</h2>
            <p className="caption">{t('toneIntro')}</p>
          </div>
          <CuProp id="tone-staff" className="mini-detail" />
        </header>
        <div role="radiogroup" aria-labelledby="ct-tone-pick" onKeyDown={onToneKeyDown} className="tone-options" data-tour="tone-pick">
          {TONES.map((tn, index) => {
            const active = tn.id === target;
            return (
              <button
                key={tn.id}
                ref={(element) => {
                  toneButtonsRef.current[index] = element;
                }}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                disabled={recording || status === 'analyzing'}
                onClick={() => setTarget(tn.id)}
                className="choice"
              >
                <span lang="vi">{tn.syllable.normalize('NFC')}</span>
                <small style={{ fontFamily: '"Be Vietnam Pro", sans-serif' }}>{en ? tn.nameEn.replace(' tone', '') : tn.name.replace('Thanh ', '').normalize('NFC')}</small>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="ct-tone-card" className="card" style={{ marginTop: 14 }}>
        <div className="replies" style={{ justifyContent: 'space-between', alignItems: 'start', flexWrap: 'nowrap' }}>
          <div>
            <h2 id="ct-tone-card">
              {nameOf(tone)} · <span lang="vi">“{tone.syllable}”</span>
            </h2>
            <p className="caption" style={{ marginTop: 4, fontSize: 13 }}>
              {en ? tone.markEn : tone.mark} · {en ? tone.descriptionEn : tone.description}. {t('example', { meaning: en ? tone.meaningEn : tone.meaning })}
            </p>
          </div>
          {/* Chừa 1px vì Chrome đôi lúc đo chiều cao 44px thành 43.99997px. */}
          <button type="button" className="quiet" data-tour="tone-listen" onClick={playSample} style={{ flexShrink: 0, minWidth: 44, minHeight: 45 }}>
            <Icon name="loa" size={18} />
            {t('playSample')}
          </button>
        </div>

        <div style={{ marginTop: 12 }}>
          <ContourChart
            reference={tone.contour}
            learner={result?.contour ?? null}
            label={t('chartLabel', { tone: nameOf(tone).toLowerCase() }) + (result ? t('chartVsYou') : '')}
          />
        </div>

        <button
          type="button"
          onClick={() => (recording ? void stop() : void start())}
          disabled={status === 'analyzing' || status === 'starting'}
          aria-pressed={recording}
          aria-label={recording ? t('stopRec') : t('startRec')}
          className="mic" data-tour="tone-record"
        >
          {/* Vòng mức âm lượng: người học thấy micro đang nghe */}
          {status === 'recording' && <i aria-hidden="true" style={{ transform: `scale(${1 + level * 0.35})`, opacity: 0.35 + level * 0.5 }} />}
          <span aria-hidden="true">{recording ? t('stopShort') : t('recShort')}</span>
        </button>
        <p className="status" aria-live="polite">
          {status === 'idle' && t('status.idle')}
          {status === 'starting' && t('status.starting')}
          {status === 'recording' && t('status.recording', { s: MAX_RECORD_MS / 1000 })}
          {status === 'analyzing' && t('status.analyzing')}
          {(status === 'done' || status === 'error') && t('status.again')}
        </p>

        {error && (
          <div role="alert" className="oops">
            <p>{t(`err.${error}`)}</p>
            {/* Đã từ chối vĩnh viễn thì Android không hỏi lại: đưa thẳng tới trang quyền của app */}
            {error === 'permission-denied' && canOpenAppSettings() && (
              <button type="button" className="quiet" onClick={() => void openAppSettings()} style={{ marginTop: 8 }}>
                <Icon name="cai-dat" size={18} />
                {t('openSettings')}
              </button>
            )}
          </div>
        )}

        {result && v && best && (
          <div role="status" className={v === 'bad' ? 'feedback wrong result' : 'result'} style={{ alignItems: 'start' }}>
            <img className="cast" src={v === 'good' ? CU_CAST.happy : CU_CAST.coach} alt={v === 'good' ? t('cutitGood') : t('cutitCoach')} width={60} height={60} style={{ flex: '0 0 60px' }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="score-line">
                <strong>{t(`verdict.${v}`)}</strong>
                <b>
                  {result.targetScore.score}
                  <small>/100</small>
                </b>
              </div>
              <p style={{ marginTop: 4, fontSize: 14 }}>
                {result.bestMatch === target ? (
                  t('matchesTarget', { tone: nameOf(tone).toLowerCase() })
                ) : (
                  t('soundsLike', { tone: nameOf(best).toLowerCase(), syllable: best.syllable, tip: (en ? tone.descriptionEn : tone.description).toLowerCase() })
                )}
              </p>
              <p className="caption" style={{ marginTop: 4 }}>
                {t('voiceStats', { hz: result.medianHz, ms: result.processingMs })}
              </p>
            </div>
          </div>
        )}
        {/* Neo cuộn đặt SAU kết quả; scroll-mb chừa chỗ cho thanh tab dưới đáy */}
        <div ref={feedbackRef} aria-hidden="true" className="scroll-mb-[calc(80px+env(safe-area-inset-bottom))]" />
      </section>
    </CuFrame>
  );
}
