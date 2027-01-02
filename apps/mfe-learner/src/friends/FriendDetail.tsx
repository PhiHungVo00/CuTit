import { useState } from 'react';
import { QUEST_GOAL_OPTIONS, type FriendQuest } from '@vietlearning/contracts/api';
import { defineMessages } from '@vietlearning/state';
import { BusyLabel, Spinner } from '../common/ui';

const { useT } = defineMessages(
  {
    done: '🎉 Chúng ta đã đạt mục tiêu tuần!',
    left: 'Còn {n} phút nữa là cả hai cùng đạt.',
    streak: '🔥 {n} tuần liên tiếp cùng đạt',
    you: 'Bạn',
    mins: '{n} phút',
    goal: 'Mục tiêu chung mỗi tuần',
    remove: 'Hủy kết bạn',
    confirm: 'Hủy kết bạn với {name}? Nhiệm vụ và chuỗi tuần chung sẽ mất.',
    yes: 'Có, hủy kết bạn',
    no: 'Thôi',
    working: 'Đang gửi…'
  },
  {
    done: '🎉 We reached our weekly goal!',
    left: '{n} more minutes and we both make it.',
    streak: '🔥 {n} weeks in a row together',
    you: 'You',
    mins: '{n} min',
    goal: 'Shared weekly goal',
    remove: 'Remove friend',
    confirm: 'Remove {name}? Your shared quest and streak will be lost.',
    yes: 'Yes, remove',
    no: 'Keep',
    working: 'Sending…'
  }
);

/**
 * Phần mở ra khi bấm ⋯ ở một người bạn: nhiệm vụ tuần và Hủy kết bạn. Không so ai hơn ai (D7): mình luôn đứng trước.
 * `busy` = đang có yêu cầu bất kỳ (khóa mọi nút gây thay đổi); `pending` = yêu cầu đang chạy là của người này.
 */
export default function FriendDetail({ f, busy, pending, onGoal, onRemove }: {
  f: FriendQuest; busy: boolean; pending: 'goal' | 'remove' | null; onGoal: (minutes: number) => void; onRemove: () => void;
}) {
  const t = useT();
  const [confirm, setConfirm] = useState(false);
  const q = f.quest;
  const goalId = `goal-${f.id}`;
  return (
    <div className="stack" style={{ flexBasis: '100%', minWidth: 0 }}>
      {f.questActive !== false && (
        <>
          <div className="quest-detail">
            <p>{q.completed ? t('done') : t('left', { n: q.goalMinutes - q.totalMinutes })}</p>
            {q.streakWeeks > 0 && <p>{t('streak', { n: q.streakWeeks })}</p>}
            <ul>
              {q.members.map((m) => (
                <li key={m.me ? 'me' : 'friend'}>{`${m.me ? t('you') : m.displayName}: ${t('mins', { n: m.minutes })}`}</li>
              ))}
            </ul>
          </div>
          <div className="goal-row">
            <label htmlFor={goalId} className="lbl">{t('goal')}</label>
            <select id={goalId} className="field disabled:opacity-60" value={q.goalMinutes} disabled={busy} aria-busy={pending === 'goal'} onChange={(e) => onGoal(Number(e.target.value))}>
              {QUEST_GOAL_OPTIONS.map((n) => (
                <option key={n} value={n}>{t('mins', { n })}</option>
              ))}
            </select>
          </div>
          {pending === 'goal' && (
            <p role="status" className="note flex items-center gap-2">
              <Spinner />
              {t('working')}
            </p>
          )}
        </>
      )}
      {confirm ? (
        <div className="stack" role="group">
          <p className="m-0">{t('confirm', { name: f.displayName })}</p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button type="button" className="quiet" disabled={busy} onClick={() => setConfirm(false)}>{t('no')}</button>
            <button
              type="button"
              className="quiet"
              style={{ background: 'var(--ct-danger)', color: 'var(--ct-accent-ink)', borderColor: 'var(--ct-danger)' }}
              disabled={busy}
              onClick={onRemove}
            >
              <BusyLabel busy={pending === 'remove'} label={t('yes')} busyLabel={t('working')} />
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="quiet block"
          style={{ color: 'var(--ct-danger)', background: 'var(--ct-danger-soft)', borderColor: 'transparent' }}
          disabled={busy}
          onClick={() => setConfirm(true)}
        >
          {t('remove')}
        </button>
      )}
    </div>
  );
}
