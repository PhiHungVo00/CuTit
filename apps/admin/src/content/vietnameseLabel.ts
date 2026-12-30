import type { AuthoringContentKind } from '@vietlearning/contracts/course';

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
