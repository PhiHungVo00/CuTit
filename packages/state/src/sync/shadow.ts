/** Tính “bóng” và so sánh — hàm thuần, không đọc trạng thái mô-đun của `../sync.ts`. */
import type { SyncEvent } from '@vietlearning/contracts/api';
import type { LearnerState, SrsCard } from '../index.js';
import { initialProgress, type ProgressData } from '../progress.js';
import type { ProgressShadow, Shadow } from './types.js';

export const scalarsOf = (p: Pick<ProgressData, 'lessonsDone' | 'freezes' | 'dailyGoal'>) => JSON.stringify([p.lessonsDone, p.freezes, p.dailyGoal]);
export const scoreOf = (best: number) => Math.max(0, Math.min(100, Math.round((Number.isFinite(best) ? best : 0) * 100)));

/** Bóng ứng với dữ liệu mặc định: máy mới không sinh sự kiện, người dùng cũ tải lên toàn bộ tiến độ */
export function initialProgressShadow(): ProgressShadow {
  return { xpByDay: {}, lessons: {}, testedOut: [], frozenDays: [], goalDays: [], scalars: scalarsOf(initialProgress()) };
}

export function progressShadowOf(p: ProgressData, goalDays: string[]): ProgressShadow {
  return {
    xpByDay: { ...p.xpByDay },
    lessons: Object.fromEntries(Object.entries(p.lessons).map(([id, l]) => [id, scoreOf(l.best)])),
    testedOut: Object.keys(p.testedOut),
    frozenDays: [...p.frozenDays],
    goalDays: [...goalDays],
    scalars: scalarsOf(p),
    badges: Object.keys(p.badges)
  };
}

export const cardJson = (c: SrsCard) =>
  JSON.stringify([c.front, c.back, c.source, c.ease, c.intervalDays, c.repetitions, c.dueAt]);

export function shadowOf(s: Pick<LearnerState, 'profile' | 'preferences' | 'srs' | 'activity' | 'consents' | 'attempts'>): Shadow {
  return {
    profile: { ...s.profile },
    preferences: { ...s.preferences },
    srs: Object.fromEntries(Object.values(s.srs).map((c) => [c.itemRef, cardJson(c)])),
    activity: { ...s.activity },
    consents: Object.keys(s.consents).filter((k) => s.consents[k]),
    attemptCursor: s.attempts.length ? s.attempts[s.attempts.length - 1].at : null
  };
}

/** Khóa gộp: sự kiện cùng khóa trong hàng đợi chỉ giữ bản mới nhất */
export function coalesceKey(e: SyncEvent): string | null {
  switch (e.type) {
    case 'profile.set':
    case 'preferences.set':
      return e.type;
    case 'srs.upsert':
      return `srs:${e.card.itemRef}`;
    case 'activity.set':
      return `activity:${e.day}`;
    case 'lesson.progress':
      return `lesson:${e.lessonId}`;
    case 'progress.set':
      return e.type;
    default:
      return null;
  }
}

export const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
