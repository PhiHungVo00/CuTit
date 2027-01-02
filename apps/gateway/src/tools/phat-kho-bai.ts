/**
 * Công cụ phát hành nội dung đóng sẵn trong gói Gateway đang chạy lên kho bài DB (issue #677).
 *
 * Cách dùng:
 *   node dist/tools/phat-kho-bai.js thu                       (mặc định: chạy thử, không ghi DB/kho tệp)
 *   node dist/tools/phat-kho-bai.js ghi <baseVersion> <hash>  (chỉ ghi khi bản mới nhất và mã băm kế hoạch khớp)
 *
 * An toàn:
 * - Chạy trong MỘT transaction, khóa `content_releases` và `content_entries` ở chế độ SHARE ROW EXCLUSIVE.
 * - Chạy thử rollback toàn bộ và thay `put`/`delete` của kho tệp bằng no-op.
 * - Từ chối nếu DB hiện tại khác bản phát hành mới nhất hoặc có lỗi.
 * - Chỉ thay mục khóa học (`CONTENT_KINDS`) có bản mới nhất là `approved`, `origin = 'seed'` và chưa có bản nào có `editedBy` khác null; bỏ qua mục do quản trị/AI sửa (`non_seed_origin`, `admin_edited`), có bản nháp mới hơn, hoặc nội dung người học (`LEARNER_CONTENT_KINDS`, kể cả `app_page` — báo `needs_review`).
 * - Không bao giờ xóa hay ngừng dùng mục nào; chỉ thêm mục khóa học đóng sẵn còn thiếu ở trạng thái `approved`, `origin = 'seed'`.
 * - Mã thoát: 0 thành công, 1 lỗi trước commit (đã rollback), 2 sai tham số, 3 ĐÃ commit nhưng kiểm sau commit thất bại.
 * - Giữ nguyên mọi cặp khóa/giá trị cũ trong `audioMap`; thiếu âm thanh cho văn bản mới thì hủy.
 * - Chỉ in mã mục, số lượng, phiên bản, văn bản bài học; lỗi DB đi qua `redactDbErrorText`; không in cấu hình/env.
 */
import { realpathSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  BUNDLED,
  getContentSource,
  isIntroUnit,
  packDialect,
  setContentSource,
  speakableTexts,
  type ContentBundle,
} from '@vietlearning/content';
import { AudioPackSchema, DialectSchema, type ReleasePreview } from '@vietlearning/contracts/api';
import { CONTENT_KINDS, LEARNER_CONTENT_KINDS, type AuthoringContentKind, type ContentManifest } from '@vietlearning/contracts/course';
import { loadConfig } from '../config.js';
import { createDbProvider, schema, type Db } from '../db/client.js';
import { redactDbErrorText } from '../lib/dbErrorRedact.js';
import type { Tx } from '../services/admin/audit.js';
import { createBlobStore, type BlobStore } from '../services/blob/index.js';
import type { AudioMap } from '../services/content/audioPacks.js';
import { sha256, stableStringify } from '../services/content/hash.js';
import { activeCourseBundle, latestRelease, previewRelease, publish } from '../services/content/publish.js';
import { bundleEntries } from '../services/content/refs.js';
import { loadApproved, maxNumericId, type EntryRow } from '../services/content/repo.js';
import { buildBundledLearnerEntries, type BundledSeedEntry } from '../services/content/seed.js';
import { KEY_RE } from '../services/tts/audioStore.js';

const { contentEntries, contentIdSeq, contentAudio } = schema;

const BASE_VERSION_RE = /^[1-9][0-9]{0,8}$/;
const PLAN_HASH_RE = /^[0-9a-f]{16}$/;
const BATCH = 200;
const USAGE = 'Cách dùng: phat-kho-bai <thu | ghi <baseVersion> <planHash>>';
const COURSE_KIND_SET: ReadonlySet<string> = new Set(CONTENT_KINDS);
const LEARNER_KIND_SET: ReadonlySet<string> = new Set(LEARNER_CONTENT_KINDS);

const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const entryKey = (kind: string, id: string) => `${kind}:${id}`;

export type PhatKhoBaiMode =
  | { mode: 'thu' }
  | { mode: 'ghi'; baseVersion: number; planHash: string };

export type ChangePlanItem =
  | { action: 'add'; kind: AuthoringContentKind; id: string; toRev: 1; doc: unknown }
  | { action: 'replace'; kind: AuthoringContentKind; id: string; fromRev: number; toRev: number; doc: unknown };

export interface SkippedItem {
  kind: AuthoringContentKind;
  id: string;
  reason: 'non_seed_origin' | 'admin_edited' | 'newer_rev' | 'no_approved' | 'deprecated' | 'unreviewed_bundled' | 'needs_review';
  origin?: string;
  latestStatus?: string;
  latestRev?: number;
}

export interface AddedAudioItem {
  group: string;
  text: string;
  key: string;
  source: 'reused_audio_map' | 'content_audio' | 'tts_audio_dir' | 'content_audio_intro_north';
}

export interface MissingAudioItem {
  group: string;
  text: string;
}

export interface PhatKhoBaiOptions {
  db: Db;
  blob: BlobStore;
  bundle?: ContentBundle;
  learnerEntries?: BundledSeedEntry[];
  audioDir?: string;
  mediaDir?: string;
  port?: number;
  now?: () => Date;
  /** `null` để bỏ qua kiểm manifest HTTP (chỉ dùng trong test cô lập không mở cổng). */
  manifestUrl?: string | null;
  fetchImpl?: typeof fetch;
  out?: (line: string) => void;
}

export interface PhatKhoBaiResult {
  code: number;
  ok: boolean;
  mode: 'thu' | 'ghi';
  baseVersion?: number;
  newVersion?: number;
  planHash?: string;
  noChanges?: boolean;
  changes?: ChangePlanItem[];
  skipped?: SkippedItem[];
  addedAudio?: AddedAudioItem[];
  missingAudio?: MissingAudioItem[];
  error?: string;
}

class AbortPlanError extends Error {
  constructor(
    readonly code: number,
    readonly detail: string,
    readonly extra: Partial<PhatKhoBaiResult> = {},
  ) {
    super(detail);
  }
}

class DryRunRollback extends Error {
  constructor(readonly result: PhatKhoBaiResult) {
    super('DRY_RUN_ROLLBACK');
  }
}

export function parsePhatKhoBaiArgs(argv: string[]): { ok: true; parsed: PhatKhoBaiMode } | { ok: false; error: string } {
  if (argv.length === 0 || (argv.length === 1 && argv[0] === 'thu')) {
    return { ok: true, parsed: { mode: 'thu' } };
  }
  if (argv.length === 3 && argv[0] === 'ghi') {
    const [, baseRaw, hashRaw] = argv;
    if (!BASE_VERSION_RE.test(baseRaw) || !PLAN_HASH_RE.test(hashRaw)) {
      return { ok: false, error: `Tham số ghi không hợp lệ. ${USAGE}` };
    }
    return {
      ok: true,
      parsed: {
        mode: 'ghi',
        baseVersion: Number(baseRaw),
        planHash: hashRaw,
      },
    };
  }
  return { ok: false, error: USAGE };
}

function createDryRunBlob(real: BlobStore): BlobStore {
  return {
    async put(_key, src, _o) {
      let bytes = 0;
      for await (const chunk of src) {
        bytes += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.byteLength;
      }
      return { bytes };
    },
    get: (key, range) => real.get(key, range),
    exists: (key) => real.exists(key),
    async delete(_key) {
      // Chạy thử: không xóa tệp khỏi kho.
    },
    totalBytes: (prefix, options) => real.totalBytes(prefix, options),
    ...(real.listKeys ? { listKeys: (prefix: string) => real.listKeys!(prefix) } : {}),
  };
}

function buildBundledEntries(bundle: ContentBundle, learnerEntries: BundledSeedEntry[]): BundledSeedEntry[] {
  const courseEntries = bundleEntries(bundle).filter(({ kind }) => COURSE_KIND_SET.has(kind));
  const combined = [...courseEntries, ...learnerEntries];
  const seen = new Map<string, AuthoringContentKind>();
  for (const item of combined) {
    const prevKind = seen.get(item.id);
    if (prevKind) {
      throw new AbortPlanError(1, `Trùng mã trong dữ liệu đóng sẵn: ${item.id} (${prevKind} ≠ ${item.kind})`);
    }
    seen.set(item.id, item.kind);
  }
  return combined.sort((a, b) => cmpStr(a.kind, b.kind) || cmpStr(a.id, b.id));
}

function hasPreviewChanges(preview: ReleasePreview): boolean {
  return (
    preview.errors.length > 0 ||
    preview.changedUnits.length > 0 ||
    preview.added.length > 0 ||
    preview.deprecated.length > 0 ||
    preview.sharedChanged ||
    Boolean(preview.appPagesChanged)
  );
}

function formatPreviewSummary(preview: ReleasePreview): string {
  const parts: string[] = [];
  if (preview.errors.length) parts.push(`lỗi=${preview.errors.length}`);
  if (preview.changedUnits.length) parts.push(`chương đổi=[${preview.changedUnits.map((u) => u.id).join(', ')}]`);
  if (preview.added.length) parts.push(`thêm=[${preview.added.slice(0, 20).map((x) => x.id).join(', ')}${preview.added.length > 20 ? ', …' : ''}]`);
  if (preview.deprecated.length) parts.push(`ngừng dùng=[${preview.deprecated.slice(0, 20).map((x) => x.id).join(', ')}${preview.deprecated.length > 20 ? ', …' : ''}]`);
  if (preview.sharedChanged) parts.push('gói chung đổi');
  if (preview.appPagesChanged) parts.push('trang app đổi');
  return parts.join('; ');
}

function computePlanHash(baseVersion: number, changes: ChangePlanItem[], addedAudio: AddedAudioItem[]): string {
  const sortedChanges = [...changes]
    .sort((a, b) => cmpStr(a.kind, b.kind) || cmpStr(a.id, b.id))
    .map((c) => (
      c.action === 'replace'
        ? { action: c.action, kind: c.kind, id: c.id, fromRev: c.fromRev, toRev: c.toRev, doc: c.doc }
        : { action: c.action, kind: c.kind, id: c.id, toRev: c.toRev, doc: c.doc }
    ));
  const sortedAudio = [...addedAudio]
    .sort((a, b) => cmpStr(a.group, b.group) || cmpStr(a.text, b.text))
    .map((a) => ({ group: a.group, text: a.text, key: a.key }));
  return sha256(stableStringify({ baseVersion, changes: sortedChanges, addedAudio: sortedAudio })).slice(0, 16);
}

async function loadBundledAudioIndex(audioDir: string | undefined): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!audioDir) return out;
  let names: string[];
  try {
    names = (await readdir(join(audioDir, 'packs'))).filter((name) => name.endsWith('.json')).sort(cmpStr);
  } catch {
    return out;
  }
  for (const name of names) {
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(join(audioDir, 'packs', name), 'utf8'));
    } catch {
      continue;
    }
    const pack = AudioPackSchema.safeParse(raw);
    if (!pack.success) continue;
    for (const text of Object.keys(pack.data.items).sort(cmpStr)) {
      const key = pack.data.items[text];
      const lookup = JSON.stringify([pack.data.dialect, text]);
      if (out.has(lookup)) continue;
      try {
        const info = await stat(join(audioDir, `${key}.wav`));
        if (info.isFile() && info.size > 44) out.set(lookup, key);
      } catch {
        // Thiếu tệp .wav hợp lệ trên đĩa thì bỏ qua.
      }
    }
  }
  return out;
}

async function buildNextAudioMap(
  tx: Tx,
  prevAudioMap: AudioMap,
  bundle: ContentBundle,
  audioDir: string | undefined,
): Promise<{ audioMap: AudioMap; addedAudio: AddedAudioItem[]; missingAudio: MissingAudioItem[] }> {
  const nextAudioMap: AudioMap = {};
  for (const group of Object.keys(prevAudioMap)) {
    const items = prevAudioMap[group];
    if (items && typeof items === 'object') nextAudioMap[group] = { ...items };
  }

  // Nguồn 1: dùng lại tệp của cùng văn bản từ nhóm khác cùng miền trong bản đồ âm thanh cũ.
  const reuseByDialectText = new Map<string, string>();
  for (const group of Object.keys(prevAudioMap).sort(cmpStr)) {
    const dash = group.lastIndexOf('-');
    if (dash <= 0) continue;
    const dialect = group.slice(dash + 1);
    const items = prevAudioMap[group];
    if (!items || typeof items !== 'object') continue;
    for (const text of Object.keys(items).sort(cmpStr)) {
      const key = items[text];
      if (typeof key !== 'string' || !KEY_RE.test(key)) continue;
      const lookup = JSON.stringify([dialect, text]);
      if (!reuseByDialectText.has(lookup)) reuseByDialectText.set(lookup, key);
    }
  }

  // Nguồn 2: bảng content_audio đã duyệt (cùng nguồn buildAudioMap dùng).
  const audioRows = await tx
    .select({ text: contentAudio.text, dialect: contentAudio.dialect, key: contentAudio.sha256 })
    .from(contentAudio)
    .where(eq(contentAudio.status, 'approved'));
  const approvedByDialectText = new Map<string, string>();
  for (const row of audioRows) {
    if (KEY_RE.test(row.key)) approvedByDialectText.set(JSON.stringify([row.dialect, row.text]), row.key);
  }

  // Nguồn 3: tệp .wav đã có sẵn trong TTS_AUDIO_DIR/packs/*.json (chỉ đọc, không ghi).
  const bundledAudioByDialectText = await loadBundledAudioIndex(audioDir);

  const addedAudio: AddedAudioItem[] = [];
  const missingAudio: MissingAudioItem[] = [];
  const active = activeCourseBundle(bundle);
  const previous = getContentSource();
  setContentSource(active);
  try {
    for (const unit of active.course.units) {
      for (const dialect of DialectSchema.options) {
        if (packDialect(unit, dialect) !== dialect) continue;
        const group = `${unit.id}-${dialect}`;
        for (const text of speakableTexts(unit.id, dialect)) {
          if (Object.hasOwn(nextAudioMap, group) && Object.hasOwn(nextAudioMap[group], text)) {
            continue;
          }
          const sameRegionKey = JSON.stringify([dialect, text]);
          let foundKey = reuseByDialectText.get(sameRegionKey);
          let source: AddedAudioItem['source'] = 'reused_audio_map';
          if (!foundKey) {
            foundKey = approvedByDialectText.get(sameRegionKey);
            source = 'content_audio';
          }
          if (!foundKey) {
            foundKey = bundledAudioByDialectText.get(sameRegionKey);
            source = 'tts_audio_dir';
          }
          if (!foundKey && isIntroUnit(unit) && dialect !== 'north') {
            foundKey = approvedByDialectText.get(JSON.stringify(['north', text]));
            source = 'content_audio_intro_north';
          }
          if (foundKey) {
            (nextAudioMap[group] ??= {})[text] = foundKey;
            addedAudio.push({ group, text, key: foundKey, source });
          } else {
            missingAudio.push({ group, text });
          }
        }
      }
    }
  } finally {
    setContentSource(previous);
  }
  addedAudio.sort((a, b) => cmpStr(a.group, b.group) || cmpStr(a.text, b.text));
  missingAudio.sort((a, b) => cmpStr(a.group, b.group) || cmpStr(a.text, b.text));
  return { audioMap: nextAudioMap, addedAudio, missingAudio };
}

function verifyOldAudioUnchanged(prevAudioMap: AudioMap, nextAudioMap: AudioMap): string | null {
  for (const group of Object.keys(prevAudioMap)) {
    const oldItems = prevAudioMap[group];
    if (!oldItems || typeof oldItems !== 'object') continue;
    if (!Object.hasOwn(nextAudioMap, group) || !nextAudioMap[group]) {
      return `Nhóm âm thanh cũ bị mất: ${group}`;
    }
    for (const text of Object.keys(oldItems)) {
      if (!Object.hasOwn(nextAudioMap[group], text) || nextAudioMap[group][text] !== oldItems[text]) {
        return `Khóa âm thanh cũ bị thay đổi: ${group} | ${text}`;
      }
    }
  }
  return null;
}

async function verifyChangedDocs(db: Db | Tx, changes: ChangePlanItem[]): Promise<string | null> {
  if (!changes.length) return null;
  const ids = [...new Set(changes.map((c) => c.id))];
  const rows = await db
    .select({ id: contentEntries.id, kind: contentEntries.kind, rev: contentEntries.rev, doc: contentEntries.doc })
    .from(contentEntries)
    .where(and(inArray(contentEntries.id, ids), eq(contentEntries.status, 'approved')));
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const change of changes) {
    const row = byId.get(change.id);
    if (!row) return `Thiếu bản approved sau phát hành cho ${entryKey(change.kind, change.id)}`;
    if (row.rev !== change.toRev) {
      return `Số bản sau phát hành không khớp cho ${entryKey(change.kind, change.id)} (${row.rev} ≠ ${change.toRev})`;
    }
    if (stableStringify(row.doc) !== stableStringify(change.doc)) {
      return `Nội dung sau phát hành không khớp bản đóng sẵn cho ${entryKey(change.kind, change.id)}`;
    }
  }
  return null;
}

async function verifyManifestHttp(
  url: string,
  expectedVersion: number,
  fetchImpl: typeof fetch,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  let lastReason = 'không kết nối được';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetchImpl(url, {
        headers: { 'cache-control': 'no-cache' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        lastReason = `HTTP ${res.status}`;
      } else {
        const data = (await res.json()) as Partial<ContentManifest>;
        if (typeof data?.version === 'number' && data.version === expectedVersion) {
          return { ok: true };
        }
        lastReason = `phiên bản trả về là ${String(data?.version)}, mong đợi ${expectedVersion}`;
      }
    } catch (err) {
      lastReason = redactDbErrorText(err);
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return { ok: false, reason: lastReason };
}

function logLines(out: (line: string) => void, result: {
  mode: 'thu' | 'ghi';
  baseVersion: number;
  changes: ChangePlanItem[];
  skipped: SkippedItem[];
  addedAudio: AddedAudioItem[];
  planHash?: string;
  excludedCount?: number;
}) {
  const replaced = result.changes.filter((c) => c.action === 'replace');
  const added = result.changes.filter((c) => c.action === 'add');
  out(`Chế độ: ${result.mode === 'thu' ? 'CHẠY THỬ (thu - không ghi dữ liệu)' : 'GHI THẬT (ghi)'}`);
  out(`Phiên bản gốc: ${result.baseVersion}`);
  if (result.planHash) out(`planHash: ${result.planHash}`);
  out(`Thay thế (seed): ${replaced.length}`);
  for (const c of replaced) {
    if (c.action === 'replace') out(`  - [thay] ${entryKey(c.kind, c.id)} (rev ${c.fromRev} -> ${c.toRev})`);
  }
  out(`Thêm mới (seed): ${added.length}`);
  for (const c of added) {
    out(`  - [thêm] ${entryKey(c.kind, c.id)} (rev ${c.toRev})`);
  }
  out(`Bỏ qua: ${result.skipped.length}`);
  for (const s of result.skipped) {
    const extra = [
      s.origin ? `origin=${s.origin}` : '',
      s.latestStatus ? `latest=${s.latestStatus}` : '',
      s.latestRev !== undefined ? `rev=${s.latestRev}` : '',
    ].filter(Boolean).join(', ');
    out(`  - [bỏ qua] ${entryKey(s.kind, s.id)} (${s.reason}${extra ? `: ${extra}` : ''})`);
  }
  out(`Âm thanh mới thêm vào audioMap: ${result.addedAudio.length}`);
  for (const a of result.addedAudio) {
    out(`  - [audio] ${a.group} | ${a.text} (${a.source})`);
  }
  if (result.excludedCount && result.excludedCount > 0) {
    out(`Lưu ý: có ${result.excludedCount} mục bị loại vì tham chiếu mục chưa duyệt.`);
  }
}

export async function runPhatKhoBai(argv: string[], opts: PhatKhoBaiOptions): Promise<PhatKhoBaiResult> {
  const out = opts.out ?? ((line: string) => console.log(line));
  const parsedArgs = parsePhatKhoBaiArgs(argv);
  if (!parsedArgs.ok) {
    return { code: 2, ok: false, mode: 'thu', error: parsedArgs.error };
  }
  const args = parsedArgs.parsed;
  const now = (opts.now ?? (() => new Date()))();
  const bundle = opts.bundle ?? BUNDLED;
  const learnerEntries = opts.learnerEntries ?? buildBundledLearnerEntries(true);
  const targetBlob = args.mode === 'thu' ? createDryRunBlob(opts.blob) : opts.blob;
  const mediaDir = opts.mediaDir;
  const audioDir = opts.audioDir;

  let bundledEntries: BundledSeedEntry[];
  try {
    bundledEntries = buildBundledEntries(bundle, learnerEntries);
  } catch (err) {
    if (err instanceof AbortPlanError) return { code: err.code, ok: false, mode: args.mode, error: err.detail };
    throw err;
  }

  let committedInfo: {
    baseVersion: number;
    newVersion: number;
    planHash: string;
    changes: ChangePlanItem[];
    skipped: SkippedItem[];
    addedAudio: AddedAudioItem[];
    prevAudioMap: AudioMap;
  } | null = null;

  try {
    const txResult = await opts.db.transaction(async (tx) => {
      // Giữ thứ tự khóa khớp publish.ts (content_releases trước) để tránh deadlock với trang quản trị.
      await tx.execute(sql`lock table ${schema.contentReleases} in share row exclusive mode`);
      await tx.execute(sql`lock table ${contentEntries} in share row exclusive mode`);

      const prev = await latestRelease(tx);
      if (!prev) {
        throw new AbortPlanError(1, 'Chưa có bản phát hành nào trong DB; hãy khởi tạo bằng content:seed trước.');
      }
      const baseVersion = prev.version;
      if (args.mode === 'ghi' && baseVersion !== args.baseVersion) {
        throw new AbortPlanError(
          1,
          `Phiên bản hiện tại (${baseVersion}) khác baseVersion yêu cầu (${args.baseVersion}). Hãy chạy thu lại.`,
          { baseVersion },
        );
      }

      const beforePreview = await previewRelease(tx as unknown as Db, { blob: targetBlob, mediaDir });
      if (hasPreviewChanges(beforePreview)) {
        throw new AbortPlanError(
          1,
          `DB hiện tại đang khác bản phát hành mới nhất (${baseVersion}) hoặc có lỗi: ${formatPreviewSummary(beforePreview)}. Dừng để không ghi đè nội dung chưa phát hành.`,
          { baseVersion },
        );
      }

      const existingRows = await tx.select().from(contentEntries);
      const rowsById = new Map<string, EntryRow[]>();
      for (const row of existingRows) {
        const list = rowsById.get(row.id) ?? [];
        list.push(row);
        rowsById.set(row.id, list);
      }
      for (const list of rowsById.values()) {
        list.sort((a, b) => b.rev - a.rev);
      }

      const changes: ChangePlanItem[] = [];
      const skipped: SkippedItem[] = [];
      const conflicts: string[] = [];

      for (const item of bundledEntries) {
        const rows = rowsById.get(item.id) ?? [];
        const docReviewed = (item.doc as { reviewed?: boolean } | null)?.reviewed;
        const isLearner = LEARNER_KIND_SET.has(item.kind) || !COURSE_KIND_SET.has(item.kind);

        if (rows.length === 0) {
          // Nội dung người học (kể cả app_page) phải qua duyệt ở trang quản trị, công cụ này không tự thêm.
          if (isLearner) {
            skipped.push({ kind: item.kind, id: item.id, reason: 'needs_review' });
            continue;
          }
          if (docReviewed === false) {
            skipped.push({ kind: item.kind, id: item.id, reason: 'unreviewed_bundled' });
            continue;
          }
          changes.push({ action: 'add', kind: item.kind, id: item.id, toRev: 1, doc: item.doc });
          continue;
        }

        const kindMismatch = rows.find((r) => r.kind !== item.kind);
        if (kindMismatch) {
          conflicts.push(`${item.id} (${kindMismatch.kind} ≠ ${item.kind})`);
          continue;
        }

        const latest = rows[0];
        const approved = rows.find((r) => r.status === 'approved');
        if (!approved) {
          skipped.push({
            kind: item.kind,
            id: item.id,
            reason: 'no_approved',
            origin: latest.origin,
            latestStatus: latest.status,
            latestRev: latest.rev,
          });
          continue;
        }
        if (approved.deprecated) {
          skipped.push({
            kind: item.kind,
            id: item.id,
            reason: 'deprecated',
            origin: approved.origin,
            latestStatus: latest.status,
            latestRev: latest.rev,
          });
          continue;
        }
        if (stableStringify(approved.doc) === stableStringify(item.doc)) {
          continue;
        }
        if (isLearner) {
          skipped.push({
            kind: item.kind,
            id: item.id,
            reason: 'needs_review',
            origin: approved.origin,
            latestStatus: latest.status,
            latestRev: latest.rev,
          });
          continue;
        }
        if (latest.rev !== approved.rev || latest.status !== 'approved') {
          skipped.push({
            kind: item.kind,
            id: item.id,
            reason: 'newer_rev',
            origin: latest.origin,
            latestStatus: latest.status,
            latestRev: latest.rev,
          });
          continue;
        }
        if (approved.origin !== 'seed') {
          skipped.push({
            kind: item.kind,
            id: item.id,
            reason: 'non_seed_origin',
            origin: approved.origin,
            latestStatus: latest.status,
            latestRev: latest.rev,
          });
          continue;
        }
        // Sửa nháp seed qua quy trình quản trị giữ nguyên origin='seed', chỉ đặt editedBy.
        if (rows.some((r) => r.editedBy !== null)) {
          skipped.push({
            kind: item.kind,
            id: item.id,
            reason: 'admin_edited',
            origin: approved.origin,
            latestStatus: latest.status,
            latestRev: latest.rev,
          });
          continue;
        }
        if (docReviewed === false) {
          skipped.push({ kind: item.kind, id: item.id, reason: 'unreviewed_bundled' });
          continue;
        }
        changes.push({
          action: 'replace',
          kind: item.kind,
          id: item.id,
          fromRev: approved.rev,
          toRev: latest.rev + 1,
          doc: item.doc,
        });
      }

      if (conflicts.length > 0) {
        throw new AbortPlanError(1, `Xung đột loại mục với dữ liệu đang có trong DB: ${conflicts.join(', ')}`, { baseVersion });
      }

      if (changes.length === 0) {
        logLines(out, { mode: args.mode, baseVersion, changes, skipped, addedAudio: [] });
        if (args.mode === 'ghi') {
          throw new AbortPlanError(1, 'Không có mục nào cần cập nhật hoặc thêm mới; hủy ghi.', { baseVersion, skipped });
        }
        out('Không có mục mới hoặc thay đổi cần phát hành.');
        throw new DryRunRollback({
          code: 0,
          ok: true,
          mode: 'thu',
          baseVersion,
          noChanges: true,
          changes,
          skipped,
          addedAudio: [],
        });
      }

      // Áp dụng thay đổi trong transaction hiện tại (chế độ thu sẽ rollback toàn bộ ở cuối).
      const added = changes.filter((c): c is Extract<ChangePlanItem, { action: 'add' }> => c.action === 'add');
      const replaced = changes.filter((c): c is Extract<ChangePlanItem, { action: 'replace' }> => c.action === 'replace');

      for (const c of replaced) {
        await tx
          .update(contentEntries)
          .set({ status: 'superseded' })
          .where(and(eq(contentEntries.id, c.id), eq(contentEntries.rev, c.fromRev), eq(contentEntries.status, 'approved')));
        await tx.insert(contentEntries).values({
          id: c.id,
          kind: c.kind,
          rev: c.toRev,
          status: 'approved',
          origin: 'seed',
          doc: c.doc,
          editedBy: null,
          editedAt: now,
          reviewedBy: null,
          reviewedAt: now,
        });
      }

      if (added.length > 0) {
        const addRows = added.map((c) => ({
          id: c.id,
          kind: c.kind,
          rev: 1,
          status: 'approved' as const,
          origin: 'seed' as const,
          doc: c.doc,
          editedBy: null,
          editedAt: now,
          reviewedBy: null,
          reviewedAt: now,
        }));
        for (let i = 0; i < addRows.length; i += BATCH) {
          await tx.insert(contentEntries).values(addRows.slice(i, i + BATCH));
        }
        const addedKinds = new Set(
          added.map((c) => c.kind).filter((k): k is Exclude<AuthoringContentKind, 'course'> => k !== 'course'),
        );
        if (addedKinds.size > 0) {
          const allIds = (await tx.selectDistinct({ id: contentEntries.id }).from(contentEntries)).map((r) => r.id);
          const seqs = [...addedKinds]
            .map((kind) => ({ kind, next: maxNumericId(kind, allIds) + 1 }))
            .filter((s) => s.next > 1);
          if (seqs.length) {
            await tx.insert(contentIdSeq).values(seqs).onConflictDoUpdate({
              target: contentIdSeq.kind,
              set: { next: sql`greatest(${contentIdSeq.next}, excluded.next)` },
            });
          }
        }
      }

      const afterPreview = await previewRelease(tx as unknown as Db, { blob: targetBlob, mediaDir });
      if (afterPreview.errors.length > 0 || afterPreview.deprecated.length > 0) {
        throw new AbortPlanError(
          1,
          `Bản xem trước sau khi ghép báo lỗi hoặc ngừng dùng mục: ${formatPreviewSummary(afterPreview)}. Đã hủy giao dịch.`,
          { baseVersion, changes, skipped },
        );
      }

      const approvedState = await loadApproved(tx);
      const prevAudioMap = (prev.audioMap ?? {}) as AudioMap;
      const { audioMap: nextAudioMap, addedAudio, missingAudio } = await buildNextAudioMap(
        tx,
        prevAudioMap,
        approvedState.bundle,
        audioDir,
      );

      if (missingAudio.length > 0) {
        const list = missingAudio.map((m) => `  - ${m.group} | ${m.text}`).join('\n');
        throw new AbortPlanError(
          1,
          `Thiếu âm thanh cho ${missingAudio.length} văn bản mới (đã hủy giao dịch):\n${list}`,
          { baseVersion, changes, skipped, addedAudio, missingAudio },
        );
      }

      const planHash = computePlanHash(baseVersion, changes, addedAudio);
      logLines(out, {
        mode: args.mode,
        baseVersion,
        changes,
        skipped,
        addedAudio,
        planHash,
        excludedCount: afterPreview.excluded.length,
      });

      if (args.mode === 'ghi' && planHash !== args.planHash) {
        throw new AbortPlanError(
          1,
          `planHash không khớp: thực tế ${planHash}, yêu cầu ${args.planHash}. Đã hủy giao dịch.`,
          { baseVersion, planHash, changes, skipped, addedAudio },
        );
      }

      const outcome = await publish(tx as unknown as Db, targetBlob, {
        actorUserId: null,
        now,
        mediaDir,
        audioMap: nextAudioMap,
        audit: {
          actorUserId: null,
          actorKind: 'cli',
          action: 'content.publish',
          targetType: 'content_release',
          meta: {
            source: 'phat-kho-bai',
            baseVersion,
            planHash,
            replacedCount: replaced.length,
            addedCount: added.length,
            skippedCount: skipped.length,
            addedAudioCount: addedAudio.length,
          },
        },
      });

      if (!outcome.ok) {
        const msg = 'forbidden' in outcome
          ? 'Phát hành bị từ chối quyền (app_page).'
          : `Phát hành bị chặn (${outcome.errors.length} lỗi): ${outcome.errors.slice(0, 10).map((e) => `${e.from}->${e.to}:${e.reason}`).join(', ')}`;
        throw new AbortPlanError(1, msg, { baseVersion, planHash, changes, skipped, addedAudio });
      }

      const afterRelease = await latestRelease(tx);
      if (!afterRelease || afterRelease.version !== baseVersion + 1 || afterRelease.version !== outcome.version) {
        throw new AbortPlanError(1, `Phiên bản mới không hợp lệ sau publish (mong đợi ${baseVersion + 1}).`, { baseVersion, planHash });
      }
      const docErr = await verifyChangedDocs(tx, changes);
      if (docErr) throw new AbortPlanError(1, docErr, { baseVersion, planHash });
      const audioErr = verifyOldAudioUnchanged(prevAudioMap, (afterRelease.audioMap ?? {}) as AudioMap);
      if (audioErr) throw new AbortPlanError(1, audioErr, { baseVersion, planHash });

      if (args.mode === 'thu') {
        out(`OK: chạy thử đạt. Sẵn sàng phát hành bản ${baseVersion + 1} với: ghi ${baseVersion} ${planHash}`);
        throw new DryRunRollback({
          code: 0,
          ok: true,
          mode: 'thu',
          baseVersion,
          newVersion: baseVersion + 1,
          planHash,
          changes,
          skipped,
          addedAudio,
        });
      }

      return {
        baseVersion,
        newVersion: afterRelease.version,
        planHash,
        changes,
        skipped,
        addedAudio,
        prevAudioMap,
      };
    });

    committedInfo = txResult;
  } catch (err) {
    if (err instanceof DryRunRollback) {
      return err.result;
    }
    if (err instanceof AbortPlanError) {
      return {
        code: err.code,
        ok: false,
        mode: args.mode,
        ...err.extra,
        error: err.detail,
      };
    }
    return {
      code: 1,
      ok: false,
      mode: args.mode,
      error: redactDbErrorText(err),
    };
  }

  // Kiểm lại SAU khi commit; mọi lỗi từ đây trở đi trả mã 3 để caller biết DB ĐÃ ghi.
  try {
    const latest = await latestRelease(opts.db);
    if (!latest || latest.version !== committedInfo.newVersion) {
      return {
        code: 3,
        ok: false,
        mode: 'ghi',
        baseVersion: committedInfo.baseVersion,
        newVersion: committedInfo.newVersion,
        planHash: committedInfo.planHash,
        error: `Kiểm sau commit thất bại: phiên bản mới nhất là ${latest?.version ?? 'không có'}, mong đợi ${committedInfo.newVersion}.`,
      };
    }
    const postDocErr = await verifyChangedDocs(opts.db, committedInfo.changes);
    if (postDocErr) {
      return {
        code: 3,
        ok: false,
        mode: 'ghi',
        baseVersion: committedInfo.baseVersion,
        newVersion: committedInfo.newVersion,
        planHash: committedInfo.planHash,
        error: `Kiểm sau commit thất bại: ${postDocErr}`,
      };
    }
    const postAudioErr = verifyOldAudioUnchanged(committedInfo.prevAudioMap, (latest.audioMap ?? {}) as AudioMap);
    if (postAudioErr) {
      return {
        code: 3,
        ok: false,
        mode: 'ghi',
        baseVersion: committedInfo.baseVersion,
        newVersion: committedInfo.newVersion,
        planHash: committedInfo.planHash,
        error: `Kiểm sau commit thất bại: ${postAudioErr}`,
      };
    }

    if (opts.manifestUrl !== null) {
      const port = opts.port ?? 4000;
      const url = opts.manifestUrl ?? `http://127.0.0.1:${port}/v1/content/manifest`;
      const check = await verifyManifestHttp(url, committedInfo.newVersion, opts.fetchImpl ?? fetch);
      if (!check.ok) {
        return {
          code: 3,
          ok: false,
          mode: 'ghi',
          baseVersion: committedInfo.baseVersion,
          newVersion: committedInfo.newVersion,
          planHash: committedInfo.planHash,
          error: `Đã commit bản ${committedInfo.newVersion}, nhưng kiểm manifest công khai thất bại: ${check.reason}.`,
        };
      }
      out(`OK: manifest công khai đã trả bản ${committedInfo.newVersion}.`);
    }
  } catch (err) {
    return {
      code: 3,
      ok: false,
      mode: 'ghi',
      baseVersion: committedInfo.baseVersion,
      newVersion: committedInfo.newVersion,
      planHash: committedInfo.planHash,
      error: `Đã commit bản ${committedInfo.newVersion}, nhưng kiểm sau commit gặp lỗi: ${redactDbErrorText(err)}.`,
    };
  }

  out(`OK: đã phát hành kho bài bản ${committedInfo.newVersion} (từ bản ${committedInfo.baseVersion}, planHash ${committedInfo.planHash}).`);
  out('Lưu ý: tiến trình Gateway đang chạy giữ bộ nhớ đệm nội dung trong RAM; cần khởi động lại becutit-gateway để nạp bản mới vào bộ nhớ.');
  return {
    code: 0,
    ok: true,
    mode: 'ghi',
    baseVersion: committedInfo.baseVersion,
    newVersion: committedInfo.newVersion,
    planHash: committedInfo.planHash,
    changes: committedInfo.changes,
    skipped: committedInfo.skipped,
    addedAudio: committedInfo.addedAudio,
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const parsedArgs = parsePhatKhoBaiArgs(argv);
  if (!parsedArgs.ok) {
    console.error(parsedArgs.error);
    process.exit(2);
  }
  // Lỗi cấu hình có thể chứa giá trị biến môi trường; log Actions công khai nên chỉ báo chung.
  let config: ReturnType<typeof loadConfig>;
  let provider: ReturnType<typeof createDbProvider>;
  try {
    config = loadConfig();
    provider = createDbProvider(config);
  } catch {
    console.error('Lỗi: không đọc được cấu hình Gateway (ẩn chi tiết).');
    process.exit(1);
  }
  let code = 1;
  try {
    const result = await runPhatKhoBai(argv, {
      db: await provider.get(),
      blob: createBlobStore(config),
      audioDir: config.TTS_AUDIO_DIR,
      mediaDir: config.MEDIA_DIR,
      port: config.PORT,
      manifestUrl: `http://127.0.0.1:${config.PORT}/v1/content/manifest`,
    });
    if (!result.ok && result.error) console.error('Lỗi:', result.error);
    code = result.code;
  } catch (err) {
    console.error('Lỗi:', redactDbErrorText(err));
  } finally {
    await provider.close();
  }
  process.exit(code);
}

const entry = process.argv[1];
if (entry) {
  try {
    if (realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) void main();
  } catch {
    /* Không xác định được tệp chạy: coi như được import trong test. */
  }
}
