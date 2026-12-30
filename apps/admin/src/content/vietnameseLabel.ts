import { useEffect, useState } from 'react';
import type { AuthoringContentKind } from '@vietlearning/contracts/course';
import type { ContentApi, ItemDetail } from './api';

export type CachedDoc = { kind: AuthoringContentKind; doc: Record<string, unknown> };

const detailCache = new WeakMap<ContentApi, Map<string, Promise<CachedDoc | null>>>();

function cacheFor(api: ContentApi) {
  let map = detailCache.get(api);
  if (!map) {
    map = new Map();
    detailCache.set(api, map);
  }
  return map;
}

/** Chuẩn hóa tiếng Việt để so sánh trùng từ: NFC, bỏ khoảng trắng thừa, không phân biệt hoa thường. */
export function normalizeWordVi(raw: string): string {
  return raw.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
}

/** Lấy nhãn tiếng Việt từ `doc` của một mục nội dung (câu ưu tiên ghép `tokens`, tình huống ưu tiên `scene`). */
export function vietnameseLabelOf(
  kind: AuthoringContentKind | undefined,
  id: string,
  doc: unknown,
  dialectRegion?: 'central' | 'south',
): string {
  const d = doc && typeof doc === 'object' && !Array.isArray(doc) ? (doc as Record<string, unknown>) : {};
  const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : '');

  if (kind === 'sentence' || Array.isArray(d.tokens)) {
    const tokens = Array.isArray(d.tokens) ? (d.tokens as Array<{ text?: unknown }>) : [];
    const accepted = Array.isArray(d.accepted) ? (d.accepted as unknown[]) : [];
    const firstOrder = Array.isArray(accepted[0]) ? (accepted[0] as unknown[]) : [];
    const ordered = firstOrder
      .filter((index): index is number => typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < tokens.length)
      .map((index) => str(tokens[index]?.text))
      .filter(Boolean);
    const joined = (ordered.length ? ordered : tokens.map((token) => str(token?.text)).filter(Boolean)).join(' ').trim();
    if (joined) return joined;
  }

  if (kind === 'situation') {
    const scene = str(d.scene);
    if (scene) return scene;
  }

  if (kind === 'honorific_pair') {
    const speaker = str(d.speaker);
    const listener = str(d.listener);
    if (speaker && listener) return `${speaker} – ${listener}`;
    const relationName = str(d.relationName);
    if (relationName) return relationName;
  }

  if (kind === 'dialect_entry') {
    const north = str(d.north);
    const regional = dialectRegion ? str(d[dialectRegion]) : '';
    if (north && regional) return `${north} → ${regional}`;
    if (north) return north;
  }

  for (const key of ['vi', 'title', 'scene', 'text', 'glyph', 'syllable', 'altVi', 'relationName', 'north', 'prompt', 'base', 'name']) {
    const value = str(d[key]);
    if (value) return value;
  }

  return id;
}

/** Tải và cache chi tiết mục theo `(api, id)` để không gọi lặp lại vô hạn kể cả khi lỗi. */
export function getCachedDetail(api: ContentApi, id: string): Promise<CachedDoc | null> {
  const map = cacheFor(api);
  const existing = map.get(id);
  if (existing) return existing;
  const request = api.detail(id).then(
    (detail): CachedDoc => ({ kind: detail.current.kind, doc: (detail.current.doc ?? {}) as Record<string, unknown> }),
    () => null,
  );
  map.set(id, request);
  return request;
}

/** Cập nhật cache khi vừa lưu hoặc tạo mới một mục. */
export function setCachedDetail(api: ContentApi, detail: ItemDetail): void {
  cacheFor(api).set(
    detail.current.id,
    Promise.resolve({ kind: detail.current.kind, doc: (detail.current.doc ?? {}) as Record<string, unknown> }),
  );
}

/** Nạp song song và cache bản `doc` theo danh sách mã mục. Trả bản đồ `id -> CachedDoc` (bỏ qua mục lỗi). */
export function useCachedDocs(api: ContentApi, ids: readonly string[], version = 0): Record<string, CachedDoc> {
  const idsKey = Array.from(new Set(ids.filter(Boolean))).sort().join('\0');
  const [docs, setDocs] = useState<Record<string, CachedDoc>>({});

  useEffect(() => {
    if (!idsKey) return;
    let active = true;
    const uniqueIds = idsKey.split('\0');
    void Promise.all(uniqueIds.map(async (id) => [id, await getCachedDetail(api, id)] as const)).then((entries) => {
      if (!active) return;
      setDocs((previous) => {
        let changed = false;
        const next = { ...previous };
        for (const [id, value] of entries) {
          if (value && next[id] !== value) {
            next[id] = value;
            changed = true;
          }
        }
        return changed ? next : previous;
      });
    });
    return () => { active = false; };
  }, [api, idsKey, version]);

  return docs;
}
