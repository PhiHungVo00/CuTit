import { createHash } from 'node:crypto';

/** JSON ổn định: khóa sắp xếp, không khoảng trắng — cùng nội dung luôn cùng băm. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Băm nội dung của một bản ghi — đổi nội dung, trạng thái hoặc số bản là đổi băm. */
export function entryHash(row: { id: string; rev: number; status: string; doc: unknown }): string {
  return sha256(stableStringify({ id: row.id, rev: row.rev, status: row.status, doc: row.doc }));
}
