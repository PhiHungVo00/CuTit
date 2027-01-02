import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { BUNDLED, BUNDLED_PITCH_REFERENCES, CULTURE_CARDS, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, ROLEPLAY_SCENARIOS, TONE_SETS, type ContentBundle } from '@vietlearning/content';
import { PLACEMENT_QUESTIONS } from '@vietlearning/content/placement-server';
import { APP_PAGES, appPageBaseHash, isGuardedAppPage } from '@vietlearning/content/pages';
import { AudioPackSchema } from '@vietlearning/contracts/api';
import {
  AppPageSchema, AUTHORING_CONTENT_KINDS, CONTENT_KINDS, CultureCardSchema, DialectEntrySchema,
  HonorificPairSchema, PitchReferenceSchema, PlacementBankQuestionSchema, RoleplayScenarioSchema, ToneSetFieldsSchema, type AuthoringContentKind,
} from '@vietlearning/contracts/course';
import { inArray, sql } from 'drizzle-orm';
import { schema, type Db } from '../../db/client.js';
import type { BlobStore } from '../blob/BlobStore.js';
import { bundleEntries } from './refs.js';
import { maxNumericId } from './repo.js';

const { contentEntries, contentIdSeq, contentAudio } = schema;

export interface SeedResult {
  skipped: boolean;
  entries: number;
  audio: number;
}

const BATCH = 200;

export interface BundledSeedEntry {
  kind: AuthoringContentKind;
  id: string;
  doc: unknown;
}

/** Dựng danh sách mục nội dung người học đóng sẵn đúng định dạng như `seedLearnerContent`. */
export function buildBundledLearnerEntries(reviewed = false): BundledSeedEntry[] {
  const raw = [
    ...ROLEPLAY_SCENARIOS.map((item) => ({ kind: 'roleplay_scenario' as const, doc: RoleplayScenarioSchema.parse({ ...item, reviewed }) })),
    ...CULTURE_CARDS.map((item) => ({ kind: 'culture_card' as const, doc: CultureCardSchema.parse({ ...item, reviewed }) })),
    ...HONORIFIC_PAIRS_20.map((item) => ({ kind: 'honorific_pair' as const, doc: HonorificPairSchema.parse({ ...item, reviewed }) })),
    ...DIALECT_DICTIONARY.map((item) => ({ kind: 'dialect_entry' as const, doc: DialectEntrySchema.parse({ ...item, reviewed }) })),
    ...PLACEMENT_QUESTIONS.map((item) => ({ kind: 'placement_question' as const, doc: PlacementBankQuestionSchema.parse({ ...item, reviewed }) })),
    ...TONE_SETS.map((item) => ({ kind: 'tone_set' as const, doc: ToneSetFieldsSchema.parse({ ...item, reviewed }) })),
    ...BUNDLED_PITCH_REFERENCES.map((item) => ({ kind: 'pitch_reference' as const, doc: PitchReferenceSchema.parse({ ...item, reviewed }) })),
    ...APP_PAGES.map((item) => ({
      kind: 'app_page' as const,
      doc: AppPageSchema.parse({
        ...item,
        ...(isGuardedAppPage(item.id) ? { baseHash: appPageBaseHash(item) } : {}),
        reviewed,
      }),
    })),
  ];
  return raw.map(({ kind, doc }) => ({ kind, id: doc.id, doc }));
}

/** Nạp bản gốc vào kho soạn, kể cả DB đã có khóa học. Giữ bản đã có; báo lỗi nếu mã bị loại khác chiếm. */
export async function seedLearnerContent(db: Db, now = new Date()): Promise<number> {
  const rows = buildBundledLearnerEntries(false).map(({ kind, id, doc }) => ({
    id, kind, doc, rev: 1, status: 'draft' as const, origin: 'seed' as const, editedAt: now,
  }));
  if (!rows.length) return 0;
  const byId = new Map(rows.map((row) => [row.id, row]));
  if (byId.size !== rows.length) throw new Error('Trùng mã trong dữ liệu gốc nội dung người học.');
  return db.transaction(async (tx) => {
    const existing = await tx
      .selectDistinct({ id: contentEntries.id, kind: contentEntries.kind })
      .from(contentEntries)
      .where(inArray(contentEntries.id, [...byId.keys()]));
    const conflicts = existing
      .filter((row) => byId.get(row.id)!.kind !== row.kind)
      .map((row) => `${row.id} (${row.kind} ≠ ${byId.get(row.id)!.kind})`);
    if (conflicts.length) throw new Error(`Trùng mã khi nạp nội dung người học: ${conflicts.join(', ')}`);
    const inserted = await tx.insert(contentEntries).values(rows).onConflictDoNothing().returning({ id: contentEntries.id });
    const ids = [...byId.keys()];
    const seqs = AUTHORING_CONTENT_KINDS
      .filter((kind): kind is Exclude<AuthoringContentKind, 'course'> => kind !== 'course')
      .map((kind) => ({ kind, next: maxNumericId(kind, ids) + 1 }))
      .filter((seq) => seq.next > 1);
    if (seqs.length) {
      await tx.insert(contentIdSeq).values(seqs).onConflictDoUpdate({
        target: contentIdSeq.kind,
        set: { next: sql`greatest(${contentIdSeq.next}, excluded.next)` },
      });
    }
    return inserted.length;
  });
}

/**
 * Nạp nội dung viết tay vào DB: mỗi mục một dòng rev 1, `origin: 'seed'`. Mục `reviewed: false` thành `draft`,
 * còn lại `approved`; thêm mục `course` đã duyệt giữ thứ tự unit. DB đã có mục thì bỏ qua (chạy lại không nhân đôi).
 * Âm thanh: nếu truyền `audio`, chép các tệp .wav mà gói âm thanh hiện có trỏ tới vào kho tệp (`content/audio/<sha256>.wav`).
 */
export async function seedFromBundled(
  db: Db,
  opts: { bundle?: ContentBundle; now?: Date; blob?: BlobStore; audioDir?: string } = {}
): Promise<SeedResult> {
  const bundle = opts.bundle ?? BUNDLED;
  const now = opts.now ?? new Date();
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(contentEntries)
    .where(inArray(contentEntries.kind, [...CONTENT_KINDS]));
  if (n > 0) return { skipped: true, entries: 0, audio: 0 };

  const entries = bundleEntries(bundle).filter(({ kind }) => (CONTENT_KINDS as readonly string[]).includes(kind));
  const rows = entries.map((e) => ({
    id: e.id,
    kind: e.kind,
    rev: 1,
    status: ((e.doc as { reviewed?: boolean }).reviewed === false ? 'draft' : 'approved') as 'draft' | 'approved',
    origin: 'seed' as const,
    doc: e.doc,
    editedAt: now,
    reviewedAt: (e.doc as { reviewed?: boolean }).reviewed === false ? null : now
  }));
  await db.transaction(async (tx) => {
    for (let i = 0; i < rows.length; i += BATCH) await tx.insert(contentEntries).values(rows.slice(i, i + BATCH));
    const existingIds = (await tx.selectDistinct({ id: contentEntries.id }).from(contentEntries)).map((r) => r.id);
    const seqs = CONTENT_KINDS.filter((kind) => kind !== 'course').map((kind) => ({
      kind,
      next: maxNumericId(kind, existingIds) + 1
    }));
    await tx.insert(contentIdSeq).values(seqs).onConflictDoUpdate({
      target: contentIdSeq.kind,
      set: { next: sql`greatest(${contentIdSeq.next}, excluded.next)` },
    });
  });

  const audio = opts.blob && opts.audioDir ? await seedAudio(db, opts.blob, opts.audioDir, now) : 0;
  return { skipped: false, entries: rows.length, audio };
}

/** Chép âm thanh dựng sẵn vào kho tệp + `content_audio`; mỗi (văn bản, miền) một dòng `approved`. */
export async function seedAudio(db: Db, blob: BlobStore, audioDir: string, now: Date): Promise<number> {
  let names: string[];
  try {
    names = await readdir(join(audioDir, 'packs'));
  } catch {
    return 0;
  }
  const seen = new Set<string>();
  let count = 0;
  for (const name of names.sort()) {
    if (!name.endsWith('.json')) continue;
    const pack = AudioPackSchema.safeParse(JSON.parse(await readFile(join(audioDir, 'packs', name), 'utf8')));
    if (!pack.success) continue;
    for (const [text, key] of Object.entries(pack.data.items)) {
      const id = `${pack.data.dialect}\u0000${text}`;
      if (seen.has(id)) continue;
      let wav: Buffer;
      try {
        wav = await readFile(join(audioDir, `${key}.wav`));
      } catch {
        continue;
      }
      seen.add(id);
      const sha = createHash('sha256').update(wav).digest('hex');
      const blobKey = `content/audio/${sha}.wav`;
      if (!(await blob.exists(blobKey))) await blob.put(blobKey, Readable.from(wav), { contentType: 'audio/wav', maxBytes: wav.length + 1 });
      await db
        .insert(contentAudio)
        .values({ text, dialect: pack.data.dialect, blobKey, sha256: sha, status: 'approved', origin: 'seed', createdAt: now })
        .onConflictDoNothing();
      count += 1;
    }
  }
  return count;
}
