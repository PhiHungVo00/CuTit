import type { CSSProperties } from 'react';

/** Chuỗi lý do bạn chung / cùng nhóm dùng chung giữa Discovery và Search. */
export function formatMutualWhy(
  t: (k: 'mutualOne' | 'mutual' | 'mutualName' | 'mutualTwo' | 'mutualMore' | 'group', vars?: Record<string, string | number>) => string,
  p: { mutualFriends?: number; mutualNames?: string[]; sharedGroup?: string | null }
): string {
  const n = p.mutualFriends ?? 0;
  const [a, b] = p.mutualNames ?? [];
  const mutual = !n ? '' : !a ? t(n === 1 ? 'mutualOne' : 'mutual', { n }) : n === 1 ? t('mutualName', { a }) : n === 2 && b ? t('mutualTwo', { a, b }) : t('mutualMore', { a, n: n - 1 });
  return [mutual, p.sharedGroup && t('group', { title: p.sharedGroup })].filter(Boolean).join(' · ');
}

/** Luật chuẩn hóa và nhận diện mã mời dùng chung giữa FindFriend và Invite. */
export const INVITE_CODE_RE = /^[A-Z0-9]{8}$/;
export const cleanInviteCode = (s: string) => s.replace(/[\s-]/g, '').toUpperCase();

/** Chắc chắn là mã mời: link `/moi/…` hoặc `abcd-2345`. */
export function readInviteCode(typed: string): string | null {
  const s = typed.trim();
  const code = /\/moi\/([a-z0-9-]+)/i.exec(s)?.[1] ?? (/^[a-z0-9]{4}-[a-z0-9]{4}$/i.test(s) ? s : null);
  return code && cleanInviteCode(code);
}

/** `abcd 2345` có thể là mã mà cũng có thể là tên ("Minh Tuan"): tìm tên trước, không thấy ai mới dùng làm mã. */
export const spacedInviteCode = (typed: string) =>
  /^[a-z0-9]{4}\s[a-z0-9]{4}$/i.test(typed.trim()) ? cleanInviteCode(typed.trim()) : null;

// Kiểu đặt tại chỗ dùng chung giữa Discovery và Search (cu-social.css đã sát trần dung lượng)
export const rowStyle: CSSProperties = { flexWrap: 'wrap', alignItems: 'center', gap: 10 };
export const metaStyle: CSSProperties = { flex: '1 1 120px', minWidth: 0, overflowWrap: 'anywhere' };
export const actionGroup: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, flex: '0 0 auto', marginLeft: 'auto' };
export const primaryRowBtn: CSSProperties = { minHeight: 44, padding: '6px 12px', background: 'var(--moss)', borderColor: 'var(--green)', whiteSpace: 'nowrap' };
export const cancelTextBtn: CSSProperties = { minHeight: 44, padding: '6px 12px', whiteSpace: 'nowrap' };
