import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readWorkflow = (name) => readFileSync(new URL(`../../../.github/workflows/${name}`, import.meta.url), 'utf8');

/** Tách mọi khối `run:` (một dòng và khối `|`) để kiểm không nội suy `${{ ... }}` trực tiếp. */
function extractRunBlocks(yaml) {
  const lines = yaml.split(/\r?\n/);
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)run:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const indent = m[1].length;
    const rest = m[2].trim();
    if (/^[|>][-+]?$/.test(rest)) {
      const body = [];
      for (let j = i + 1; j < lines.length; j++) {
        const line = lines[j];
        if (line.trim() === '') {
          body.push(line);
          continue;
        }
        const curIndent = /^(\s*)/.exec(line)[1].length;
        if (curIndent <= indent) break;
        body.push(line);
      }
      blocks.push(body.join('\n'));
    } else {
      blocks.push(rest);
    }
  }
  return blocks;
}

/** Lấy mọi tham chiếu `uses:` và đòi ghim bằng SHA commit 40 ký tự hex. */
function assertAllActionsPinnedBySha(yaml, name) {
  const uses = [...yaml.matchAll(/^\s*(?:-\s*)?uses:\s*([^\s#]+)/gm)].map((m) => m[1]);
  assert.ok(uses.length > 0, `${name} phải có bước uses:`);
  for (const ref of uses) {
    assert.match(ref, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*@[0-9a-f]{40}$/, `${name}: action chưa ghim SHA: ${ref}`);
  }
}

test('phat-hanh-rn.yml: cấu trúc an toàn, ghim SHA, không nội suy vào run:, Release bất biến, không tự mở/gộp PR', () => {
  const yml = readWorkflow('phat-hanh-rn.yml');
  assertAllActionsPinnedBySha(yml, 'phat-hanh-rn.yml');

  const runBlocks = extractRunBlocks(yml);
  assert.ok(runBlocks.length >= 6);
  for (const block of runBlocks) {
    assert.ok(!block.includes('${{'), `Không được nội suy \${{}} trong run:\n${block}`);
  }

  // Chỉ chạy thủ công workflow_dispatch trên main
  assert.match(yml, /^\s*workflow_dispatch:\s*$/m);
  for (const forbidden of [/^\s*push:/m, /^\s*pull_request:/m, /^\s*workflow_run:/m, /^\s*schedule:/m]) {
    assert.doesNotMatch(yml, forbidden);
  }
  assert.match(yml, /candidate_run_id:/);
  assert.match(yml, /da_thu_cai_de_may_that:/);
  assert.match(yml, /type:\s*boolean/);
  assert.match(yml, /default:\s*false/);
  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /inputs\.da_thu_cai_de_may_that == true/);

  // Phân quyền tối thiểu
  assert.match(yml, /^permissions:\s*\{\s*\}\s*$/m);
  const kiemIdx = yml.indexOf('\n  kiem:\n');
  const phatIdx = yml.indexOf('\n  phat-hanh:\n');
  assert.ok(kiemIdx > 0 && phatIdx > kiemIdx);
  const kiemBlock = yml.slice(kiemIdx, phatIdx);
  const phatBlock = yml.slice(phatIdx);

  assert.match(kiemBlock, /actions:\s*read/);
  assert.match(kiemBlock, /contents:\s*read/);
  assert.doesNotMatch(kiemBlock, /:\s*write\b/);
  assert.match(kiemBlock, /apksigner/);
  assert.match(kiemBlock, /aapt2/);
  assert.match(kiemBlock, /git merge-base --is-ancestor/);

  assert.match(phatBlock, /environment:\s*phat-hanh/);
  assert.match(phatBlock, /contents:\s*write/);
  assert.doesNotMatch(phatBlock, /actions:\s*(read|write)/);
  assert.match(phatBlock, /gh release create "\$TAG" --draft/);
  assert.match(phatBlock, /gh release upload "\$TAG" "\$APK"/);
  assert.match(phatBlock, /gh release edit "\$TAG" --draft=false/);
  assert.match(phatBlock, /phat-hanh\/rn-v\$VERSION/);
  assert.match(phatBlock, /compare-url/);
  assert.match(phatBlock, /GITHUB_STEP_SUMMARY/);

  // Cấm tự tạo/duyệt/gộp PR, cấm khóa ký, cấm force push, cấm ghi đè legacy receipt
  for (const forbidden of [
    /gh pr create/,
    /gh pr merge/,
    /auto_merge/,
    /ANDROID_KEYSTORE/,
    /git push.*--force/,
    /git push.*-f\b/,
    /git add.*legacy-apk-release\.json/,
    /cp .*legacy-apk-release\.json/,
    /--clobber/
  ]) {
    assert.doesNotMatch(yml, forbidden, `phat-hanh-rn.yml không được chứa ${forbidden}`);
  }
});

test('kiem-phat-hanh-rn.yml: chỉ đọc, chạy sau Phát hành xanh trên main và bấm tay', () => {
  const yml = readWorkflow('kiem-phat-hanh-rn.yml');
  assertAllActionsPinnedBySha(yml, 'kiem-phat-hanh-rn.yml');

  for (const block of extractRunBlocks(yml)) {
    assert.ok(!block.includes('${{'), `Không được nội suy \${{}} trong run:\n${block}`);
  }

  assert.match(yml, /workflow_run:/);
  assert.match(yml, /workflows:\s*\[Phát hành\]/);
  assert.match(yml, /types:\s*\[completed\]/);
  assert.match(yml, /branches:\s*\[main\]/);
  assert.match(yml, /workflow_dispatch:/);
  assert.match(yml, /workflow_run\.conclusion == 'success'/);
  assert.match(yml, /workflow_run\.head_branch == 'main'/);
  assert.match(yml, /contents:\s*read/);
  assert.doesNotMatch(yml, /:\s*write\b/);
  assert.doesNotMatch(yml, /environment:/);
  assert.doesNotMatch(yml, /secrets\./);
  assert.match(yml, /node apps\/host-shell\/scripts\/kiem-phat-hanh-rn\.mjs/);
});
