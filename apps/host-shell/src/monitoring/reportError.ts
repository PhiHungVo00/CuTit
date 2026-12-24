export type ErrorPlace = 'window' | 'promise' | 'screen';

/** Nằm trong gói đầu nên phải nhỏ: chỉ nạp chunk gửi lỗi khi thật sự có lỗi. Bản build không có DSN thì không làm gì. */
export function reportError(err: unknown, where: ErrorPlace): void {
  if (import.meta.env.VITE_SENTRY_DSN) void import('./sentry').then((m) => m.send(err, where)).catch(() => undefined);
}
