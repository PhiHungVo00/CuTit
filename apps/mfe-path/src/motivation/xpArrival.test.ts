import { beforeEach, describe, expect, it } from 'vitest';
import { progressStore, totalXp } from '@vietlearning/state/progress';
import { clearXpArrival, getXpArrival, queueXpArrival } from '@vietlearning/state/xp-arrival';

const store = () => progressStore.getState();
const total = () => totalXp(store().xpByDay);
const award = (amount: number) => {
  store().addXp(amount);
  queueXpArrival(amount);
};

beforeEach(() => store().resetProgress());

describe('XP trên đường về màn Học', () => {
  it('giữ số trước/sau XP thật và chỉ trình diễn một lần', () => {
    store().addXp(120);
    award(18);
    expect(total()).toBe(138);
    const earned = getXpArrival(total());
    expect(earned).toMatchObject({ from: 120, to: 138 });
    if (earned) clearXpArrival(earned);
    expect(getXpArrival(total())).toBeUndefined();
    expect(total()).toBe(138);
  });

  it('gộp điểm khi đã học tiếp hai bài trước khi trở về', () => {
    award(18);
    award(23);
    expect(getXpArrival(total())).toMatchObject({ from: 0, to: 41 });
  });

  it('giữ hiệu ứng qua đồng bộ nếu hồ sơ và tổng XP không đổi', () => {
    award(18);
    progressStore.setState({ xpByDay: { ...store().xpByDay } });
    expect(getXpArrival(total())).toMatchObject({ from: 0, to: 18 });
  });

  it('không chạy khi đổi hồ sơ hoặc khi đồng bộ đổi tổng XP', () => {
    award(18);
    store().resetProgress();
    store().addXp(18);
    expect(getXpArrival(total())).toBeUndefined();
    award(20);
    store().addXp(5);
    expect(getXpArrival(total())).toBeUndefined();
  });

  it('không hiện phần thưởng cho bài không nhận điểm', () => {
    queueXpArrival(0);
    expect(getXpArrival(total())).toBeUndefined();
  });
});
