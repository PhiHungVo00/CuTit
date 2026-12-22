import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExerciseRef } from '@vietlearning/content';
import { openVerifiedXp } from './startVerifiedXp';

const account = vi.hoisted(() => ({
  state: vi.fn(),
  start: vi.fn(),
  tone: vi.fn(),
  finish: vi.fn(),
}));
vi.mock('@vietlearning/api-client/verifiedXp', () => ({ verifiedXpAccount: async () => account }));


const refs: ExerciseRef[] = [{ type: 'meaning', word: 'w1', dir: 'vi-en' }];
const lesson = { kind: 'lesson' as const, target: 'u1l1', dialect: 'north' as const };

describe('vào lại bài dở: dùng lại lượt chấm XP xác thực', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    account.state.mockResolvedValue({ mode: 'on', revision: 'r2' });
    account.start.mockResolvedValue({ run: 'moi' });
  });

  it('lượt còn hạn và cùng lần bật chia sẻ: dùng lại, không mở lượt mới', async () => {
    const onRun = vi.fn();
    const xp = await openVerifiedXp(lesson, refs, { run: 'cu', at: Date.now() - 60_000, revision: 'r2' }, onRun);
    expect(account.start).not.toHaveBeenCalled();
    expect(onRun).not.toHaveBeenCalled();
    expect(xp).not.toBeNull();
  });

  it('đã tắt rồi bật lại chia sẻ (lần bật khác): mở lượt mới và lưu lần bật mới', async () => {
    const onRun = vi.fn();
    await openVerifiedXp(lesson, refs, { run: 'cu', at: Date.now() - 60_000, revision: 'r1' }, onRun);
    expect(account.start).toHaveBeenCalledTimes(1);
    expect(onRun).toHaveBeenCalledWith(expect.objectContaining({ run: 'moi', revision: 'r2' }));
  });

  it('lượt cũ quá 28 phút: mở lượt mới', async () => {
    await openVerifiedXp(lesson, refs, { run: 'cu', at: Date.now() - 29 * 60_000, revision: 'r2' }, vi.fn());
    expect(account.start).toHaveBeenCalledTimes(1);
  });
});
