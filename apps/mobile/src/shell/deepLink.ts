import { isStudyGoalHash, splitRouteHash } from './studyGoalLink';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVITE = /^[a-z0-9][a-z0-9-]{2,38}[a-z0-9]$/i;
const UNSAFE_CHARS = /[\u0000-\u001f\u007f\s\\]/;
const MAX_DEEP_LINK_LENGTH = 512;
const ALLOWED_APP_PATHS = new Set([
  '/',
  '/luyen-tap-chung',
  '/hoi-thoai',
  '/ban-be',
  '/ban-be/tim',
  '/thi-dua',
  '/tin-nhan',
  '/thong-bao',
  '/ho-so',
  '/cai-dat/quyen-rieng-tu',
  '/gop-y',
]);

/** Cùng định dạng deep link đã dùng trong Host shell. */
export function deepLinkRoute(url: string): string | null {
  if (typeof url !== 'string' || url.length === 0 || url.length > MAX_DEEP_LINK_LENGTH) return null;
  if (UNSAFE_CHARS.test(url)) return null;
  const appMatch = /^becutit:\/\/app(\/[^?#]*)?(?:[?#].*)?$/i.exec(url);
  if (appMatch) {
    const p = (appMatch[1] || '/').replace(/\/+$/, '') || '/';
    const [, hash] = splitRouteHash(url);
    if (p === '/' && isStudyGoalHash(hash)) return `/${hash}`;
    return ALLOWED_APP_PATHS.has(p) ? p : null;
  }
  const match = /^becutit:\/\/(chat|call|moi)\/([^/?#]+)\/?(?:\?([^#]*))?(?:#.*)?$/i.exec(url);
  if (!match) return null;
  const [, host, id, query = ''] = match;
  const kind = host.toLowerCase();
  if (kind === 'moi') return INVITE.test(id) ? `/moi/${id}` : null;
  if (!UUID.test(id)) return null;
  const normalizedId = id.toLowerCase();
  if (kind === 'chat') return `/tin-nhan/${normalizedId}`;
  const video = /(?:^|&)(?:kind=video|video=1)(?:&|$)/.test(query);
  return `/goi/${normalizedId}${video ? '?video=1' : ''}`;
}
