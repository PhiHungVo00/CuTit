import { CONTENT_LIMITS } from '../limits.js';
import { ImportReadError } from './types.js';

/** Văn bản dán (`.txt`): chỉ nhận UTF-8, bỏ BOM. */
export function readPlainText(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    throw new ImportReadError('invalid_utf8');
  }
}

/** Chuẩn hóa chữ trích từ tài liệu: NFC, bỏ ký tự điều khiển, gộp dòng trống thừa. */
export function cleanText(text: string): string {
  return text.normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Chia chữ dài thành từng phần ≤ `max` ký tự theo đoạn văn (mỗi phần một lần gọi AI).
 * Đoạn dài hơn `max` thì cắt theo dòng, rồi mới cắt cứng.
 */
export function splitText(text: string, max: number = CONTENT_LIMITS.aiTextChars): string[] {
  const chunks: string[] = [];
  let current = '';
  const push = (piece: string) => {
    if (!current) current = piece;
    else if (current.length + 2 + piece.length <= max) current += '\n\n' + piece;
    else {
      chunks.push(current);
      current = piece;
    }
  };
  for (const paragraph of text.split(/\n{2,}/)) {
    if (paragraph.length <= max) {
      push(paragraph);
      continue;
    }
    for (const line of paragraph.split('\n')) {
      for (let start = 0; start < line.length; start += max) push(line.slice(start, start + max));
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
