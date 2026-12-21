import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

test('0023 → 0024 preserves existing Friend Streak rows and never requires real user data', async () => {
  const repo = join(dirname(fileURLToPath(import.meta.url)), '..', 'drizzle');
  const old = mkdtempSync(join(tmpdir(), 'verified-xp-migrations-'));
  const client = new PGlite('memory://');
  try {
    const journal = JSON.parse(readFileSync(join(repo, 'meta', '_journal.json'), 'utf8'));
    const before = journal.entries.filter(m => m.idx <= 23);
    assert.equal(before.length,24);
    mkdirSync(join(old,'meta'));
    writeFileSync(join(old,'meta','_journal.json'), JSON.stringify({ ...journal, entries: before }));
    for (const entry of before) copyFileSync(join(repo, entry.tag + '.sql'), join(old, entry.tag + '.sql'));
    const db = drizzle(client);
    await migrate(db,{ migrationsFolder: old });
    const a=(await client.query('insert into users default values returning id')).rows[0].id;
    const b=(await client.query('insert into users default values returning id')).rows[0].id;
    const friendship=(await client.query("insert into friendships(user_a,user_b,created_at) values ($1,$2,now()) returning id",[a,b])).rows[0].id;
    assert.equal((await client.query(`insert into diligence_pairs
      (friendship_id,revision,invited_by_a,created_at,accepted_at,last_shared_day,shared_days)
      values ($1,gen_random_uuid(),true,now(),now(),'2026-12-17',5)`,[friendship])).affectedRows,1);
    await migrate(db,{ migrationsFolder: repo });
    assert.equal((await client.query('select count(*)::int n from drizzle.__drizzle_migrations')).rows[0].n,journal.entries.length);
    assert.equal((await client.query('select shared_days from diligence_pairs where friendship_id=$1',[friendship])).rows[0].shared_days,5);
    assert.equal((await client.query('select count(*)::int n from verified_xp_runs')).rows[0].n,0);
  } finally {
    await client.close();
    rmSync(old,{ recursive:true, force:true });
  }
});
