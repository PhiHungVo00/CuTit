import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { playSfx } from '@vietlearning/shared/audio';
import { Link } from 'react-router-dom';
import { CuTit, Icon } from '@vietlearning/ui';
import { CuIcon } from '@vietlearning/ui/cu';
import { PracticeFrame } from '@vietlearning/ui/cu-practice';
import '@vietlearning/ui/cu-learn.css';
import '@vietlearning/ui/cu-practice.css';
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
export function ToneLabScreen() {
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
      feedbackRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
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
    <PracticeFrame eyebrow={t('practiceEyebrow')} title={t('toneTitle')}>
      <Link to="/luyen-tap-chung" className="quiet detail-back">
        {t('practiceBack')}
      </Link>
      <section aria-labelledby="ct-tone-card" className="card tone-paper">
        <header className="inset-head">
          <div>
            <p className="eyebrow">{t('toneEyebrow')}</p>
            <h2 id="ct-tone-card">
              {nameOf(tone)} · <span lang="vi">“{tone.syllable}”</span>
            </h2>
            <p className="caption">
              {en ? tone.markEn : tone.mark} · {en ? tone.descriptionEn : tone.description}. {t('example', { meaning: en ? tone.meaningEn : tone.meaning })}
            </p>
          </div>
          <span className="prop mini-detail" aria-hidden="true">
            <CuIcon id="tone-staff-prop" viewBox="0 0 100 82" />
          </span>
        </header>
        <p className="caption">{t('toneIntro')}</p>

        <h3 id="ct-tone-pick" className="tray-label">
          {t('pickTone')}
        </h3>
        <div role="radiogroup" aria-labelledby="ct-tone-pick" onKeyDown={onToneKeyDown} className="choices tone-options">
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
                style={{ flexDirection: 'column', gap: 0 }}
              >
                <b lang="vi">{tn.syllable}</b>
                <small style={{ fontSize: 11, lineHeight: 1.2, fontWeight: 700, fontFamily: 'inherit' }}>{en ? tn.nameEn.replace(' tone', '') : tn.name.replace('Thanh ', '')}</small>
              </button>
            );
          })}
        </div>

        <div className="replies" style={{ marginTop: 12 }}>
          <button type="button" className="quiet" onClick={playSample}>
            <Icon name="loa" size={18} />
            {t('playSample')}
          </button>
        </div>

        <ContourChart
          reference={tone.contour}
          learner={result?.contour ?? null}
          label={t('chartLabel', { tone: nameOf(tone).toLowerCase() }) + (result ? t('chartVsYou') : '')}
        />

        <div style={{ display: 'grid', justifyItems: 'center', gap: 8, paddingTop: 12 }}>
          <button
            type="button"
            className="cta"
            onClick={() => (recording ? void stop() : void start())}
            disabled={status === 'analyzing' || status === 'starting'}
            aria-pressed={recording}
            aria-label={recording ? t('stopRec') : t('startRec')}
            style={{ position: 'relative', width: 80, height: 80, borderRadius: '50%', padding: 0, ...(recording ? { background: 'var(--rust)' } : null) }}
          >
            {/* Vòng mức âm lượng: người học thấy micro đang nghe */}
            {status === 'recording' && (
              <span
                aria-hidden="true"
                style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '4px solid var(--rust)', pointerEvents: 'none', transform: `scale(${1 + level * 0.35})`, opacity: 0.35 + level * 0.5 }}
              />
            )}
            <span aria-hidden="true">{recording ? t('stopShort') : t('recShort')}</span>
          </button>
          <p className="caption" style={{ minHeight: 24, textAlign: 'center' }} aria-live="polite">
            {status === 'idle' && t('status.idle')}
            {status === 'starting' && t('status.starting')}
            {status === 'recording' && t('status.recording', { s: MAX_RECORD_MS / 1000 })}
            {status === 'analyzing' && t('status.analyzing')}
            {(status === 'done' || status === 'error') && t('status.again')}
          </p>
        </div>

        {error && (
          <div role="alert" className="feedback wrong">
            <p style={{ margin: 0 }}>{t(`err.${error}`)}</p>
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
          <div role="status" className={['feedback', v === 'bad' ? 'wrong' : ''].join(' ')}>
            <div className={`reaction ${v === 'bad' ? 'coach' : 'praise'}`}>
              <CuTit mood={v === 'good' ? 'khen' : 'dong-vien'} size={57} />
              <div>
                <strong>
                  {t(`verdict.${v}`)} · {result.targetScore.score}/100
                </strong>
                <span>
                  {result.bestMatch === target
                    ? t('matchesTarget', { tone: nameOf(tone).toLowerCase() })
                    : t('soundsLike', { tone: nameOf(best).toLowerCase(), syllable: best.syllable, tip: (en ? tone.descriptionEn : tone.description).toLowerCase() })}
                </span>
              </div>
            </div>
            <p className="caption">{t('voiceStats', { hz: result.medianHz, ms: result.processingMs })}</p>
          </div>
        )}
        {/* Neo cuộn đặt SAU kết quả; scroll-mb chừa chỗ cho thanh tab dưới đáy */}
        <div ref={feedbackRef} aria-hidden="true" className="scroll-mb-[calc(80px+env(safe-area-inset-bottom))]" />
      </section>
    </PracticeFrame>
  );
}
