import { Button } from '@vietlearning/ui';
import { useI18n, type T } from '../i18n.js';
import type { AdminRoute } from '../navigation.js';
import { OpsGlyph, type OpsIcon } from '../ops.js';
import type { ServerHealthState, WorkCardId, WorkCardState, WorkSummary } from './useWorkSummary.js';
import './overview.css';

type I18nKey = Parameters<T>[0];

type CardMeta = {
  icon: OpsIcon;
  titleKey: I18nKey;
  hintKey: I18nKey;
  target: AdminRoute;
};

const CARD_META: Record<WorkCardId, CardMeta> = {
  feedback: {
    icon: 'inbox',
    titleKey: 'overviewFeedbackTitle',
    hintKey: 'overviewFeedbackHint',
    target: { section: 'can-xu-ly', tab: 'gop-y' },
  },
  reports: {
    icon: 'chat',
    titleKey: 'overviewReportsTitle',
    hintKey: 'overviewReportsHint',
    target: { section: 'can-xu-ly', tab: 'bao-cao' },
  },
  contentReview: {
    icon: 'stamp',
    titleKey: 'overviewContentReviewTitle',
    hintKey: 'overviewContentReviewHint',
    target: { section: 'bai-hoc', tab: 'duyet', sub: 'noi-dung' },
  },
  audioReview: {
    icon: 'audio',
    titleKey: 'overviewAudioReviewTitle',
    hintKey: 'overviewAudioReviewHint',
    target: { section: 'bai-hoc', tab: 'duyet', sub: 'tieng-cho-nghe' },
  },
  readyToRelease: {
    icon: 'bird',
    titleKey: 'overviewReleaseTitle',
    hintKey: 'overviewReleaseHint',
    target: { section: 'bai-hoc', tab: 'phat-hanh' },
  },
  failedJobs: {
    icon: 'jobs',
    titleKey: 'overviewFailedJobsTitle',
    hintKey: 'overviewFailedJobsHint',
    target: { section: 'he-thong', tab: 'lich-su', sub: 'viec-nen' },
  },
  health: {
    icon: 'chart',
    titleKey: 'overviewHealthTitle',
    hintKey: 'overviewHealthHint',
    target: { section: 'tong-quan', tab: 'so-lieu' },
  },
};

function healthLabel(t: T, health: ServerHealthState): string {
  switch (health) {
    case 'healthy': return t('overviewHealthOk');
    case 'db_unavailable': return t('overviewHealthDbDown');
    case 'unsupported': return t('overviewHealthUnsupported');
    case 'unavailable': return t('overviewHealthDown');
    case 'checking': return t('overviewHealthChecking');
  }
}

function cardTone(id: WorkCardId, state: WorkCardState | undefined): 'idle' | 'alert' | 'ok' | 'error' {
  if (!state || state.status === 'loading') return 'idle';
  if (state.status === 'error') return 'error';
  if (state.status === 'health') {
    if (state.health === 'healthy') return 'ok';
    if (state.health === 'checking') return 'idle';
    return 'alert';
  }
  if (state.count > 0 || (id === 'readyToRelease' && (state.extra ?? 0) > 0)) return 'alert';
  return 'ok';
}

export function OverviewPage({ summary, onNavigate }: {
  summary: WorkSummary;
  onNavigate: (route: AdminRoute) => void;
}) {
  const { lang, t } = useI18n();
  const fmt = (n: number) => n.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US');
  const anyLoading = summary.allowed.some((id) => {
    const s = summary.cards[id];
    return !s || s.status === 'loading' || (s.status === 'health' && s.health === 'checking');
  });
  const countCards = summary.allowed.filter((id) => id !== 'health');
  const allLoadedZero = countCards.length > 0 && countCards.every((id) => {
    const s = summary.cards[id];
    return s?.status === 'ok' && s.count === 0 && (id !== 'readyToRelease' || (s.extra ?? 0) === 0);
  });

  return (
    <section className="ops-panel overview-panel" aria-labelledby="overview-h">
      <header className="ops-panel-title overview-head">
        <div>
          <h2 id="overview-h">{t('overviewTitle')}</h2>
          <p className="muted small overview-sub">{t('overviewSummaryHint')}</p>
        </div>
        <Button type="button" variant="secondary" disabled={anyLoading} onClick={summary.refreshAll}>
          {t('overviewRefresh')}
        </Button>
      </header>

      {allLoadedZero && (
        <p role="status" className="notice overview-clear">{t('overviewAllClear')}</p>
      )}

      <div className="overview-grid">
        {summary.allowed.map((id) => {
          const meta = CARD_META[id];
          const state = summary.cards[id];
          const tone = cardTone(id, state);
          const title = t(meta.titleKey);

          if (state?.status === 'error') {
            return (
              <div key={id} className="overview-card is-error" role="group" aria-label={title}>
                <div className="overview-card-top">
                  <span className="overview-card-icon" aria-hidden="true"><OpsGlyph name={meta.icon} /></span>
                  <span className="overview-card-title">{title}</span>
                </div>
                <p className="small error overview-card-err">
                  {state.unsupported ? t('overviewUnsupported') : t('overviewCardError')}
                </p>
                {!state.unsupported && (
                  <Button type="button" variant="secondary" onClick={() => summary.retryCard(id)}>
                    {t('retry')}
                  </Button>
                )}
              </div>
            );
          }

          const displayValue = !state || state.status === 'loading'
            ? '…'
            : state.status === 'health'
              ? healthLabel(t, state.health)
              : `${fmt(state.count)}${state.plus ? '+' : ''}`;

          return (
            <button
              key={id}
              type="button"
              className={`overview-card is-${tone}`}
              aria-label={t('overviewOpenCard', { title })}
              onClick={() => onNavigate(meta.target)}
            >
              <div className="overview-card-top">
                <span className="overview-card-icon" aria-hidden="true"><OpsGlyph name={meta.icon} /></span>
                <span className="overview-card-title">{title}</span>
              </div>
              <b className={`overview-card-value${state?.status === 'health' ? ' is-text' : ''}`}>{displayValue}</b>
              <span className="small muted overview-card-hint">
                {id === 'readyToRelease' && state?.status === 'ok' && (state.extra ?? 0) > 0
                  ? t('overviewReleaseErrors', { n: fmt(state.extra!) })
                  : t(meta.hintKey)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
