import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { HONORIFIC_PAIRS_20 } from '@vietlearning/content';
import { useLearner } from '@vietlearning/state';
import { CuScreen, CuIcon } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-learn.css';
import { CuTitWisdomCard } from './CuTitWisdomCard';
import { useT } from '../i18n';

// Drawer (kèm Radix Dialog ~13KB gzip) chỉ tải khi người dùng cần: tải trước lúc chạm nút, mở khi nhả tay
const loadDrawer = () => import('./HonorificExplorerDrawer');
const HonorificExplorerDrawer = lazy(() => loadDrawer().then((m) => ({ default: m.HonorificExplorerDrawer })));
import { ControlPanel } from './honorific/ControlPanel';
import { SentencePanel } from './honorific/SentencePanel';
import { useHonorificPlayground } from './honorific/useHonorificPlayground';
import { type Theme } from './honorific/options';

export interface HonorificMatrixScreenProps {
  /** Chỉ dùng cho khung giả lập dev: bình thường giao diện do Cài đặt quyết định (data-theme trên <html>). */
  theme?: Theme;
  /** @deprecated Công tắc sáng/tối đã gỡ khỏi màn này; giữ prop để host cũ vẫn biên dịch. */
  onThemeChange?: (theme: Theme) => void;
  onPairChange?: (pair: { speaker: string; listener: string; pairId: string }) => void;
  /** nút quay lại do host dựng (MFE không phụ thuộc router) */
  back?: (label: string) => ReactNode;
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
    <CuScreen eyebrow={t('matrixEyebrow')} title={t('matrixTitle')} zone="trail" back={back?.(t('backPath'))}>
      <div data-theme={theme} className="ex">
        <header className="inset-head" style={{ margin: 0 }}>
          <div>
            <p className="eyebrow">{t('lookupEyebrow')}</p>
            <p className="caption">{t('matrixIntro')}</p>
            <button
              type="button"
              className="quiet"
              style={{ marginTop: 8 }}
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
          <span className="prop mini-detail" aria-hidden="true">
            <CuIcon id="card-book-prop" viewBox="0 0 100 82" />
          </span>
        </header>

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

        <SentencePanel result={result} contextLabel={contextLabel} fromTable={state.explicitPair !== null} elder={state.ageStep <= 1} />

        <CuTitWisdomCard wisdom={wisdom} explanation={explanation} relationName={relationName} />
      </div>

      {drawerMounted && (
        <Suspense fallback={null}>
          <HonorificExplorerDrawer isOpen={drawerOpen} onClose={closeDrawer} onSelectPair={pg.applyPair} theme={theme} returnFocusRef={drawerButtonRef} />
        </Suspense>
      )}
    </CuScreen>
  );
}
