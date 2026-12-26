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
