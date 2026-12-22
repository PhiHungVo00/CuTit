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

  it('quay lại sau vài giờ vẫn dùng lượt cũ (Gateway giữ lượt chưa nộp 30 ngày)', async () => {
    await openVerifiedXp(lesson, refs, { run: 'cu', at: Date.now() - 5 * 3_600_000, revision: 'r2' }, vi.fn());
    expect(account.start).not.toHaveBeenCalled();
  });

  it('lượt cũ quá 29 ngày: mở lượt mới', async () => {
    await openVerifiedXp(lesson, refs, { run: 'cu', at: Date.now() - 29 * 86_400_000 - 1, revision: 'r2' }, vi.fn());
    expect(account.start).toHaveBeenCalledTimes(1);
  });

  it('Gateway cũ báo lượt hết hạn khi nộp: mở lượt mới rồi nộp lại, câu khách quan vẫn tính', async () => {
    account.finish.mockRejectedValueOnce(Object.assign(new Error('Gateway trả 409'), { status: 409 })).mockResolvedValueOnce({ xp: 13 });
    const onRun = vi.fn();
    const xp = await openVerifiedXp(lesson, refs, { run: 'cu', at: Date.now() - 3_600_000, revision: 'r2' }, onRun);
    await expect(xp!.finish(['đáp án'])).resolves.toEqual({ xp: 13 });
    expect(account.start).toHaveBeenCalledTimes(1);
    expect(account.finish).toHaveBeenLastCalledWith(expect.objectContaining({ run: 'moi' }));
    expect(onRun).toHaveBeenCalledWith(expect.objectContaining({ run: 'moi' }));
  });

  it('Gateway cũ đã dọn lượt (404) khi nộp: cũng mở lượt mới rồi nộp lại', async () => {
    account.finish.mockRejectedValueOnce(Object.assign(new Error('Gateway trả 404'), { status: 404 })).mockResolvedValueOnce({ xp: 13 });
    const xp = await openVerifiedXp(lesson, refs, { run: 'cu', at: Date.now() - 5 * 3_600_000, revision: 'r2' }, vi.fn());
    await expect(xp!.finish(['đáp án'])).resolves.toEqual({ xp: 13 });
    expect(account.start).toHaveBeenCalledTimes(1);
  });

  it('lỗi khác khi nộp (vd. đáp án sai dạng) thì không mở lượt mới', async () => {
    account.finish.mockRejectedValueOnce(Object.assign(new Error('Gateway trả 400'), { status: 400 }));
    const xp = await openVerifiedXp(lesson, refs, { run: 'cu', at: Date.now() - 60_000, revision: 'r2' }, vi.fn());
    await expect(xp!.finish(['đáp án'])).rejects.toThrow('400');
    expect(account.start).not.toHaveBeenCalled();
  });
});
