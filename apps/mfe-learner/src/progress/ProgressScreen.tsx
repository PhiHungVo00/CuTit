import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { accuracyBySkill, cefrLabel, dueCards, useLearner, type SrsCard, type Skill } from '@vietlearning/state';
import { streakWithFreezes, useProgress } from '@vietlearning/state/progress';
import { CU_CAST, CuFrame, CuProp } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import '@vietlearning/ui/cu-practice.css';
import { useT } from '../i18n';
const ReviewSession = lazy(() => import('./ReviewSession').then(m => ({ default: m.ReviewSession })));
import { formatDue, lastSevenDays, nextDue } from './stats';

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="sample-record">
      <div>
        <b>{value}</b>
        <small>{label}</small>
      </div>
    </div>
  );
}

/** Màn hình M9: chuỗi ngày, thời gian học, độ chính xác theo kỹ năng, ôn thẻ SM-2 đến hạn. Dữ liệu offline trên máy. */
export function ProgressScreen({ questPanel }: { questPanel?: ReactNode } = {}) {
  const t = useT();
  const lang = useLearner((s) => s.preferences.uiLanguage);
  const profile = useLearner((s) => s.profile);
  const activity = useLearner((s) => s.activity);
  const xpByDay = useProgress((s) => s.xpByDay);
  const frozenDays = useProgress((s) => s.frozenDays);
  const attempts = useLearner((s) => s.attempts);
  const srs = useLearner((s) => s.srs);
  const [reviewing, setReviewing] = useState<SrsCard[] | null>(null);

  const week = useMemo(() => lastSevenDays(activity, new Date(), lang), [activity, lang]);
  const weekMinutes = week.reduce((a, d) => a + d.minutes, 0);
  const max = Math.max(10, ...week.map((d) => d.minutes));
  const streak = streakWithFreezes(activity, xpByDay, frozenDays);
  const due = useMemo(() => dueCards(srs), [srs]);
  const upcoming = due.length === 0 ? nextDue(srs) : null;
  const acc = Object.entries(accuracyBySkill(attempts)) as [Skill, { total: number; correct: number; rate: number }][];
  const totalCards = Object.keys(srs).length;

  return (
    <CuFrame zone="passport" eyebrow={t('progressEyebrow')} title={t('progressTitle')} steadyPanel={Boolean(questPanel && !reviewing)}>
      {reviewing ? (
        <Suspense fallback={null}><ReviewSession cards={reviewing} onClose={() => setReviewing(null)} /></Suspense>
      ) : (
        <div className="stack">
          {questPanel}
          <section className="card route-mock" aria-labelledby="ct-progress-hero">
            <header className="mock-hero">
              <div>
                <p className="eyebrow">{t('progressEyebrow')}</p>
                <h2 id="ct-progress-hero">{t('progressHeroTitle')}</h2>
                <p>{t('progressHeroCopy')}</p>
              </div>
              <div className="mock-art" aria-hidden="true">
                <img className="cast" src={CU_CAST.wave} alt="" width={105} height={105} />
                <CuProp id="letter-note" />
              </div>
            </header>
            <div className="mock-evidence">
              <div className="sample-metrics">
                <Tile value={t(streak === 1 ? 'dayOne' : 'days', { n: streak })} label={t('streak')} />
                <Tile value={t('minutes', { n: weekMinutes })} label={t('week')} />
                <Tile value={profile.onboarded ? cefrLabel(profile.level) : '—'} label={t('level')} />
                <Tile value={String(due.length)} label={t('dueTile')} />
              </div>
            </div>
            <div className="mock-actions">
              <Link to="/cai-dat" className="quiet">
                {t('settingsLink')}
              </Link>
            </div>
          </section>

          <section role="region" aria-labelledby="ct-srs" className="card route-mock">
            <div className="mock-section">
              <h2 id="ct-srs">{t('srsTitle')}</h2>
              {totalCards === 0 ? (
                <>
                  <p>{t('srsEmpty')}</p>
                  <div className="mock-actions">
                    <Link to="/luyen-tap" className="quiet">
                      {t('practiceLink')}
                    </Link>
                    <Link to="/phuong-ngu" className="quiet">
                      {t('dialectLink')}
                    </Link>
                  </div>
                </>
              ) : due.length > 0 ? (
                <>
                  <p>{t('dueToday', { due: due.length, total: totalCards })}</p>
                  <div className="mock-actions">
                    <button type="button" className="cta" onClick={() => setReviewing(due.slice(0, 20))}>
                      {t('reviewN', { n: Math.min(20, due.length) })} <span aria-hidden="true">→</span>
                    </button>
                  </div>
                </>
              ) : (
                <p>
                  {t('allDone', { n: totalCards })}
                  {upcoming ? t('nextDue', { when: formatDue(upcoming, new Date(), lang) }) : ''}
                </p>
              )}
            </div>
          </section>

          <section role="region" aria-labelledby="ct-week" className="card route-mock">
            <div className="mock-section">
              <h2 id="ct-week">{t('weekTitle')}</h2>
              {weekMinutes === 0 ? (
                <div role="status" className="mock-empty" style={{ padding: 0 }}>
                  <img className="cast" src={CU_CAST.think} alt="" width={96} height={96} />
                  <h2>{t('weekEmptyTitle')}</h2>
                  <p>{t('weekEmptyBody')}</p>
                  <div className="mock-actions">
                    <Link to="/" className="cta">
                      {t('startNow')}
                    </Link>
                  </div>
                </div>
              ) : (
                <>
                  {/* Một chuỗi số liệu => không cần chú giải; danh sách ẩn bên dưới là bản bảng cho trình đọc màn hình */}
                  <div className="bars" aria-hidden="true">
                    {week.map((d) => (
                      <div key={d.key} title={`${d.label}: ${t('minutes', { n: d.minutes })}`}>
                        {(d.isToday || d.minutes === max) && d.minutes > 0 && <span>{d.minutes}</span>}
                        <i style={{ height: `${(d.minutes / max) * 100}%`, minHeight: d.minutes > 0 ? 3 : 0 }} />
                      </div>
                    ))}
                  </div>
                  <div className="bar-days" aria-hidden="true">
                    {week.map((d) => (
                      <span key={d.key} className={d.isToday ? 'today' : undefined}>
                        {d.label}
                      </span>
                    ))}
                  </div>
                  <ul className="sr-only">
                    {week.map((d) => (
                      <li key={d.key}>
                        {d.label}: {t('minutes', { n: d.minutes })}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </section>

          <section role="region" aria-labelledby="ct-acc" className="card route-mock">
            <div className="mock-section">
              <h2 id="ct-acc">{t('accTitle')}</h2>
              {acc.length === 0 ? (
                <p>{t('accEmpty')}</p>
              ) : (
                <ul className="skill-rows">
                  {acc.map(([skill, r]) => (
                    <li key={skill}>
                      <span className="head">
                        <b>{t(`skill.${skill}`)}</b>
                        <span>{t('accRow', { rate: r.rate, correct: r.correct, total: r.total })}</span>
                      </span>
                      <div className="meter" aria-hidden="true">
                        <i className="fill" style={{ width: `${r.rate}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <div className="replies">
            <Link to="/bat-dau" className="quiet">
              {profile.onboarded ? t('redoPlacement') : t('doPlacement')}
            </Link>
          </div>
        </div>
      )}
    </CuFrame>
  );
}
