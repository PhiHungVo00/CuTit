import { basename, extname } from 'node:path';
import { CONTENT_LIMITS } from '../limits.js';
import { fold } from '../workflow.js';
import { ImportReadError, type RawRow } from './types.js';

const columns = {
  word: ['id', 'vi', 'en', 'note', 'noteEn', 'image', 'imageFile', 'audioFile'],
  sentence: ['id', 'tokens', 'accepted', 'en'],
} as const;
type TableKind = keyof typeof names;

const names = {
  word: ['word', 'words', 'tu', 'tu vung'],
  sentence: ['sentence', 'sentences', 'cau'],
  letter: ['letter', 'letters', 'chu', 'chu cai'],
  rime: ['rime', 'rimes', 'van'],
  syllable: ['syllable', 'syllables', 'tieng', 'am tiet'],
};
const aliases: Record<string, string[]> = {
  id: ['mã', 'mã mục', 'mã nội dung'], vi: ['tiếng Việt', 'từ tiếng Việt', 'từ', 'từ vựng'],
  en: ['tiếng Anh', 'nghĩa tiếng Anh', 'nghĩa', 'bản dịch', 'dịch tiếng Anh'],
  note: ['ghi chú', 'ghi chú tiếng Việt'], noteEn: ['ghi chú tiếng Anh'],
  image: ['ảnh', 'tranh', 'mã ảnh', 'mã tranh'], imageFile: ['tệp ảnh', 'tệp tranh', 'tên tệp ảnh'],
  audioFile: ['tệp âm thanh', 'tệp WAV', 'âm thanh'], audioDialect: ['giọng', 'phương ngữ'],
  tokens: ['cụm từ', 'các từ', 'các cụm từ', 'từ trong câu'], accepted: ['đáp án', 'thứ tự đúng'],
  level: ['cấp độ', 'trình độ'], topic: ['chủ đề'], glyph: ['chữ', 'chữ cái', 'ký tự'],
  kind: ['loại', 'loại chữ'], sound: ['âm', 'âm đọc'], nameAlt: ['tên khác'],
  spellingNote: ['ghi chú chính tả'], spellingNoteEn: ['ghi chú chính tả tiếng Anh'],
  text: ['tiếng', 'vần', 'văn bản', 'nội dung'], regionNote: ['ghi chú vùng miền'],
  regionNoteEn: ['ghi chú vùng miền tiếng Anh'], onset: ['âm đầu'], rime: ['mã vần', 'âm vần'],
  tone: ['thanh', 'thanh điệu'], translation: ['translation'],
};
const headerKey = (value: string) => fold(value.trim()).replace(/[\s_-]+/g, '');
const headings = new Map(Object.entries(aliases).flatMap(([key, labels]) =>
  [key, ...labels].map((label) => [headerKey(label), key] as const)));

export function tableKind(name: string): TableKind | undefined {
  const label = fold(name.trim()).replace(/[_-]/g, ' ');
  return (Object.keys(names) as TableKind[]).find((kind) => names[kind].includes(label));
}

export function kindFromFilename(name: string) {
  return tableKind(basename(name, extname(name)));
}

function inferKind(headers: string[]): TableKind | undefined {
  if (headers.includes('tokens') || headers.includes('accepted')) return 'sentence';
  if (headers.includes('glyph')) return 'letter';
  if (headers.includes('rime') || headers.includes('tone') || headers.includes('onset')) return 'syllable';
  if (headers.includes('vi')) return 'word';
  if (headers.includes('text')) return 'rime';
}

function cellValue(kind: TableKind, key: string, value: string): unknown {
  if (kind === 'syllable' && key === 'onset' && value.toLowerCase() === 'null') return null;
  if (kind !== 'sentence') return value;
  if (key === 'level' && /^\d+$/.test(value)) return Number(value);
  if (key === 'tokens') return value.split('|').map((text) => ({ text: text.trim(), tag: '' }));
  if (key === 'accepted' && /^\d+(?:[ ,]+\d+)*(?:\s*;\s*\d+(?:[ ,]+\d+)*)*$/.test(value)) {
    return value.split(';').map((order) => order.trim().split(/[ ,]+/).map(Number));
  }
  return value;
}

export const tableText = (value: string) => value.normalize('NFC').trim();

export function hasValidSentenceOrder(tokens: { text: string }[], accepted: number[][]): boolean {
  return tokens.length > 0 && tokens.every(({ text }) => Boolean(text.trim())) &&
    accepted.length > 0 && accepted.every((order) =>
      order.length === tokens.length && new Set(order).size === order.length &&
      order.every((index) => Number.isInteger(index) && index >= 0 && index < tokens.length));
}

export class TableRows {
  readonly rows: RawRow[] = [];
  private header?: { keys: string[]; kind: TableKind };

  constructor(private readonly preferred?: TableKind) {}

  add(cells: string[], invalidCell = false) {
    const values = Array.from(cells, (text) => tableText(text ?? ''));
    if (!invalidCell && values.every((value) => !value)) return;
    if (!this.header) {
      const keys = values.map((value) => headings.get(headerKey(value)) ?? value);
      const kind = this.preferred ?? inferKind(keys);
      if (!kind || invalidCell) throw new ImportReadError('invalid_shape');
      if (kind === 'sentence') {
        for (const [index, key] of keys.entries()) if (key === 'en') keys[index] = 'translation';
      }
      const present = keys.filter(Boolean);
      if (new Set(present).size !== present.length) throw new ImportReadError('invalid_shape', 'Cột tiêu đề bị trùng.');
      this.header = { keys, kind };
      return;
    }
    if (this.rows.length >= CONTENT_LIMITS.importItems) throw new ImportReadError('too_many_rows');
    const { keys, kind } = this.header;
    const entries: [string, unknown][] = [];
    for (const [index, value] of values.entries()) {
      if (!value) continue;
      const key = keys[index];
      if (!key) {
        invalidCell = true;
        continue;
      }
      entries.push([key, cellValue(kind, key, value)]);
    }
    if (kind === 'syllable' && keys.includes('onset') && !entries.some(([key]) => key === 'onset')) entries.push(['onset', null]);
    if (kind === 'sentence' && !entries.some(([key, value]) => key === 'id' && value)) {
      if (!keys.includes('level')) entries.push(['level', 1]);
      if (!keys.includes('topic')) entries.push(['topic', 'general']);
    }
    const doc = Object.fromEntries(entries);
    const invalidOrder = kind === 'sentence' && Array.isArray(doc.tokens) && Array.isArray(doc.accepted) &&
      !hasValidSentenceOrder(doc.tokens, doc.accepted);
    const issue: RawRow['issue'] = invalidCell || invalidOrder ? {
      code: 'invalid_value', column: invalidOrder ? 'accepted' : undefined,
      message: invalidOrder ? 'Đáp án phải chứa đủ chỉ số từ, tính từ 0.' : 'Dòng có ô lỗi hoặc có dữ liệu ở cột thiếu tiêu đề.',
    } : undefined;
    this.rows.push(issue ? { kind, doc, issue } : { kind, doc });
  }

  finish() {
    if (!this.header) throw new ImportReadError('invalid_shape');
    return this.rows;
  }
}

export const templateRows = {
  word: [columns.word, ['', 'quả cà', 'eggplant', '', '', '', '', '']],
  sentence: [columns.sentence, ['', 'Tôi|ăn|cơm', '0,1,2', 'I eat rice.']],
};
