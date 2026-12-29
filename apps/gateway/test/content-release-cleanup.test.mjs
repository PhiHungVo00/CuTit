import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { and, eq } from 'drizzle-orm';
import { BUNDLED, findWord, setContentSource } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { publish, rollback } from '../dist/services/content/publish.js';
import { seedAndPublish } from '../dist/services/content/bootstrap.js';
import { testDbProvider } from './helpers.mjs';

const { contentEntries, contentReleases } = schema;
const NOW = new Date('2026-12-09T00:00:00Z');
const ORPHAN_KEY = `content/packs/${'0'.repeat(64)}.json`;

async function setup() {
  const provider = testDbProvider();
  const db = await provider.get();
  const dir = mkdtempSync(join(tmpdir(), 'pub-cleanup-'));
  const blob = new FsBlobStore(dir);
  return {
    provider,
    db,
    blob,
    dir,
    close: async () => {
      await provider.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function seedV1AndEditWord(s) {
  const seeded = await seedAndPublish(s.db, s.blob, { now: NOW });
  assert.equal(seeded.version, 1);
  const w = BUNDLED.words[0];
  await s.db.update(contentEntries).set({ doc: { ...w, vi: 'đã đổi' } })
    .where(and(eq(contentEntries.id, w.id), eq(contentEntries.status, 'approved')));
  return w;
}

afterEach(() => setContentSource(BUNDLED));

test('listKeys ném lỗi: publish vẫn thành công', async (t) => {
  const s = await setup();
  try {
    const w = await seedV1AndEditWord(s);
    const listKeysPrefixes = [];
    t.mock.method(s.blob, 'listKeys', async function* (prefix) {
      listKeysPrefixes.push(prefix);
      throw new Error('listKeys failed');
    });

    const out = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(listKeysPrefixes.includes('content/packs/'));
    assert.equal(out.ok, true);
    assert.equal(out.version, 2);
    assert.equal(findWord(w.id)?.vi, 'đã đổi');
    const [row2] = await s.db.select().from(contentReleases).where(eq(contentReleases.version, 2));
    assert.ok(row2);
    assert.deepEqual(row2.manifest, out.manifest);
  } finally {
    await s.close();
  }
});

test('listKeys ném lỗi: rollback vẫn thành công', async (t) => {
  const s = await setup();
  try {
    const w = await seedV1AndEditWord(s);
    const v2 = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(v2.ok && v2.version === 2);

    const listKeysPrefixes = [];
    t.mock.method(s.blob, 'listKeys', async function* (prefix) {
      listKeysPrefixes.push(prefix);
      throw new Error('listKeys failed');
    });

    const back = await rollback(s.db, s.blob, 1, { actorUserId: null, now: NOW });
    assert.ok(listKeysPrefixes.includes('content/packs/'));
    assert.deepEqual(back, { ok: true, version: 3 });
    assert.equal(findWord(w.id)?.vi, w.vi);
    const rows = await s.db.select().from(contentReleases);
    const byVersion = Object.fromEntries(rows.map((r) => [r.version, r]));
    assert.equal(byVersion[3].rolledBackFrom, 1);
    assert.deepEqual(byVersion[3].manifest.units, byVersion[1].manifest.units);
  } finally {
    await s.close();
  }
});

test('delete ném lỗi khi có gói mồ côi: publish vẫn thành công', async (t) => {
  const s = await setup();
  try {
    const w = await seedV1AndEditWord(s);
    await s.blob.put(ORPHAN_KEY, Readable.from(['{}']), { contentType: 'application/json', maxBytes: 2 });

    const deletedKeys = [];
    t.mock.method(s.blob, 'delete', async (key) => {
      deletedKeys.push(key);
      throw new Error('delete failed');
    });

    const out = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(deletedKeys.includes(ORPHAN_KEY));
    assert.ok(deletedKeys.every((key) => key === ORPHAN_KEY));
    assert.equal(await s.blob.exists(ORPHAN_KEY), true);
    assert.equal(out.ok, true);
    assert.equal(out.version, 2);
    assert.equal(findWord(w.id)?.vi, 'đã đổi');
    const [row2] = await s.db.select().from(contentReleases).where(eq(contentReleases.version, 2));
    assert.ok(row2);
    assert.deepEqual(row2.manifest, out.manifest);
  } finally {
    await s.close();
  }
});

test('delete ném lỗi khi có gói mồ côi: rollback vẫn thành công', async (t) => {
  const s = await setup();
  try {
    const w = await seedV1AndEditWord(s);
    const v2 = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(v2.ok && v2.version === 2);
    await s.blob.put(ORPHAN_KEY, Readable.from(['{}']), { contentType: 'application/json', maxBytes: 2 });

    const deletedKeys = [];
    t.mock.method(s.blob, 'delete', async (key) => {
      deletedKeys.push(key);
      throw new Error('delete failed');
    });

    const back = await rollback(s.db, s.blob, 1, { actorUserId: null, now: NOW });
    assert.ok(deletedKeys.includes(ORPHAN_KEY));
    assert.ok(deletedKeys.every((key) => key === ORPHAN_KEY));
    assert.equal(await s.blob.exists(ORPHAN_KEY), true);
    assert.deepEqual(back, { ok: true, version: 3 });
    assert.equal(findWord(w.id)?.vi, w.vi);
    const rows = await s.db.select().from(contentReleases);
    const byVersion = Object.fromEntries(rows.map((r) => [r.version, r]));
    assert.equal(byVersion[3].rolledBackFrom, 1);
    assert.deepEqual(byVersion[3].manifest.units, byVersion[1].manifest.units);
  } finally {
    await s.close();
  }
});
