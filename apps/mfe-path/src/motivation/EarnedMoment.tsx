import { dayKey } from '@vietlearning/state';
import { progressStore, useProgress } from '@vietlearning/state/progress';
import { queueXpArrival } from '@vietlearning/state/xp-arrival';
import { useT } from '../i18n';
import { celebrateFinish, currentStreak } from './celebration';
import './earned-moment.css';

export type Moment = { days: number; id: string; at: string } | null;

// safeStorage có thể giữ trong RAM. Không ăn mừng lại sau mỗi lần mở khi máy chặn ghi.
function savedXp(day: string): number | undefined {
  try {
    const name = progressStore.persist.getOptions().name;
    if (!name) return undefined;
    const raw = localStorage.getItem(name);
    return raw ? JSON.parse(raw).state.xpByDay[day] ?? 0 : 0;
  } catch {
    return undefined;
  }
}

// Đồng hồ học có thể đã ghi hôm nay từ giây thứ 15. Chỉ trình bày chuỗi hiện có ở
// lần nhận XP đầu ngày, không tự cộng ngày, không tạo huy hiệu hay ghi thêm cờ.
function finish<T extends { xp: number }>(id: string, grant: (now: Date) => T, withSfx = true) {
  const now = new Date();
  const day = dayKey(now);
  const before = currentStreak(now);
  const first = !progressStore.getState().xpByDay[day] && savedXp(day) === 0;
  const result = grant(now);
  queueXpArrival(result.xp);
  celebrateFinish(before, withSfx);
  const moment: Moment = first && result.xp > 0 && savedXp(day) === result.xp
    ? { id, at: now.toISOString(), days: currentStreak(now) }
    : null;
  return { ...result, moment };
}

export function finishLesson(id: string, score: { total: number; firstTryCorrect: number }, withSfx = true, quest?: { unit: string; epoch: number }) {
  return finish(id, (now) => progressStore.getState().completeLesson(id, score, now, quest), withSfx);
}

export function finishTestOut(id: string) {
  // Không thưởng lại trên cùng tiến độ, kể cả kết quả vượt đã được đồng bộ từ thiết bị khác.
  if (progressStore.getState().testedOut[id]) return { xp: 0, moment: null };
  return finish(id, (now) => ({ xp: progressStore.getState().passTestOut(id, now) }));
}

/** Diều giấy trên đồng lúa. Cảnh chỉ gắn với đúng kết quả vừa ghi, không phát khi mở lộ trình. */
export function EarnedMoment({ moment }: { moment: Moment }) {
  const t = useT();
  const present = useProgress((p) => moment && (p.lessons[moment.id]?.at === moment.at || p.testedOut[moment.id] === moment.at));
  if (!present || !moment?.days) return null;
  const { days } = moment;
  const milestone = days % 7 === 0 || days === 30 || days === 100 || days === 365;
  return (
    <div className="ct-kite" data-milestone={milestone || undefined} style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      borderRadius: 'var(--r-ctl)', overflow: 'hidden', paddingLeft: 14,
      width: 'min(100%, 400px)', marginInline: 'auto', textAlign: 'left',
      background: 'linear-gradient(105deg, #fff2c6, #fff8e2 54%, #d4f1eb)',
      color: 'var(--ink)', lineHeight: 1.3, overflowWrap: 'anywhere',
    }}>
      <strong>{t('streak', { n: days })}</strong>
      <svg aria-hidden="true" focusable="false" viewBox="0 0 124 58" style={{ width: 'min(48%, 124px)', height: 58, alignSelf: 'end' }}>
        <g stroke="none">
          <circle className="sun" fill="#ffbd45" cx="40" cy="36" r="13" />
          <path fill="#a7d2ad" d="M8 51Q25 29 57 41T96 37Q110 30 124 31V58H8Z" />
          <path fill="#77ab77" d="M0 58Q30 31 84 49T124 44V58Z" />
          <path fill="#f8d56e" d="M28 58Q76 35 124 40V58Z" />
          <path fill="#427954" d="M62 58Q98 44 124 45V58Z" />
          <path fill="#fffcdb" d="M31 58Q53 48 71 47Q52 52 45 58Z" />
        </g>
        <g className="kite" stroke="#673c29" strokeWidth="1.4">
          <path d="M29 49Q54 17 84 19" strokeWidth="1" />
          <path d="M81 29q3 8-10 6T59 41" />
          <path fill="#fa8a54" d="M74 34l-5-3v7l6-3z" />
          <path fill="#e56240" d="M71 15L93 5l7 21-20 5Z" />
          <path fill="#ffe38a" d="M71 15l14 5-5 11Zm22-10-8 15 15 6Z" />
        </g>
        {milestone && <path className="gleam" stroke="none" fill="#c56b17" d="M58 8l1.7 5L65 15l-5.3 2-1.7 5-2-5-5-2 5-2zm52 9 1 3 4 2-4 1-1 4-1-4-4-1 4-2z" />}
      </svg>
    </div>
  );
}
