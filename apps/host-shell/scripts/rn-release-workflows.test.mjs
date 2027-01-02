import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readWorkflow = (name) => readFileSync(new URL(`../../../.github/workflows/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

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

test('phat-hanh-rn.yml: cấu trúc an toàn, hỗ trợ đường tay và workflow_call tự động, ghim SHA, Release bất biến', () => {
  const yml = readWorkflow('phat-hanh-rn.yml');
  assertAllActionsPinnedBySha(yml, 'phat-hanh-rn.yml');
  assert.match(yml, /if: >-\n\s*!cancelled\(\) &&\n\s*github\.ref == 'refs\/heads\/main' &&\n\s*github\.repository == 'PhiHungVo00\/CuTit' &&\n\s*\(inputs\.tu_dong/);
  // Job phat-hanh không được dựa vào success() ngầm (bị skip khi workflow gọi có job skip).
  assert.match(yml, /needs: kiem\n(\s*#.*\n)?\s*if: >-\n\s*!cancelled\(\) &&/);

  const runBlocks = extractRunBlocks(yml);
  assert.ok(runBlocks.length >= 7);
  for (const block of runBlocks) {
    assert.ok(!block.includes('${{'), `Không được nội suy \${{}} trong run:\n${block}`);
  }

  // Hỗ trợ workflow_dispatch (tay) và workflow_call (tự động), cấm trigger khác.
  assert.match(yml, /^\s*workflow_dispatch:\s*$/m);
  assert.match(yml, /^\s*workflow_call:\s*$/m);
  for (const forbidden of [/^\s*push:/m, /^\s*pull_request:/m, /^\s*workflow_run:/m, /^\s*schedule:/m]) {
    assert.doesNotMatch(yml, forbidden);
  }
  // Không dựa vào github.event_name vì trong workflow_call nó là event của caller.
  assert.doesNotMatch(yml, /github\.event_name/);

  const dispatchIdx = yml.indexOf('\n  workflow_dispatch:\n');
  const callIdx = yml.indexOf('\n  workflow_call:\n');
  const onEndIdx = yml.indexOf('\npermissions:');
  assert.ok(dispatchIdx > 0 && callIdx > dispatchIdx && onEndIdx > callIdx);
  const dispatchBlock = yml.slice(dispatchIdx, callIdx);
  const callBlock = yml.slice(callIdx, onEndIdx);

  // Đường tay giữ nguyên form cũ: không có tu_dong, bắt buộc da_thu_cai_de_may_that mặc định false.
  assert.match(dispatchBlock, /candidate_run_id:/);
  assert.match(dispatchBlock, /da_thu_cai_de_may_that:/);
  assert.match(dispatchBlock, /type:\s*boolean/);
  assert.match(dispatchBlock, /default:\s*false/);
  assert.doesNotMatch(dispatchBlock, /tu_dong:/);

  // Đường tự động: candidate_run_id bắt buộc (string), tu_dong (boolean default false), không có da_thu_cai_de_may_that.
  assert.match(callBlock, /candidate_run_id:/);
  assert.match(callBlock, /required:\s*true/);
  assert.match(callBlock, /type:\s*string/);
  assert.match(callBlock, /tu_dong:/);
  assert.match(callBlock, /type:\s*boolean/);
  assert.doesNotMatch(callBlock, /da_thu_cai_de_may_that:/);

  // Giữ concurrency riêng không trùng chuan-bi-phat-hanh-rn để tránh deadlock khi gọi lồng.
  assert.match(yml, /group:\s*phat-hanh-rn\s*$/m);
  assert.match(yml, /cancel-in-progress:\s*false/);

  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /\(inputs\.tu_dong == true \|\| inputs\.da_thu_cai_de_may_that == true\)/);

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
  // Phép kiểm shell vẫn chặn đường tay thiếu xác nhận da_thu_cai_de_may_that.
  assert.match(kiemBlock, /\[ "\$TU_DONG" != "true" \] && \[ "\$DA_THU" != "true" \]/);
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
  assert.match(phatBlock, /pr-body/);
  assert.match(phatBlock, /GITHUB_STEP_SUMMARY/);

  // Đường tự động ghi rõ "Chưa thử trên máy thật", đường tay giữ câu chữ cũ.
  assert.match(phatBlock, /Chưa thử trên máy thật/);
  assert.match(phatBlock, /ứng viên đã kiểm và xác nhận cài đè trên máy thật/);
  assert.match(phatBlock, /Bản mới đã ở GitHub Release nhưng trang tải và thông báo cập nhật CHƯA đổi cho tới khi PR biên nhận được gộp/);
  assert.match(phatBlock, /::warning::/);

  // Bước mở PR biên nhận tùy chọn bằng GitHub App (chỉ đường tự động, ghim SHA v3.5.0, client-id, quyền tối thiểu).
  assert.match(phatBlock, /uses:\s*actions\/create-github-app-token@acaece7d8da19e4b5d04e168913c70a76932682e # v3\.5\.0/);
  assert.match(phatBlock, /vars\.RN_BIEN_NHAN_CLIENT_ID != ''/);
  assert.match(phatBlock, /client-id:\s*\$\{\{\s*vars\.RN_BIEN_NHAN_CLIENT_ID\s*\}\}/);
  assert.match(phatBlock, /private-key:\s*\$\{\{\s*secrets\.RN_BIEN_NHAN_APP_KEY\s*\}\}/);
  assert.match(phatBlock, /permission-contents:\s*write/);
  assert.match(phatBlock, /permission-pull-requests:\s*write/);
  assert.match(phatBlock, /GH_TOKEN:\s*\$\{\{\s*steps\.app-token\.outputs\.token\s*\}\}/);
  assert.match(phatBlock, /gh pr list --repo "\$REPO" --state all --base main --head "\$BRANCH" --json number,state/);
  assert.match(phatBlock, /state === "OPEN"/);
  assert.match(phatBlock, /state === "CLOSED"/);
  assert.match(phatBlock, /::warning::PR biên nhận đã bị đóng, không tự mở lại\./);
  assert.match(phatBlock, /exit 0/);
  assert.match(phatBlock, /gh pr merge "\$PR_NUMBER" --repo "\$REPO" --auto --merge/);
  const closedWarnIdx = phatBlock.indexOf('PR biên nhận đã bị đóng, không tự mở lại');
  const prCreateIdx = phatBlock.indexOf('gh pr create --repo');
  const prMergeIdx = phatBlock.indexOf('gh pr merge "$PR_NUMBER"');
  assert.ok(closedWarnIdx > 0 && prCreateIdx > closedWarnIdx && prMergeIdx > prCreateIdx);
  assert.match(phatBlock, /inputs\.tu_dong == true &&\s+steps\.branch\.outputs\.needs_pr == 'true' &&\s+vars\.RN_BIEN_NHAN_CLIENT_ID != ''/);

  // Cấm tự gộp qua API auto_merge, cấm PAT, cấm khóa ký, cấm force push, cấm ghi đè legacy receipt
  for (const forbidden of [
    /auto_merge/,
    /GH_PAT|GITHUB_PAT|secrets\.PAT/,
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
