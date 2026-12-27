/**
 * Chỉ cho mở URL ra ngoài khi là `https:` hợp lệ, không kèm tài khoản/mật khẩu (`https://a@evil`).
 * Chặn lược đồ lạ (`http:`, `javascript:`, `intent:`, `data:`...) và URL hỏng.
 */
const CONTROL_OR_SPACE_OR_SLASH = /[\u0000-\u001f\u007f\s\\]/;

export function safeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_OR_SPACE_OR_SLASH.test(trimmed)) return null;
  const match = /^https:\/\/([^/?#]+)(?:[/?#]|$)/i.exec(trimmed);
  if (!match) return null;
  const authority = match[1];
  if (!authority || authority.includes('@')) return null;
  if (authority.startsWith('[')) {
    const end = authority.indexOf(']');
    if (end <= 1) return null;
    const host = authority.slice(0, end + 1);
    const rest = authority.slice(end + 1);
    if (!/^\[[a-f0-9:]+\]$/i.test(host)) return null;
    if (rest && !/^:\d{1,5}$/.test(rest)) return null;
    if (rest) {
      const port = Number(rest.slice(1));
      if (port < 1 || port > 65535) return null;
    }
  } else {
    const colon = authority.indexOf(':');
    if (colon >= 0) {
      if (authority.indexOf(':', colon + 1) >= 0) return null;
      const host = authority.slice(0, colon);
      const portText = authority.slice(colon + 1);
      if (!host || !/^\d{1,5}$/.test(portText)) return null;
      const port = Number(portText);
      if (port < 1 || port > 65535) return null;
    }
  }
  return trimmed;
}
