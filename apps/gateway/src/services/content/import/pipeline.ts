import { ContentAudioUploadSchema, ContentKindSchema, UploadMediaFieldsSchema } from '@vietlearning/contracts/api';
import type { ContentImportFormat, ContentImportResult } from '@vietlearning/contracts/api/content-import';
import { ID_PREFIX, draftSchemaFor, schemaFor, type ContentKind } from '@vietlearning/contracts/course';
import type { Db } from '../../../db/client.js';
import type { BlobStore } from '../../blob/BlobStore.js';
import { collectRefs } from '../refs.js';
import { stableStringify } from '../publish.js';
import { listCurrent } from '../repo.js';
import type { LlmProvider } from '../../../providers/llm.js';
import { documentText, proposalRows, proposeContent } from './ai.js';
import { csvReader } from './csv.js';
import { isRecord, jsonReader } from './json.js';
import { replaceReferences } from './references.js';
import { ImportReadError, importBlobKey, importByteLimit, type ImportPreview, type RawRow } from './types.js';
import { xlsxReader } from './xlsx.js';
import { readZip, zipRows } from './zip.js';

function normalize(value: unknown, depth = 0): unknown {
  if (depth > 64) throw new ImportReadError('invalid_shape');
  if (typeof value === 'string') {
    if (/[\u0000\p{Surrogate}]/u.test(value)) throw new ImportReadError('invalid_shape');
    return value.normalize('NFC').trim();
  }
  if (Array.isArray(value)) return value.map((item) => normalize(item, depth + 1));
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (/[\u0000\p{Surrogate}]/u.test(key)) throw new ImportReadError('invalid_shape');
    return [key.normalize('NFC'), normalize(item, depth + 1)];
  }));
  return value;
}

export function draftDocument(kind: ContentKind, id: string, doc: Record<string, unknown>) {
  return schemaFor(kind).safeParse({ ...doc, id, reviewed: false });
}

export async function readSource(blob: BlobStore, id: string, format: ContentImportFormat) {
  const source = await blob.get(importBlobKey(id, format));
  if (!source) throw new ImportReadError('read_failed');
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of source.stream) {
    bytes += chunk.length;
    if (bytes > importByteLimit(format)) throw new ImportReadError('read_failed');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

export async function runImport(
  db: Db, blob: BlobStore, job: { id: string; format: ContentImportFormat; name?: string }, llm?: LlmProvider,
  beforeAiChunk?: () => Promise<void>
): Promise<ImportPreview> {
  const bytes = await readSource(blob, job.id, job.format);
  if (job.format === 'docx' || job.format === 'pdf' || job.format === 'txt') {
    // Task 15: AI chỉ đề xuất; kết quả vẫn qua bước kiểm Zod + xem trước như mọi định dạng khác.
    if (!llm) throw new ImportReadError('ai_unavailable');
    const text = await documentText(job.format, bytes);
    const proposal = await proposeContent(llm, text, beforeAiChunk);
    const units = new Map((await listCurrent(db, 'unit')).map((row) => [row.id, row.doc as { lessons?: unknown }]));
    return previewRows(db, proposalRows(proposal, units));
  }
  if (job.format === 'zip') {
    const { rows, files } = await readZip(bytes);
    const archive = zipRows(rows, files);
    return previewRows(db, archive.rows, archive);
  }
  const reader = { csv: csvReader, xlsx: xlsxReader, json: jsonReader }[job.format];
  return previewRows(db, await reader.read({ name: job.name ?? `import.${job.format}`, bytes }));
}

async function previewRows(db: Db, rows: RawRow[], archive?: ReturnType<typeof zipRows>): Promise<ImportPreview> {
  const existing = new Map((await listCurrent(db)).map((row) => [row.id, row]));
  return previewContentRows(rows, existing, archive);
}

/** Kiểm các dòng nhập trên một ảnh chụp kho nội dung, không đọc hay ghi DB. */
export function previewContentRows(
  rows: RawRow[],
  existing: ReadonlyMap<string, Awaited<ReturnType<typeof listCurrent>>[number]>,
  archive?: ReturnType<typeof zipRows>,
): ImportPreview {
  const result: ContentImportResult = { added: [], changed: [], unchanged: [], errors: [] };
  const baseline: ImportPreview['baseline'] = {};
  const input = rows.map(({ kind, doc, issue }) => ({ kind: ContentKindSchema.safeParse(normalize(kind)), doc: normalize(doc), issue }));
  const assets: NonNullable<ImportPreview['assets']> = { images: {}, audio: {} };
  const ids = new Map<string, string>();
  const occupied = new Set(existing.keys());
  function reserve(value: unknown) {
    if (typeof value === 'string') occupied.add(value);
    else if (Array.isArray(value)) value.forEach(reserve);
    else if (isRecord(value)) Object.values(value).forEach(reserve);
  }
  input.forEach(({ doc }) => reserve(doc));
  existing.forEach(({ doc }) => reserve(doc));
  let placeholder = 0;
  for (const [index, { kind, doc }] of input.entries()) {
    if (kind.success && kind.data !== 'course' && isRecord(doc) && (doc.id === undefined || doc.id === '')) {
      // Giữ tiền tố đúng schema của mã chữ/vần và tránh trùng bất kỳ mã thật nào.
      let id: string;
      do { id = ID_PREFIX[kind.data] + '00000' + ++placeholder; } while (occupied.has(id));
      ids.set(`new:${index + 1}`, id);
    }
  }
  const reverseIds = new Map([...ids].map(([temp, id]) => [id, temp]));
  const candidates = new Map<string, {
    row: number; kind: ContentKind; doc: Record<string, unknown>; id: string; columns: Map<string, string>;
  }>();
  const seen = new Set<string>();

  for (const [index, item] of input.entries()) {
    const row = index + 1;
    if (item.issue) {
      result.errors.push({ row, ...item.issue });
      continue;
    }
    if (!item.kind.success) {
      result.errors.push({ row, column: 'kind', code: 'kind', message: 'Loại nội dung không hợp lệ.' });
      continue;
    }
    const kind = item.kind.data;
    if (!isRecord(item.doc)) {
      result.errors.push({ row, column: 'doc', code: 'document', message: 'Nội dung phải là một đối tượng JSON.' });
      continue;
    }
    const { id: supplied, ...data } = item.doc;
    const isNew = supplied === undefined || supplied === '';
    const id = isNew ? `new:${row}` : supplied;
    const before = typeof id === 'string' ? existing.get(id) : undefined;
    if (typeof id !== 'string' || (isNew ? kind === 'course' : before?.kind !== kind)) {
      result.errors.push({ row, column: 'id', code: 'unknown_id', message: 'Mã không có trong kho nội dung của loại này.' });
      continue;
    }
    if (seen.has(id)) {
      result.errors.push({ row, column: 'id', code: 'duplicate', message: 'Mã đã xuất hiện ở dòng trước.' });
      continue;
    }
    seen.add(id);
    const unknown = Object.keys(data).filter((key) => !Object.hasOwn(schemaFor(kind).shape, key));
    if (unknown.length) {
      for (const column of unknown) result.errors.push({ row, column, code: 'field', message: 'Trường này không có trong mẫu nội dung.' });
      continue;
    }
    const columns = new Map<string, string>();
    const merged = replaceReferences(kind, { ...(normalize(before?.doc) as object), ...data }, ids, columns);
    const parsed = isNew ? draftSchemaFor(kind).safeParse(merged) : draftDocument(kind, id, merged);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        result.errors.push({ row, column: issue.path.join('.') || 'doc', code: 'invalid_value', message: 'Giá trị bị thiếu hoặc sai định dạng.' });
      }
      continue;
    }
    if (kind === 'word' && !(parsed.data as { vi: string }).vi.trim()) {
      result.errors.push({ row, column: 'vi', code: 'invalid_value', message: 'Cần điền từ tiếng Việt.' });
      continue;
    }
    if (archive?.images.has(row) && !UploadMediaFieldsSchema.safeParse({
      altVi: parsed.data.altVi, altEn: parsed.data.altEn,
    }).success) {
      result.errors.push({ row, column: 'altVi', code: 'invalid_value', message: 'Cần mô tả tranh tiếng Việt và tiếng Anh hợp lệ.' });
      continue;
    }
    const wav = archive?.audio.get(row);
    if (wav) {
      const data = parsed.data;
      const text = kind === 'word' ? data.vi : kind === 'syllable' ? data.text :
        data.accepted[0]?.map((index: number) => data.tokens[index]?.text ?? '').join(' ');
      const audio = ContentAudioUploadSchema.safeParse({ text, dialect: wav.dialect, origin: 'upload' });
      if (!audio.success) {
        result.errors.push({ row, column: 'audioFile', code: 'invalid_value', message: 'Cần có nội dung đọc và phương ngữ WAV hợp lệ.' });
        continue;
      }
      assets.audio[row] = { path: wav.path, input: audio.data };
    }
    candidates.set(id, { row, id, kind, doc: parsed.data, columns });
  }

  // Nếu một mục mới bị loại, các dòng phụ thuộc vào nó cũng cần báo lỗi.
  let removed: boolean;
  do {
    removed = false;
    for (const [id, candidate] of candidates) {
      const missing = collectRefs(candidate.kind, candidate.doc).filter((ref) => {
        const temp = reverseIds.get(ref.id);
        return (temp ? candidates.get(temp) : existing.get(ref.id))?.kind !== ref.kind;
      });
      if (!missing.length) continue;
      for (const ref of missing) {
        const target = reverseIds.get(ref.id) ?? ref.id;
        result.errors.push({
          row: candidate.row, column: candidate.columns.get(ref.id), code: 'broken_ref', ref: target,
          message: `Không tìm thấy mục được tham chiếu ${target}.`,
        });
      }
      candidates.delete(id);
      removed = true;
    }
  } while (removed);

  for (const { row, id, kind, doc } of candidates.values()) {
    const image = archive?.images.get(row);
    const after = replaceReferences(kind, doc, reverseIds);
    const before = existing.get(id);
    if (!before) {
      if (image) assets.images[row] = image;
      result.added.push({ row, id, kind, doc: after });
      continue;
    }
    const previous = before.doc as Record<string, unknown>;
    const comparison = draftDocument(kind, id, normalize(previous) as Record<string, unknown>);
    if (!assets.audio[row] && comparison.success && stableStringify(comparison.data) === stableStringify(after)) {
      result.unchanged.push({ row, id, kind });
    } else {
      if (image) assets.images[row] = image;
      result.changed.push({ row, id, kind, before: previous, after });
      baseline[id] = { rev: before.rev, status: before.status, editedAt: before.editedAt.toISOString() };
    }
  }
  if (archive) {
    const valid = new Set([...candidates.values()].map(({ row }) => row));
    for (const row of Object.keys(assets.audio).map(Number)) if (!valid.has(row)) delete assets.audio[row];
    const imageRows = Object.keys(assets.images).map(Number);
    const audioRows = Object.entries(assets.audio).map(([row, { input }]) => ({ row: Number(row), text: input.text }));
    if (imageRows.length || audioRows.length) {
      result.images = imageRows;
      result.audio = audioRows;
      return { result, baseline, assets };
    }
  }
  return { result, baseline };
}
