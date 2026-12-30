import type { ToneId } from './contentData';

// Cùng quy tắc hiển thị với web packages/exercises/src/assemble/composeSyllable.ts.
// Chỉ ghép chữ để xem trước, KHÔNG thay đổi cách chấm theo ID âm đầu/vần/thanh.

export const TONE_MARKS: Record<ToneId, string> = {
  ngang: '',
  huyen: '\u0300',
  sac: '\u0301',
  hoi: '\u0309',
  nga: '\u0303',
  nang: '\u0323',
};

export const TONE_GLYPHS: Record<ToneId, string> = {
  ngang: '\u25CC',
  huyen: '\u25CC\u0300',
  sac: '\u25CC\u0301',
  hoi: '\u25CC\u0309',
  nga: '\u25CC\u0303',
  nang: '\u25CC\u0323',
};

const TONE_COMBINING_RE = /[\u0300\u0301\u0303\u0309\u0323]/g;
const MODIFIED_VOWEL_RE = /[ăâêôơưĂÂÊÔƠƯ]/;
const PLAIN_VOWEL_RE = /[aeiouyAEIOUY]/;

/**
 * Đặt dấu thanh vào vần theo chính tả đang dùng trong dữ liệu khóa học (kiểu cũ: khỏe, hủy, hòa;
 * vần có phụ âm cuối hoặc 3 nguyên âm đặt ở nguyên âm giữa như toán, xoài).
 * Vì âm đầu và vần đã tách sẵn nên qu/gi không bao giờ bị đặt dấu nhầm vào u/i của âm đầu.
 */
function applyToneToRime(rime: string, tone: ToneId | undefined): string {
  const clean = rime.normalize('NFD').replace(TONE_COMBINING_RE, '').normalize('NFC');
  if (!tone || tone === 'ngang') return clean;

  const chars = Array.from(clean);
  let target = -1;

  // 1. Có nguyên âm có dấu phụ (ă, â, ê, ô, ơ, ư): lấy nguyên âm cuối cùng (ươ → ơ).
  for (let i = 0; i < chars.length; i++) {
    if (MODIFIED_VOWEL_RE.test(chars[i]!)) target = i;
  }

  // 2. Chỉ có nguyên âm thường: 1 nguyên âm → chính nó; mở 2 nguyên âm → nguyên âm đầu;
  //    có âm cuối hoặc >= 3 nguyên âm → nguyên âm thứ hai.
  if (target === -1) {
    const vowels: number[] = [];
    for (let i = 0; i < chars.length; i++) {
      if (PLAIN_VOWEL_RE.test(chars[i]!)) vowels.push(i);
    }
    if (vowels.length === 0) return clean;
    if (vowels.length === 1) {
      target = vowels[0]!;
    } else {
      const lastChar = chars[chars.length - 1]!;
      const closed = !PLAIN_VOWEL_RE.test(lastChar);
      target = closed || vowels.length >= 3 ? vowels[1]! : vowels[0]!;
    }
  }

  chars[target] = `${chars[target]}${TONE_MARKS[tone]}`;
  return chars.join('').normalize('NFC');
}

/**
 * Ghép âm đầu + vần + thanh thành tiếng Unicode NFC.
 * Chọn thiếu mảnh thì trả phần chữ ghép được ('' nếu chưa có chữ cái nào).
 */
export function composeSyllable(
  onset: string | undefined,
  rime: string | undefined,
  tone: ToneId | undefined,
): string {
  const cleanOnset = (onset ?? '').normalize('NFC');
  if (!rime) return cleanOnset;

  const tonedRime = applyToneToRime(rime, tone);
  // Trường hợp âm đầu "gi" gặp vần bắt đầu bằng "i" (vd. gi + i + huyền → "gì", gi + iêng + sắc → "giếng").
  const prefix =
    cleanOnset.toLowerCase() === 'gi' && tonedRime.normalize('NFD').toLowerCase().startsWith('i')
      ? cleanOnset.slice(0, 1)
      : cleanOnset;
  return `${prefix}${tonedRime}`.normalize('NFC');
}
