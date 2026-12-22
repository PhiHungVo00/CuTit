/** Bản dự phòng trong bộ nhớ của mfe-path (savedPeek.ts `SAVED_MEMORY_KEY`), dùng khi máy chặn lưu. */
const MEMORY_KEY = 'cutit:phien-do:memory';

/** Bài/bài kiểm tra đang làm dở (mfe-path, khóa `cutit:phien-do:*`) thuộc người học cũ: xóa cùng tài khoản. */
export function clearUnfinishedLessons(given?: Storage) {
  // Kể cả bản trong bộ nhớ: đăng xuất không tải lại trang thì người học sau không được thấy phiên của người trước.
  ((globalThis as Record<string, unknown>)[MEMORY_KEY] as Map<string, string> | undefined)?.clear();
  try {
    const storage = given ?? globalThis.localStorage;
    if (!storage) return;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith('cutit:phien-do:')) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // trình duyệt chặn lưu: không có gì để xóa
  }
}
