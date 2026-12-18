// Khung ứng dụng chỉ cần đọc trạng thái và lắng nghe. Phần giữ/nhả loa,
// micro và xử lý chuông trong focus.ts chỉ cần khi sử dụng âm thanh.
let active = false;
const listeners = new Set<(busy: boolean) => void>();

export function isAudioBusy(): boolean {
  return active;
}

export function onAudioBusyChange(cb: (busy: boolean) => void): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

export function setBusy(busy: boolean): void {
  if (active === busy) return;
  active = busy;
  for (const cb of [...listeners]) {
    try {
      cb(busy);
    } catch {
      /* một người nghe lỗi không được chặn người khác */
    }
  }
}
