import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ContentKind } from '@vietlearning/contracts/course';
import { ContentImportFormatSchema, type ContentImportFormat } from '@vietlearning/contracts/api/content-import';
import { schema, type Db } from '../../../db/client.js';
import { withAdminAudit, type AdminAuditEntry } from '../../admin/audit.js';
import type { BlobStore } from '../../blob/BlobStore.js';
import { lockContentStorage } from '../limits.js';
import { saveAudioUpload } from '../audio.js';
import { storeImage } from '../images.js';
import { allocateId, lockContentWrite } from '../repo.js';
import { assertLessonsRetained, WorkflowError } from '../workflow.js';
import { collectRefs } from '../refs.js';
import { stableStringify } from '../publish.js';
import { draftDocument, readSource } from './pipeline.js';
import { replaceReferences } from './references.js';
import type { ImportPreview } from './types.js';
import { readZip } from './zip.js';

/** Nguồn gốc ghi vào kho: mọi tài liệu đọc qua AI (Word/PDF/văn bản) đều là `import:ai`. */
function importOrigin(format: ContentImportFormat) {
  return format === 'docx' || format === 'pdf' || format === 'txt' ? 'import:ai' as const : `import:${format}` as const;
}

const { contentEntries, contentJobs } = schema;

export class ImportAcceptError extends Error {
  constructor(readonly status: 404 | 409 | 422, readonly code: string, readonly row?: number) {
    super(code);
  }
}

export async function acceptImport(
  db: Db, jobId: string, actorId: string, rows: number[], now: Date, audit: AdminAuditEntry,
  storage: { blob: BlobStore; capBytes: number }
) {
  return withAdminAudit(db, audit, async (tx) => {
    await lockContentStorage(tx);
    const [job] = await tx.select().from(contentJobs)
      .where(and(eq(contentJobs.id, jobId), eq(contentJobs.kind, 'import'), eq(contentJobs.createdBy, actorId))).for('update');
    if (!job) throw new ImportAcceptError(404, 'not_found');
    if (job.status !== 'ready') throw new ImportAcceptError(409, 'bad_state');
    const { result, baseline, assets } = job.result as ImportPreview;
    const format = ContentImportFormatSchema.catch('json').parse((job.payload as { format?: unknown })?.format);
    const options = [
      ...result.added.map((item) => ({ ...item, format: 'new' as const })),
      ...result.changed.map((item) => ({ ...item, doc: item.after, format: 'existing' as const })),
    ];
    const available = new Map(options.map((item) => [item.row, item]));
    const selected = rows.map((row) => {
      const item = available.get(row);
      if (!item) throw new ImportAcceptError(422, 'import_invalid_row', row);
      return item;
    }).sort((a, b) => a.kind.localeCompare(b.kind) || a.row - b.row);

    const ids = new Map<string, string>();
    for (const item of selected) {
      if (item.format !== 'new') continue;
      if (item.kind === 'course') throw new ImportAcceptError(422, 'schema', item.row);
      ids.set(item.id, await allocateId(tx as unknown as Db, item.kind));
    }
    await lockContentWrite(tx);
    const documents = selected.map((item) => {
      const id = ids.get(item.id) ?? item.id;
      const parsed = draftDocument(item.kind, id, replaceReferences(item.kind, item.doc, ids));
      if (!parsed.success) throw new ImportAcceptError(422, 'schema', item.row);
      return { item, id, doc: parsed.data, refs: collectRefs(item.kind, parsed.data) };
    });
    const checkIds = [...new Set(documents.flatMap(({ item, id, refs }) => [
      ...(item.format === 'existing' ? [id] : []), ...refs.map((ref) => ref.id),
    ]))];
    const involved = checkIds.length ? inArray(contentEntries.id, checkIds) : undefined;
    if (involved) {
      // Đọc lại sau khi có khóa để thấy cả phiên bản mới được giao dịch ngay trước chèn vào.
      await tx.select({ id: contentEntries.id }).from(contentEntries).where(involved)
        .orderBy(asc(contentEntries.id), asc(contentEntries.rev)).for('update');
    }
    const revisions = involved ? await tx.select().from(contentEntries)
      .where(involved).orderBy(asc(contentEntries.id), asc(contentEntries.rev)) : [];
    const latest = new Map(revisions.map((row) => [row.id, row]));
    const editing = new Map(revisions.filter((row) => row.status === 'draft' || row.status === 'in_review').map((row) => [row.id, row]));
    const approved = new Map(revisions.filter((row) => row.status === 'approved').map((row) => [row.id, row]));
    const rejected = new Map(revisions.filter((row) => row.status === 'rejected').map((row) => [row.id, row]));
    const present = new Map<string, ContentKind>(revisions.map((row) => [row.id, row.kind as ContentKind]));
    for (const { id, item } of documents) present.set(id, item.kind);

    for (const { item, id, doc, refs } of documents) {
      if (refs.some((ref) => present.get(ref.id) !== ref.kind)) throw new ImportAcceptError(422, 'import_missing_ref', item.row);
      const head = latest.get(id);
      if (item.format === 'existing') {
        const base = baseline[id];
        const current = editing.get(id) ?? approved.get(id) ?? rejected.get(id) ?? head;
        if (!current || current.rev !== base.rev || current.status !== base.status ||
            current.editedAt.toISOString() !== base.editedAt || stableStringify(current.doc) !== stableStringify(item.before)) {
          throw new ImportAcceptError(409, 'stale', item.row);
        }
        try {
          assertLessonsRetained(item.kind, doc, current.doc, approved.get(id)?.doc);
        } catch (err) {
          if (err instanceof WorkflowError) throw new ImportAcceptError(409, err.code, item.row);
          throw err;
        }
      }
    }
    const hasAssets = selected.some(({ row }) => assets?.images[row] || assets?.audio[row]);
    const files = hasAssets ? (await readZip(await readSource(storage.blob, jobId, 'zip'))).files : undefined;
    const assetBytes = (path: string, row: number) => {
      const bytes = files?.get(path);
      if (!bytes) throw new ImportAcceptError(409, 'import_expired', row);
      return bytes;
    };
    const drafts: string[] = [];
    const approvedMedia: string[] = [];
    const audio: { id: string; text: string }[] = [];
    for (const { item, id, doc } of documents) {
      const oldDraft = editing.get(id);
      if (oldDraft) {
        await tx.update(contentEntries).set({ status: 'superseded' })
          .where(and(eq(contentEntries.id, id), eq(contentEntries.rev, oldDraft.rev)));
      }
      const image = assets?.images[item.row];
      const previous = approved.get(id);
      let autoApprove = false;
      if (image) {
        const file = await storeImage(storage.blob, assetBytes(image, item.row), 'webp', storage.capBytes);
        autoApprove = !previous || file === (previous.doc as { file?: string }).file;
        Object.assign(doc, { file, reviewed: autoApprove });
        if (autoApprove) {
          if (previous) {
            await tx.update(contentEntries).set({ status: 'superseded' })
              .where(and(eq(contentEntries.id, id), eq(contentEntries.rev, previous.rev)));
          }
          approvedMedia.push(id);
        } else {
          drafts.push(id);
        }
      } else {
        drafts.push(id);
      }
      await tx.insert(contentEntries).values({
        id, kind: item.kind, doc, rev: (latest.get(id)?.rev ?? 0) + 1, origin: importOrigin(format), editedBy: actorId, editedAt: now,
        ...(autoApprove ? { status: 'approved' as const, reviewedBy: actorId, reviewedAt: now, deprecated: previous?.deprecated } : { status: 'draft' as const }),
      });
      const wav = assets?.audio[item.row];
      if (wav) {
        const entry = await saveAudioUpload(tx, storage.blob, assetBytes(wav.path, item.row), wav.input, storage.capBytes, now, {
          actorUserId: actorId, actorKind: audit.actorKind, ipHash: audit.ipHash, userAgent: audit.userAgent,
        });
        audio.push({ id: entry.id, text: entry.text });
      }
    }
    const accepted = { drafts, ...(approvedMedia.length ? { approvedMedia } : {}), ...(audio.length ? { audio } : {}) };
    await tx.update(contentJobs).set({ status: 'accepted', result: accepted, updatedAt: now }).where(eq(contentJobs.id, jobId));
    return { accepted, deleteZip: assets !== undefined };
  });
}
