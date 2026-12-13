import { ContentKindSchema } from '@vietlearning/contracts/api';
import type { ContentImportResult } from '@vietlearning/contracts/api/content-import';
import { ID_PREFIX, draftSchemaFor, schemaFor, type ContentKind } from '@vietlearning/contracts/course';
import type { Db } from '../../../db/client.js';
import type { BlobStore } from '../../blob/BlobStore.js';
import { collectRefs } from '../refs.js';
import { stableStringify } from '../publish.js';
import { listCurrent } from '../repo.js';
import { CONTENT_LIMITS } from '../limits.js';
import { isRecord, jsonReader } from './json.js';
import { replaceReferences } from './references.js';
import { ImportReadError, importBlobKey, type ImportPreview, type RawRow } from './types.js';

function normalize(value: unknown, depth = 0): unknown {
  if (depth > 64) throw new ImportReadError('invalid_shape');
  if (typeof value === 'string') {
    if (/[\u0000\p{Surrogate}]/u.test(value)) throw new ImportReadError('invalid_shape');
    return value.normalize('NFC').trim();
  }
  if (Array.isArray(value)) return value.map((item) => normalize(item, depth + 1));
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (/[\u0000\p{Surrogate}]/u.test(key)) throw new ImportReadError('invalid_shape');
    return [key, normalize(item, depth + 1)];
  }));
  return value;
}

export function draftDocument(kind: ContentKind, id: string, doc: Record<string, unknown>) {
  return schemaFor(kind).safeParse({ ...doc, id, reviewed: false });
}

export async function runImport(db: Db, blob: BlobStore, job: { id: string }): Promise<ImportPreview> {
  const source = await blob.get(importBlobKey(job.id));
  if (!source) throw new ImportReadError('read_failed');
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of source.stream) {
    bytes += chunk.length;
    if (bytes > CONTENT_LIMITS.importFileBytes) throw new ImportReadError('read_failed');
    chunks.push(chunk);
  }
  const rows = await jsonReader.read({ name: 'import.json', bytes: Buffer.concat(chunks) });
  return previewRows(db, rows);
}

async function previewRows(db: Db, rows: RawRow[]): Promise<ImportPreview> {
  const existing = new Map((await listCurrent(db)).map((row) => [row.id, row]));
  const result: ContentImportResult = { added: [], changed: [], unchanged: [], errors: [] };
  const baseline: ImportPreview['baseline'] = {};
  const input = rows.map(({ kind, doc }) => ({ kind: ContentKindSchema.safeParse(normalize(kind)), doc: normalize(doc) }));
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
    const after = replaceReferences(kind, doc, reverseIds);
    const before = existing.get(id);
    if (!before) {
      result.added.push({ row, id, kind, doc: after });
      continue;
    }
    const previous = before.doc as Record<string, unknown>;
    const comparison = draftDocument(kind, id, normalize(previous) as Record<string, unknown>);
    if (comparison.success && stableStringify(comparison.data) === stableStringify(after)) {
      result.unchanged.push({ row, id, kind });
    } else {
      result.changed.push({ row, id, kind, before: previous, after });
      baseline[id] = { rev: before.rev, status: before.status, editedAt: before.editedAt.toISOString() };
    }
  }
  return { result, baseline };
}
