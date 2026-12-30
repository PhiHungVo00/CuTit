import { syllables } from '../assessment/text.js';

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const SCALES = ['', 'nghìn', 'triệu', 'tỷ'];

function readGroup(n: number, afterHigherGroup: boolean): string {
  const hundreds = Math.floor(n / 100);
  const tens = Math.floor(n / 10) % 10;
  const units = n % 10;
  const words: string[] = [];
  if (hundreds || afterHigherGroup) words.push(DIGITS[hundreds], 'trăm');
  if (tens === 1) words.push('mười');
  if (tens > 1) words.push(DIGITS[tens], 'mươi');
  if (!tens && units && words.length) words.push('lẻ');
  if (units) words.push(units === 1 && tens > 1 ? 'mốt' : units === 5 && tens ? 'lăm' : DIGITS[units]);
  return words.join(' ');
}

function readInteger(token: string): string {
  const digits = token.replace(/\./g, '');
  if (digits === '0') return DIGITS[0];
  if (digits.startsWith('0') || digits.length > SCALES.length * 3) return token;

  let n = Number(digits);
  const groups: string[] = [];
  for (const scale of SCALES) {
    const group = n % 1000;
    n = Math.floor(n / 1000);
    if (group) groups.unshift([readGroup(group, n > 0), scale].filter(Boolean).join(' '));
  }
  return groups.join(' ');
}

// Nhận số nguyên đứng riêng và dấu chấm phân nhóm kiểu Việt Nam. Giữ nguyên số thập phân.
const NUMBER = /(?<![\p{L}\p{N}]|\d[.,])(?:\d{1,3}(?:\.\d{3})+|\d+)(?![\p{L}\p{N}]|[.,]\d)/gu;

// Vần trần kết thúc bằng p/t/c/ch luôn mang thanh sắc khi đọc (ât → ất, uôc → uốc).
const RIME_CLOSED = /^([aăâeêioôơuưy]+)(?:ch|[ptc])$/iu;

/** Trả bản có dấu sắc cho vần trần đuôi tắc; không khớp thì null. */
export function rimeReading(text: string): string | null {
  const s = text.normalize('NFC').trim();
  const m = RIME_CLOSED.exec(s);
  if (!m) return null;
  const at = m[1].length - 1; // vị trí nguyên âm cuối trước phụ âm cuối
  return (s.slice(0, at + 1).normalize('NFD') + '\u0301' + s.slice(at + 1).normalize('NFD'))
    .normalize('NFC');
}

export function spokenWords(text: string): string[] {
  return syllables(text.normalize('NFC').replace(NUMBER, readInteger));
}

/** Giữ dấu câu ở cuối vế để TTS vẫn có ngữ điệu hỏi/cảm thán. */
export function synthesisParts(text: string): string[] {
  if (syllables(text.replace(NUMBER, '0')).length < 8) return [text];
  const parts: string[] = [];
  let start = 0;
  // Dấu chấm và dấu phẩy giữa hai chữ số thuộc về số, không phải ranh giới vế.
  for (const match of text.matchAll(/(?:(?<!\d)[,.]|[,.](?!\d)|[!?])+/g)) {
    const end = match.index + match[0].length;
    const part = text.slice(start, end).trim();
    if (!syllables(part).length) continue;
    parts.push(part);
    start = end;
  }
  const tail = text.slice(start).trim();
  if (syllables(tail).length) parts.push(tail);
  return parts.length > 1 ? parts : [text];
}
