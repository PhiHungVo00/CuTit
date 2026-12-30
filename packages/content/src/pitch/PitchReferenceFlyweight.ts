/**
 * GoF Flyweight Pattern (12): dữ liệu contour mẫu của 6 thanh điệu được nạp MỘT lần và dùng chung,
 * không cấp phát lại mỗi lần so sánh.
 *
 * NGUỒN DUY NHẤT: src/data/tones.json. Contour là semitone TƯƠNG ĐỐI (0 = cao độ thường của người nói)
 * theo giọng Bắc, 10 điểm cách đều thời gian. Đây là hình dạng xấp xỉ theo mô tả ngữ âm học;
 * cần đối chiếu với bản ghi người bản ngữ (hàng chờ Q14).
 */
import toneData from '../data/tones.json' with { type: 'json' };
import { contentRevision, getContentSource } from '../source.js';
import { withPublished } from '../withPublished.js';

export type ToneId = 'ngang' | 'huyen' | 'sac' | 'hoi' | 'nga' | 'nang';

export interface ToneReference {
  id: ToneId;
  name: string;
  mark: string;
  syllable: string;
  meaning: string;
  description: string;
  nameEn: string;
  markEn: string;
  meaningEn: string;
  descriptionEn: string;
  contour: readonly number[];
  reviewed?: boolean;
}

export const BUNDLED_PITCH_REFERENCES: readonly ToneReference[] = Object.freeze(
  (toneData as ToneReference[]).map((t) => Object.freeze({ ...t, contour: Object.freeze([...t.contour]) }))
);

// Bảng dựng lười theo revision nội dung: thiếu bản phát hành thì dùng bản đóng gói `tones.json`.
let cachedRev = -1;
let references: { tones: readonly ToneReference[]; byId: Map<ToneId, ToneReference> } | undefined;

function getReferences() {
  const rev = contentRevision();
  if (!references || cachedRev !== rev) {
    const published = getContentSource().pitchReferences;
    const merged = withPublished(BUNDLED_PITCH_REFERENCES, published);
    const tones = Object.freeze(
      merged.map((t) => Object.freeze({ ...t, contour: Object.freeze([...t.contour]) }))
    );
    references = { tones, byId: new Map(tones.map((t) => [t.id, t])) };
    cachedRev = rev;
  }
  return references;
}

export function getPitchReferences(): readonly ToneReference[] {
  return getReferences().tones;
}

export class PitchReferenceFlyweight {
  static all(): readonly ToneReference[] {
    return getReferences().tones;
  }

  static get(id: ToneId): ToneReference {
    const t = getReferences().byId.get(id);
    if (!t) throw new Error(`Không có thanh điệu "${id}"`);
    return t;
  }

  /** Bảng contour cho bộ phân tích A2 (dạng Record id => contour) */
  static contours(): Record<ToneId, number[]> {
    return Object.fromEntries(getReferences().tones.map((t) => [t.id, [...t.contour]])) as Record<ToneId, number[]>;
  }
}
