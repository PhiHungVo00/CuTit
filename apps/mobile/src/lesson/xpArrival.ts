/**
 * Nhịp đếm XP tăng trên `TabStudyBar` sau khi hoàn thành bài học / vượt cấp.
 * Khớp `packages/state/src/xpArrival.ts` trên web.
 */
type Arrival = { from: number; to: number };
let pending: Arrival | undefined;

export function queueXpArrival(award: number, totalAfter: number): void {
  if (!award || award <= 0) return;
  const previous = Math.max(0, totalAfter - award);
  pending = {
    from: pending && pending.to === previous ? pending.from : previous,
    to: totalAfter,
  };
}

export function getXpArrival(total: number): Arrival | undefined {
  return pending && pending.to === total ? pending : undefined;
}

export function clearXpArrival(arrival: Arrival): void {
  if (pending === arrival) pending = undefined;
}
