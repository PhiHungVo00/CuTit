/**
 * Thuật toán A7: Bảng ánh xạ từ vựng phương ngữ Bắc - Trung - Nam.
 * NGUỒN DUY NHẤT: src/data/dialects.json (cần người bản ngữ duyệt, xem hàng chờ Q1).
 */
import dialectData from '../data/dialects.json' with { type: 'json' };
import { contentRevision, getContentSource } from '../source.js';
import { withPublished } from '../withPublished.js';

export type Dialect = 'north' | 'central' | 'south';

export interface DialectEntry {
  id: string;
  north: string;
  central: string;
  south: string;
  meaning: string;
  /** false = bản nháp, cần người bản ngữ duyệt (hàng chờ Q1) */
  reviewed: boolean;
}

export const DIALECT_DICTIONARY: DialectEntry[] = dialectData;

/** Mục cho bài học: mục đã phát hành bị ngừng dùng hoặc hết khác miền Bắc thì bài vẫn dùng bản đóng gói. */
export function lessonDialectEntry(entries: readonly DialectEntry[], id: string, region: Dialect): DialectEntry | undefined {
  const published = entries.find((x) => x.id === id);
  if (published && published[region] !== published.north) return published;
  return DIALECT_DICTIONARY.find((x) => x.id === id) ?? published;
}
export const getDialectEntries = (): readonly DialectEntry[] => {
  const src = getContentSource();
  return withPublished(DIALECT_DICTIONARY, src.dialectEntries, src.deprecatedLearnerIds?.dialectEntries);
};

/** Tra từ tương ứng ở phương ngữ đích từ một từ của bất kỳ miền nào (NFC, không phân biệt hoa thường). */
export function translateDialect(word: string, target: Dialect): string | undefined {
  const w = word.normalize('NFC').trim().toLowerCase();
  const entry = getDialectEntries().find((e) => [e.north, e.central, e.south].some((v) => v.normalize('NFC').toLowerCase() === w));
  return entry?.[target];
}
/**
 * Mục KHÔNG tự thay trong câu vì đồng hình với từ khác nghĩa (vd. "ngã" = té / thanh ngã / ngã tư,
 * "ốm" Bắc = bệnh nhưng Nam = gầy, "hoa"/"thế"/"ô"/"roi" nhiều nghĩa). Chúng vẫn xuất hiện ở bài "từ theo miền".
 */
const NOT_AUTO_LOCALIZED = new Set(['d4', 'd8', 'd16', 'd18', 'd25', 'd29']);

const localizers = new Map<Dialect, { re: RegExp; map: Map<string, string> } | null>();
let localizerRev = -1;
let localizerSrc: readonly DialectEntry[] | undefined;

function buildLocalizer(entries: readonly DialectEntry[], target: Exclude<Dialect, 'north'>) {
  const map = new Map(
    entries
      .filter((e) => e.reviewed && !NOT_AUTO_LOCALIZED.has(e.id) && e[target] !== e.north)
      .map((e) => [e.north.normalize('NFC').toLowerCase(), e[target]])
  );
  if (!map.size) return null;
  // cụm dài trước ("thế nào" trước "thế"); một lượt thay duy nhất => không thay dây chuyền (gầy→ốm→bệnh)
  const alts = [...map.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return { re: new RegExp(`(?<![\\p{L}\\p{N}])(${alts.join('|')})(?![\\p{L}\\p{N}])`, 'giu'), map };
}

function localizerFor(target: Exclude<Dialect, 'north'>, entries?: readonly DialectEntry[]) {
  const rev = entries ? -1 : contentRevision();
  if (entries ? entries !== localizerSrc : (localizerSrc !== undefined || rev !== localizerRev)) {
    localizerRev = rev;
    localizerSrc = entries;
    localizers.clear();
  }
  if (!localizers.has(target)) localizers.set(target, buildLocalizer(entries ?? getDialectEntries(), target));
  return localizers.get(target)!;
}

/**
 * A7 trong bài học: đổi từ vựng của câu/từ (viết theo miền Bắc) sang miền đích, chỉ thay NGUYÊN TỪ khớp chính xác
 * dạng Bắc của mục đã duyệt; giữ chữ hoa đầu từ. Miền Bắc => giữ nguyên.
 */
export function localizeText(text: string, dialect: Dialect, entries?: readonly DialectEntry[]): string {
  const nfc = text.normalize('NFC');
  if (dialect === 'north') return nfc;
  const l = localizerFor(dialect, entries);
  if (!l) return nfc;
  return nfc.replace(l.re, (m) => {
    const out = l.map.get(m.toLowerCase()) ?? m;
    return m[0] !== m[0].toLowerCase() ? out[0].toUpperCase() + out.slice(1) : out;
  });
}
