import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { readMediaFile, readCachedBundledPacks } from '../dist/services/content/mediaFiles.js';

test('Kho media chỉ đọc tệp con hợp lệ, kể cả gói JSON lồng nhau', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'media-containment-'));
  try {
    const root = join(dir, 'media');
    const outside = join(dir, 'media-ngoai');
    await mkdir(join(root, 'packs'), { recursive: true });
    await mkdir(outside);
    await writeFile(join(root, 'anh.svg'), 'fixture');
    await writeFile(join(root, 'packs', 'goi.json'), '{"ten":"goi"}');
    await writeFile(join(outside, 'anh.svg'), 'fixture-ngoai');
    assert.equal((await readMediaFile(root, 'anh.svg')).toString(), 'fixture');
    assert.equal((await readMediaFile(root, join('packs', 'goi.json'))).toString(), '{"ten":"goi"}');
    assert.deepEqual(await readCachedBundledPacks(root), [{ ten: 'goi' }]);
    assert.equal(await readMediaFile(root, relative(root, join(outside, 'anh.svg'))), null);
    assert.equal(await readMediaFile(root, join(outside, 'anh.svg')), null);
    assert.equal(await readMediaFile(root, join(root, 'anh.svg')), null);
    assert.equal(await readMediaFile(root, ''), null);
    for (const invalid of [
      ['packs', '.', 'goi.json'].join(sep),
      ['packs', '..', 'anh.svg'].join(sep),
      ['packs', '', 'goi.json'].join(sep),
      'anh.svg\0',
      'C:anh.svg',
      String.raw`C:\media\anh.svg`,
      String.raw`\\fixture\media\anh.svg`,
    ]) {
      assert.equal(await readMediaFile(root, invalid), null);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Kho media giữ kiểm tra liên kết theo đường dẫn thật', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'media-containment-'));
  try {
    const root = join(dir, 'media');
    const inside = join(root, 'trong');
    const outside = join(dir, 'ngoai');
    await mkdir(inside, { recursive: true });
    await mkdir(outside);
    await writeFile(join(inside, 'anh.svg'), 'fixture');
    await writeFile(join(outside, 'anh.svg'), 'fixture-ngoai');
    await symlink(inside, join(root, 'link-trong'), 'junction');
    await symlink(outside, join(root, 'link-ngoai'), 'junction');
    assert.equal((await readMediaFile(root, join('link-trong', 'anh.svg'))).toString(), 'fixture');
    assert.equal(await readMediaFile(root, join('link-ngoai', 'anh.svg')), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
