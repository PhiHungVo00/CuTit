/** Dùng chung đường dẫn Gateway và Cache Storage; bộ âm và bộ ảnh luôn có kho riêng. */
export async function packBaseUrl(): Promise<string> {
  const { gatewayBaseUrl } = await import('@vietlearning/api-client/config');
  return gatewayBaseUrl();
}

type PackKind = 'audio' | 'media';

export const packCacheName = <K extends PackKind>(kind: K) => `becutit-${kind}-v1` as const;

export async function openPackCache(kind: PackKind): Promise<Cache | undefined> {
  try {
    return await globalThis.caches?.open(packCacheName(kind));
  } catch {
    return undefined;
  }
}

/** Mạng trước, ngoại tuyến đọc bản đã lưu. Riêng tranh phải kiểm manifest trước khi ghi. */
export async function readPack(kind: PackKind, key: string) {
  const audio = kind === 'audio';
  const base = `${await packBaseUrl()}/${kind}`;
  const url = `${base}/packs/${key}.json`;
  const cache = await openPackCache(kind);
  let response: Response | undefined;
  try {
    response = await fetch(url);
    if (!response.ok) return;
    if (audio) await cache?.put(url, response.clone());
  } catch {
    response = await cache?.match(url);
  }
  if (!response) return;
  const copy = audio ? undefined : response.clone();
  const items = ((await response.json()) as { items?: unknown } | null)?.items;
  if (!items || typeof items !== 'object' || (!audio && Array.isArray(items))) return;
  return { files: Object.entries(items as Record<string, unknown>), copy, cache, base, url };
}
