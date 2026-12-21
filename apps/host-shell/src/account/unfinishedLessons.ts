/** Bài/bài kiểm tra đang làm dở (mfe-path, khóa `cutit:phien-do:*`) thuộc người học cũ: xóa cùng tài khoản. */
export function clearUnfinishedLessons(given?: Storage) {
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
