import { Suspense, lazy, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { HONORIFIC_PAIRS_20 } from '@vietlearning/content';
import { useLearner } from '@vietlearning/state';
import { CU_CAST, CuFrame, CuIcon, CuProp } from '@vietlearning/ui/cu';
import type { RelationCategory } from '@vietlearning/content';
import '@vietlearning/ui/cu-know.css';
import { CuTitWisdomCard } from './CuTitWisdomCard';
import { useT } from '../i18n';

// Drawer (kèm Radix Dialog ~13KB gzip) chỉ tải khi người dùng cần: tải trước lúc chạm nút, mở khi nhả tay
const loadDrawer = () => import('./HonorificExplorerDrawer');
const HonorificExplorerDrawer = lazy(() => loadDrawer().then((m) => ({ default: m.HonorificExplorerDrawer })));
import { ControlPanel } from './honorific/ControlPanel';
import { SentencePanel } from './honorific/SentencePanel';
import { useHonorificPlayground } from './honorific/useHonorificPlayground';
import { type Theme, type AgeStep, type ContextStep, type PartnerGender } from './honorific/options';

/** Ba lối tra cứu nhanh của prototype: người đối diện → bộ tham số đưa vào A6 (vẫn chỉnh tiếp được ở bàn chi tiết) */
const WHO: { id: 'grandma' | 'aunt' | 'friend'; relation: RelationCategory; age: AgeStep; ctx: ContextStep; partner: PartnerGender }[] = [
  { id: 'grandma', relation: 'traditional', age: 0, ctx: 0, partner: 'female' },
  { id: 'aunt', relation: 'kin', age: 0, ctx: 1, partner: 'female' },
  { id: 'friend', relation: 'social', age: 2, ctx: 2, partner: 'neutral' }
];

export interface HonorificMatrixScreenProps {
  /** Chỉ dùng cho khung giả lập dev: bình thường giao diện do Cài đặt quyết định (data-theme trên <html>). */
  theme?: Theme;
  /** @deprecated Công tắc sáng/tối đã gỡ khỏi màn này; giữ prop để host cũ vẫn biên dịch. */
  onThemeChange?: (theme: Theme) => void;
  /** Nút quay lại do Host cấp (MFE không biết route) */
  back?: ReactNode;
  onPairChange?: (pair: { speaker: string; listener: string; pairId: string }) => void;
}

/**
 * Màn hình M3: Ma trận đại từ xưng hô (Thuật toán A6).
 * Logic nằm trong useHonorificPlayground; màu lấy từ design tokens qua data-theme,
 * nên đổi giao diện không remount và giữ nguyên lựa chọn của người học.
 */
export function HonorificMatrixScreen({ theme, onPairChange, back }: HonorificMatrixScreenProps) {
  const t = useT();
  const en = useLearner((s) => s.preferences.uiLanguage) === 'en';
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMounted, setDrawerMounted] = useState(false);
  const drawerButtonRef = useRef<HTMLButtonElement | null>(null);
  const openDrawer = () => {
    setDrawerMounted(true);
    setDrawerOpen(true);
  };
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  const pg = useHonorificPlayground();
  const { state, result } = pg;

  const applyWho = (w: (typeof WHO)[number]) => {
    pg.setRelation(w.relation);
    pg.setAgeStep(w.age);
    pg.setContextStep(w.ctx);
    pg.setPartnerGender(w.partner);
  };
  const activeWho = WHO.find(
    (w) => state.explicitPair === null && w.relation === state.relation && w.age === state.ageStep && w.ctx === state.contextStep && w.partner === state.partnerGender
  );
  // Như prototype: mở màn là đã có sẵn một câu mẫu (Bà); chỉ chạy một lần
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    applyWho(WHO[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const castById = { grandma: CU_CAST.elder, aunt: CU_CAST.wave, friend: CU_CAST.mai };
  const cast = activeWho ? castById[activeWho.id] : state.ageStep === 0 ? CU_CAST.elder : state.ageStep === 1 ? CU_CAST.wave : CU_CAST.mai;

  useEffect(() => {
    onPairChange?.({ speaker: result.speaker, listener: result.listener, pairId: result.pairId });
  }, [result.speaker, result.listener, result.pairId, onPairChange]);

  const relationName = t(`relation.${state.relation}`);
  const contextLabel = `${t(`context.${state.contextStep}`)} • ${t(`age.${state.ageStep}`)}`;
  // Giao diện tiếng Anh: lời giải thích/lời dặn lấy từ bản dịch của cặp tương ứng (A6 trả pairId)
  const pairEn = en ? HONORIFIC_PAIRS_20.find((p) => p.id === result.pairId) : undefined;
  const wisdom = pairEn?.wisdomEn ?? result.wisdomTip;
  const explanation = pairEn?.explanationEn ?? result.explanation;

  return (
    <CuFrame
      zone="trail"
      eyebrow={t('matrixEyebrow')}
      title={t('matrixTitle')}
      folio={{ prop: 'village', label: t('matrixFolio') }}
      back={
        <div className="replies" style={{ justifyContent: 'space-between', alignItems: 'start', marginBottom: 13 }}>
          {back}
          <button
            type="button"
            className="quiet"
            onPointerDown={() => void loadDrawer()}
            onFocus={() => void loadDrawer()}
            onClick={(e) => {
              drawerButtonRef.current = e.currentTarget;
              openDrawer();
            }}
            aria-haspopup="dialog"
          >
            {t('pairsButton')}
          </button>
        </div>
      }
    >
      <section aria-labelledby="ct-who-title" className="card lookup-paper">
        <header className="inset-head">
          <div>
            <p className="eyebrow">{t('quickLookup')}</p>
            <h2 id="ct-who-title">{t('whoTitle')}</h2>
            <p className="caption">{t('whoHint')}</p>
          </div>
          <CuProp id="card-book" className="mini-detail" />
        </header>
        <div className="replies people-tabs" role="group" aria-label={t('whoLabel')}>
          {WHO.map((w) => (
            <button key={w.id} type="button" className="quiet" aria-pressed={activeWho?.id === w.id} onClick={() => applyWho(w)}>
              <CuIcon id="user" />
              {t(`who.${w.id}`)}
            </button>
          ))}
        </div>
        <figure className="lookup-note" role="status">
          <span aria-hidden="true">
            <img className="cast" src={cast} alt="" width={57} height={60} />
          </span>
          <figcaption style={{ minWidth: 0 }}>
            <p className="eyebrow">
              {t('sampleTag')} · {result.speaker} → {result.listener}
            </p>
            <blockquote lang="vi" style={{ margin: 0 }}>
              <strong style={result.sampleSentence.length > 26 ? { fontSize: 17 } : undefined}>“{result.sampleSentence}”</strong>
            </blockquote>
            <p>
              {t('fits')} {contextLabel}
              {state.explicitPair !== null && ` · ${t('fromTable')}`}
            </p>
          </figcaption>
        </figure>
      </section>

      <ControlPanel
        relation={state.relation}
        ageStep={state.ageStep}
        contextStep={state.contextStep}
        userGender={state.userGender}
        partnerGender={state.partnerGender}
        isReversed={state.isReversed}
        setRelation={pg.setRelation}
        setAgeStep={pg.setAgeStep}
        setContextStep={pg.setContextStep}
        setUserGender={pg.setUserGender}
        setPartnerGender={pg.setPartnerGender}
        toggleReversed={pg.toggleReversed}
      />

      <SentencePanel result={result} />

      <CuTitWisdomCard wisdom={wisdom} explanation={explanation} relationName={relationName} />

      {drawerMounted && (
        <Suspense fallback={null}>
          <HonorificExplorerDrawer isOpen={drawerOpen} onClose={closeDrawer} onSelectPair={pg.applyPair} theme={theme} returnFocusRef={drawerButtonRef} />
        </Suspense>
      )}
    </CuFrame>
  );
}
