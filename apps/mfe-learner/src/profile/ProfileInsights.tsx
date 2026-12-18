import { dayKey, useUiLanguage } from '@vietlearning/state';
import type { EarnedBadge } from '@vietlearning/state/progress';
import { CuIcon } from '@vietlearning/ui/cu';
import { useT } from '../settings/i18n';

type BadgeName = 'badgeTones' | 'badgeCards25' | 'badgeCards100' | 'badgeRoleplay' | 'badgeTestout' | 'badgeChapter';
const milestones = [
  { id: 'tones80', icon: 'mic', name: 'badgeTones' },
  { id: 'cards25', icon: 'book', name: 'badgeCards25' },
  { id: 'cards100', icon: 'book', name: 'badgeCards100' },
  { id: 'roleplay', icon: 'chat', name: 'badgeRoleplay' },
  { id: 'testout', icon: 'flag', name: 'badgeTestout' }
] as const;

export function ProfileInsights({ badges, xpByDay }: { badges: Record<string, EarnedBadge>; xpByDay: Record<string, number> }) {
  const t = useT();
  const language = useUiLanguage();
  // Chỉ ba chương A1 có huy hiệu trên bản hiện tại; không tải gói nội dung bài học từ Hồ sơ.
  const unitIds = new Set(['u1', 'u2', 'u3', ...Object.keys(badges).filter(id => id.startsWith('unit:')).map(id => id.slice(5))]);
  const badgeList: { id: string; icon: string; name: BadgeName; chapter?: number }[] = [
    ...milestones.slice(0, 3),
    ...Array.from(unitIds, (id, i) => ({ id: 'unit:' + id, icon: 'stamp', name: 'badgeChapter' as const, chapter: i + 1 })),
    ...milestones.slice(3)
  ];
  badgeList.sort((a, b) => Number(Boolean(badges[b.id])) - Number(Boolean(badges[a.id])));
  const date = new Date();
  const locale = language === 'vi' ? 'vi-VN' : 'en';
  const labels = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const fullDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' });
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + i - 6);
    const id = dayKey(d);
    return { d, id, xp: xpByDay[id] ?? 0 };
  });
  const max = Math.max(1, ...days.map(v => v.xp));

  return (
    <>
      <section className="card profile-insight" aria-labelledby="profile-badges">
        <h3 id="profile-badges">{t('badgeCollection')}</h3>
        <ul className="profile-badge-strip" aria-labelledby="profile-badges" tabIndex={0}>
          {badgeList.map(({ id, icon, name, chapter }) => {
            const earned = Boolean(badges[id]);
            return (
              <li key={id} data-earned={earned}>
                <CuIcon id={earned ? icon : 'lock'} />
                <b>{t(name, { n: chapter ?? 0 })}</b>
                <small>{t(earned ? 'badgeEarned' : 'badgeLocked')}</small>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="card profile-insight" aria-labelledby="profile-xp">
        <h3 id="profile-xp">{t('weeklyXp')}</h3>
        <ul className="profile-xp" aria-labelledby="profile-xp">
          {days.map(({ d, id, xp }) => (
            <li key={id}>
              <span className="sr-only">{t('xpOnDay', { day: fullDate.format(d), n: xp })}</span>
              <b aria-hidden="true">{xp}</b>
              <span className="profile-xp-track" aria-hidden="true"><span style={{ height: `${xp * 100 / max}%` }} /></span>
              <time aria-hidden="true" dateTime={id}>{labels.format(d)}</time>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
