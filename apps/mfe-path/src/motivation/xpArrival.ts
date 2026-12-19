import { progressStore, totalXp } from '@vietlearning/state/progress';

type Arrival = { from: number; to: number; owner: number };
let pending: Arrival | undefined;

/** Chỉ ghi hiệu ứng sau khi kho đã ghi XP thật; không lưu hay đồng bộ lần hai. */
export function queueXpArrival(award: number) {
  if (!award) return;
  const { xpByDay, questEpoch } = progressStore.getState();
  const to = totalXp(xpByDay);
  const previous = to - award;
  pending = {
    from: pending?.owner === questEpoch && pending.to === previous ? pending.from : previous,
    to, owner: questEpoch
  };
}

export function getXpArrival(total: number) {
  // Đồng bộ có thể dựng lại bảng theo ngày dù tổng không đổi. Không làm mất nhịp đó.
  const { questEpoch } = progressStore.getState();
  return pending?.owner === questEpoch && pending.to === total ? pending : undefined;
}

export function clearXpArrival(arrival: Arrival) {
  if (pending === arrival) pending = undefined;
}
