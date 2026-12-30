/**
 * A3 (phần chữ số): đổi số trong lời chép STT thành cách đọc tiếng Việt miền Bắc và đánh dấu
 * âm tiết nào sinh ra từ số (chỉ các âm tiết đó mới được hưởng luật đồng nghĩa nghìn/ngàn, ...).
 */
import { syllables } from './text.js';

export interface TranscriptSyllable {
  syllable: string;
  /** true nếu âm tiết do chữ số trong lời chép sinh ra */
  fromNumber: boolean;
}

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'] as const;

const VARIANT_GROUPS: readonly (readonly string[])[] = [
  ['nghìn', 'ngàn'],
  ['linh', 'lẻ'],
  ['bốn', 'tư'],
  ['lăm', 'nhăm', 'năm'],
  ['mốt', 'một'],
  ['mươi', 'mười']
];

const normalizeSyllable = (s: string) => s.normalize('NFC').toLocaleLowerCase('vi');

/** Các cặp đồng nghĩa chỉ dùng cho âm tiết sinh ra từ số */
export function isNumberWordVariant(a: string, b: string): boolean {
  const x = normalizeSyllable(a);
  const y = normalizeSyllable(b);
  if (x === y) return false;
  return VARIANT_GROUPS.some((group) => group.includes(x) && group.includes(y));
}

function readUnder100(n: number): string[] {
  const tens = Math.floor(n / 10);
  const units = n % 10;
  if (tens === 0) return [DIGITS[units]];
  if (tens === 1) {
    if (units === 0) return ['mười'];
    return ['mười', units === 5 ? 'lăm' : DIGITS[units]];
  }
  if (units === 0) return [DIGITS[tens], 'mươi'];
  const unit = units === 1 ? 'mốt' : units === 4 ? 'tư' : units === 5 ? 'lăm' : DIGITS[units];
  return [DIGITS[tens], 'mươi', unit];
}

/** Đọc một nhóm 1..999; forceHundreds thêm "không trăm" khi nhóm thấp hơn bị khuyết hàng trăm */
function readTriple(n: number, forceHundreds: boolean): string[] {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds > 0) {
    const out = [DIGITS[hundreds], 'trăm'];
    if (rest === 0) return out;
    if (rest < 10) return [...out, 'linh', DIGITS[rest]];
    return [...out, ...readUnder100(rest)];
  }
  if (!forceHundreds) return readUnder100(n);
  const out = ['không', 'trăm'];
  if (rest === 0) return out;
  if (rest < 10) return [...out, 'linh', DIGITS[rest]];
  return [...out, ...readUnder100(rest)];
}

/** Đổi số nguyên 0..999.999.999 thành chữ tiếng Việt chuẩn miền Bắc */
export function numberToWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999_999) throw new RangeError('number out of range');
  if (n === 0) return 'không';
  const groups: Array<[number, string]> = [
    [Math.floor(n / 1_000_000), 'triệu'],
    [Math.floor((n % 1_000_000) / 1000), 'nghìn'],
    [n % 1000, '']
  ];
  const out: string[] = [];
  let seenHigher = false;
  for (const [value, scale] of groups) {
    if (value === 0) continue;
    out.push(...readTriple(value, seenHigher));
    if (scale) out.push(scale);
    seenHigher = true;
  }
  return out.join(' ');
}

function readDigitByDigit(digits: string): string[] {
  return Array.from(digits, (d) => DIGITS[Number(d)]);
}

/** Trả về các âm tiết của một số hợp lệ; null nghĩa là số thập phân / nhóm sai / để nguyên */
function convertNumberToken(raw: string): string[] | null {
  let digits: string;
  const separators = raw.match(/[.,]/g);
  if (!separators) {
    digits = raw;
  } else {
    const sep = separators[0];
    if (!separators.every((s) => s === sep)) return null;
    const parts = raw.split(sep);
    const restValid = parts.slice(1).every((p) => p.length === 3);
    // Chấp nhận nhóm đầu 1..3 chữ số; dạng số điện thoại 0912.345.678 có nhóm đầu 4 số bắt đầu bằng 0
    const first = parts[0];
    const firstValid =
      (first.length >= 1 && first.length <= 3) || (first.length === 4 && first.startsWith('0'));
    if (!restValid || !firstValid) return null;
    digits = parts.join('');
  }
  if (digits.length > 1 && digits.startsWith('0')) return readDigitByDigit(digits);
  if (digits.length > 9) return readDigitByDigit(digits);
  return numberToWords(Number(digits)).split(' ');
}

const WORD_CHAR = /[\p{L}\p{M}\p{N}]/u;
const LETTER_MARK = /[\p{L}\p{M}]/u;

function pushPlain(out: TranscriptSyllable[], text: string): void {
  for (const s of syllables(text)) out.push({ syllable: s, fromNumber: false });
}

function extendWord(text: string, start: number, end: number): [number, number] {
  let a = start;
  let b = end;
  while (a > 0 && WORD_CHAR.test(text[a - 1])) a--;
  while (b < text.length && WORD_CHAR.test(text[b])) b++;
  return [a, b];
}

/** Tách lời chép thành âm tiết, đổi số hợp lệ thành chữ và giữ cờ nguồn gốc từng âm tiết */
export function transcriptSyllables(text: string): TranscriptSyllable[] {
  const src = text.normalize('NFC');
  const out: TranscriptSyllable[] = [];
  const numeric = /[0-9]+(?:[.,][0-9]+)*/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = numeric.exec(src)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const before = start > 0 ? src[start - 1] : '';
    const after = end < src.length ? src[end] : '';
    if ((before && LETTER_MARK.test(before)) || (after && LETTER_MARK.test(after))) {
      // Số dính chữ (2kg, B1): giữ nguyên cả từ như cũ
      const [a, b] = extendWord(src, start, end);
      if (a > cursor) pushPlain(out, src.slice(cursor, a));
      pushPlain(out, src.slice(a, b));
      cursor = b;
      numeric.lastIndex = b;
      continue;
    }
    if (start > cursor) pushPlain(out, src.slice(cursor, start));
    const words = convertNumberToken(match[0]);
    if (words === null) {
      pushPlain(out, match[0]);
    } else {
      for (const s of syllables(words.join(' '))) out.push({ syllable: s, fromNumber: true });
    }
    cursor = end;
  }
  if (cursor < src.length) pushPlain(out, src.slice(cursor));
  return out;
}
