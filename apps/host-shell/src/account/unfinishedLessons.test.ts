import { expect, it } from 'vitest';
import { clearUnfinishedLessons } from './unfinishedLessons';

function fakeStorage(entries: Record<string, string>): Storage {
  const map = new Map(Object.entries(entries));
  return {
    get length() { return map.size; },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

it('xóa dữ liệu trên máy thì bỏ luôn các bài đang làm dở, giữ khóa khác', () => {
  const storage = fakeStorage({ 'cutit:phien-do:v1:bai:u1l1': '{}', 'cutit:phien-do:v1:kiem-tra:u1': '{}', 'becutit.device': '{}' });
  clearUnfinishedLessons(storage);
  expect(storage.length).toBe(1);
  expect(storage.getItem('becutit.device')).toBe('{}');
});

it('không có bộ lưu thì không làm gì', () => {
  expect(() => clearUnfinishedLessons(undefined)).not.toThrow();
});

it('xóa luôn bản dự phòng trong bộ nhớ (máy chặn lưu) để người học sau không thấy', () => {
  const memory = new Map([['bai:u1l1', '{}']]);
  (globalThis as Record<string, unknown>)['cutit:phien-do:memory'] = memory;
  clearUnfinishedLessons(fakeStorage({}));
  expect(memory.size).toBe(0);
  delete (globalThis as Record<string, unknown>)['cutit:phien-do:memory'];
});
