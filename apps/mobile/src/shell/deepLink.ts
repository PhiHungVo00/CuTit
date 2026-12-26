const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVITE = /^[a-z0-9][a-z0-9-]{2,38}[a-z0-9]$/i;

/** Cùng định dạng deep link đã dùng trong Host shell. */
export function deepLinkRoute(url: string): string | null {
  const match = /^becutit:\/\/(chat|call|moi)\/([^/?#]+)\/?(?:\?([^#]*))?(?:#.*)?$/i.exec(url);
  if (!match) return null;
  const [, host, id, query = ''] = match;
  const kind = host.toLowerCase();
  if (kind === 'moi') return INVITE.test(id) ? `/moi/${id}` : null;
  if (!UUID.test(id)) return null;
  if (kind === 'chat') return `/tin-nhan/${id}`;
  const video = /(?:^|&)(?:kind=video|video=1)(?:&|$)/.test(query);
  return `/goi/${id}${video ? '?video=1' : ''}`;
}
