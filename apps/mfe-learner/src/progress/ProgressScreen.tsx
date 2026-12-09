import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { accuracyBySkill, cefrLabel, computeStreak, dueCards, useLearner, type SrsCard, type Skill } from '@vietlearning/state';
import { Button, Card, CuTit, EmptyState, Icon } from '@vietlearning/ui';
import { ScreenFrame, linkBtn } from '../common/ui';
import { useT } from '../i18n';
import { ReviewSession } from './ReviewSession';
import { formatDue, lastSevenDays, nextDue } from './stats';

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <Card style={{ display: 'flex', flexDirection: 'column', padding: 12 }}>
      <span className="text-2xl font-black text-heading">{value}</span>
      <span className="text-sm text-ink-muted">{label}</span>
    </Card>
  );
}

const sectionStyle = { display: 'flex', flexDirection: 'column', gap: 12 } as const;

/** Màn hình M9: chuỗi ngày, thời gian học, độ chính xác theo kỹ năng, ôn thẻ SM-2 đến hạn. Dữ liệu offline trên máy. */
export function ProgressScreen() {
  const t = useT();
  const lang = useLearner((s) => s.preferences.uiLanguage);
  const profile = useLearner((s) => s.profile);
  const activity = useLearner((s) => s.activity);
  const attempts = useLearner((s) => s.attempts);
  const srs = useLearner((s) => s.srs);
  const [reviewing, setReviewing] = useState<SrsCard[] | null>(null);

  const week = useMemo(() => lastSevenDays(activity, new Date(), lang), [activity, lang]);
  const weekMinutes = week.reduce((a, d) => a + d.minutes, 0);
  const max = Math.max(10, ...week.map((d) => d.minutes));
  const streak = computeStreak(activity);
  const due = useMemo(() => dueCards(srs), [srs]);
  const upcoming = due.length === 0 ? nextDue(srs) : null;
  const acc = Object.entries(accuracyBySkill(attempts)) as [Skill, { total: number; correct: number; rate: number }][];
  const totalCards = Object.keys(srs).length;

  return (
    <ScreenFrame
      title={t('progressTitle')}
      action={
        <Link to="/cai-dat" className={linkBtn}>
          {t('settingsLink')}
        </Link>
      }
    >
      {reviewing ? (
        <ReviewSession cards={reviewing} onClose={() => setReviewing(null)} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Tile value={t(streak === 1 ? 'dayOne' : 'days', { n: streak })} label={t('streak')} />
            <Tile value={t('minutes', { n: weekMinutes })} label={t('week')} />
            <Tile value={profile.onboarded ? cefrLabel(profile.level) : '—'} label={t('level')} />
            <Tile value={String(due.length)} label={t('dueTile')} />
          </div>

          <Card role="region" aria-labelledby="ct-srs" elevated style={sectionStyle}>
            <h2 id="ct-srs" className="m-0 text-lg font-extrabold text-ink">
              {t('srsTitle')}
            </h2>
            {totalCards === 0 ? (
              <>
                <div className="flex items-center gap-3">
                  <CuTit mood="ngu" size={72} />
                  <p className="m-0 text-[15px] text-ink-soft">{t('srsEmpty')}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link to="/luyen-tap" className={linkBtn}>
                    {t('practiceLink')}
                  </Link>
                  <Link to="/phuong-ngu" className={linkBtn}>
                    {t('dialectLink')}
                  </Link>
                </div>
              </>
            ) : due.length > 0 ? (
              <>
                <div className="flex items-center gap-3">
                  <CuTit mood="nhac-hoc" size={72} />
                  <p className="m-0 text-[15px] text-ink-soft">{t('dueToday', { due: due.length, total: totalCards })}</p>
                </div>
                <Button onClick={() => setReviewing(due.slice(0, 20))} style={{ width: '100%' }}>
                  {t('reviewN', { n: Math.min(20, due.length) })}
                </Button>
              </>
            ) : (
              <div className="flex items-center gap-3">
                <CuTit mood="khen" size={72} />
                <p className="m-0 text-[15px] text-ink-soft">
                  {t('allDone', { n: totalCards })}
                  {upcoming ? t('nextDue', { when: formatDue(upcoming, new Date(), lang) }) : ''}
                </p>
              </div>
            )}
          </Card>

          <Card role="region" aria-labelledby="ct-week" elevated style={sectionStyle}>
            <h2 id="ct-week" className="m-0 text-lg font-extrabold text-ink">
              {t('weekTitle')}
            </h2>
            {weekMinutes === 0 ? (
              <EmptyState
                mood="chao"
                size={72}
                as="h3"
                title={t('weekEmptyTitle')}
                body={t('weekEmptyBody')}
                action={
                  <Link to="/" className={`${linkBtn} justify-center`}>
                    {t('startNow')}
                  </Link>
                }
              />
            ) : (
              <>
                {/* Một chuỗi số liệu => không cần chú giải; danh sách ẩn bên dưới là bản bảng cho trình đọc màn hình */}
                <div className="flex h-32 items-end gap-2 border-b border-line" aria-hidden="true">
                  {week.map((d) => (
                    <div key={d.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${d.label}: ${t('minutes', { n: d.minutes })}`}>
                      {(d.isToday || d.minutes === max) && d.minutes > 0 && <span className="text-xs font-bold text-ink-soft">{d.minutes}</span>}
                      <div className="w-full max-w-7 rounded-t-[4px] bg-accent" style={{ height: `${(d.minutes / max) * 100}%`, minHeight: d.minutes > 0 ? 3 : 0 }} />
                    </div>
                  ))}
                </div>
                <div className="flex gap-2" aria-hidden="true">
                  {week.map((d) => (
                    <span key={d.key} className={['flex-1 text-center text-xs', d.isToday ? 'font-bold text-ink' : 'text-ink-muted'].join(' ')}>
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
          </Card>

          <Card role="region" aria-labelledby="ct-acc" elevated style={sectionStyle}>
            <h2 id="ct-acc" className="m-0 text-lg font-extrabold text-ink">
              {t('accTitle')}
            </h2>
            {acc.length === 0 ? (
              <p className="m-0 text-[15px] text-ink-soft">{t('accEmpty')}</p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-3 p-0">
                {acc.map(([skill, r]) => (
                  <li key={skill} className="flex flex-col gap-1">
                    <span className="flex justify-between text-[15px]">
                      <span className="font-bold text-ink">{t(`skill.${skill}`)}</span>
                      <span className="text-ink-soft">{t('accRow', { rate: r.rate, correct: r.correct, total: r.total })}</span>
                    </span>
                    <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${r.rate}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Link to="/bat-dau" className={`${linkBtn} justify-center`}>
            <Icon name="luyen-tap" size={18} />
            <span className="ml-2">{profile.onboarded ? t('redoPlacement') : t('doPlacement')}</span>
          </Link>
        </>
      )}
    </ScreenFrame>
  );
}
