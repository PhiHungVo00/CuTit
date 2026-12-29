/**
 * Giữ thứ tự bản gốc, bỏ mã đã ngừng dùng, thay theo mã, nối mục mới vào cuối.
 * Để riêng khỏi source.ts cho chunk dữ liệu khóa học không phải mang theo hàm này.
 */
export function withPublished<T extends { id: string }>(
  bundled: readonly T[],
  published?: readonly T[],
  deprecatedIds?: readonly string[],
): readonly T[] {
  if (!published?.length && !deprecatedIds?.length) return bundled;
  const items = new Map(bundled.map((x) => [x.id, x]));
  deprecatedIds?.forEach((id) => items.delete(id));
  published?.forEach((item) => items.set(item.id, item));
  return [...items.values()];
}

/**
 * Mục đã phát hành đi qua zod, jsonb và gói bài nên thứ tự khóa mỗi nơi một khác. Trả mục theo đúng thứ tự khóa
 * của bản đóng gói, để mã băm đề ở máy chủ, app mới và app cũ (chỉ dùng bản đóng gói) trùng nhau.
 */
export function withBundledKeyOrder<T extends { id: string }>(bundled: readonly T[], item: T | undefined): T | undefined {
  if (!item) return item;
  const template = bundled.find((x) => x.id === item.id) ?? bundled[0] ?? {};
  const keys = new Set([...Object.keys(template), ...Object.keys(item).sort()]);
  return Object.fromEntries([...keys].filter((k) => k in item && (k !== 'reviewed' || k in template)).map((k) => [k, item[k as keyof T]])) as unknown as T;
}
