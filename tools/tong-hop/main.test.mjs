// Chạy bằng node --test tools/tong-hop/main.test.mjs. Mọi phản hồi HTTP đều được giả lập.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from './main.mjs';

const api = 'https://api.github.com/repos/PhiHungVo00/CuTit';
const apkUrl = 'https://becutit.me/apk/app-versions.json';
const runsUrl = `${api}/actions/workflows/phat-hanh.yml/runs?branch=main&per_page=5`;
const issuesUrl = `${api}/issues?state=open&per_page=100`;
const pullsUrl = `${api}/pulls?state=open&per_page=100`;
const issuesPage2 = 'https://api.github.com/repositories/123/issues?state=open&per_page=100&page=2';
const pullsPage2 = `${pullsUrl}&page=2`;

function fixtures() {
  return new Map([
    [apkUrl, Response.json({ apk: { latestVersion: '1.2.3' } })],
    [runsUrl, Response.json({ workflow_runs: [] })],
    [issuesUrl, Response.json([])],
    [pullsUrl, Response.json([])],
  ]);
}

async function runFixture(replies, env = {}) {
  let markdown = '';
  const requests = new Map();
  const exitCode = await run({
    env,
    stdout: { write: (text) => { markdown += text; } },
    fetchImpl: async (url, options) => {
      requests.set(url, options);
      const reply = replies.get(url);
      if (!reply) throw new Error(`Yêu cầu ngoài dữ liệu giả: ${url}`);
      if (reply instanceof Error) throw reply;
      return reply;
    },
  });
  return { exitCode, markdown, requests };
}

test('in hai bản tổng hợp và ghi nối vào Summary, kèm giờ Việt Nam và liên kết', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cutit-tong-hop-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const summary = join(dir, 'summary.md');
  await writeFile(summary, 'Nội dung trước đó\n');

  const apkFile = 'https://becutit.me/apk/cutit.apk';
  const runLink = 'https://github.com/PhiHungVo00/CuTit/actions/runs/123';
  const replies = fixtures();
  replies.set(apkUrl, Response.json({
    apk: { latestVersion: '1.2.3', latestBuild: 42, apkFile: { url: apkFile } },
    web: { latestVersion: '2.0.0' },
  }));
  replies.set(runsUrl, Response.json({ workflow_runs: [
    { run_number: 9, conclusion: 'success', status: 'completed', created_at: '2026-12-25T19:34:00Z', html_url: runLink },
    { run_number: 8, conclusion: null, status: 'in_progress', created_at: 'không rõ', html_url: runLink },
    { run_number: 7, status: 'không rõ', html_url: runLink },
  ] }, { headers: { link: `<${runsUrl}&page=2>; rel="next"` } }));

  const { exitCode, markdown, requests } = await runFixture(replies, {
    GITHUB_TOKEN: 'token-gia',
    GITHUB_STEP_SUMMARY: summary,
  });
  assert.equal(exitCode, 0);
  assert.match(markdown, /## TỔNG HỢP PHÁT HÀNH — CuTit/);
  assert.ok(markdown.includes(`- Android APK 1.2.3 (bản dựng 42)\n- Tải APK: ${apkFile}\n- Web 2.0.0`));
  assert.match(markdown, /Lượt #9 — Thành công · .*02:34.*26\/12\/26/);
  assert.ok(markdown.includes(`Lượt #8 — Đang chạy — ${runLink}`));
  assert.ok(markdown.includes(`Lượt #7 — Chưa rõ kết quả — ${runLink}`));
  assert.match(markdown, /## VIỆC ĐANG MỞ — CuTit/);
  assert.equal(await readFile(summary, 'utf8'), 'Nội dung trước đó\n' + markdown);
  assert.deepEqual([...requests.keys()].sort(), [...replies.keys()].sort());
  for (const [url, options] of requests) {
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, url === apkUrl ? undefined : 'Bearer token-gia');
  }
});

test('theo rel=next, gộp mục trùng, lọc issue và tách PR nháp', async () => {
  const itemUrl = 'https://github.com/PhiHungVo00/CuTit';
  const item = (number, title, extra = {}) => ({ number, title, html_url: itemUrl, ...extra });
  const replies = fixtures();
  replies.set(issuesUrl, Response.json([
    item(1, 'Tiêu đề cũ'),
    item(3, 'PR xuất hiện trong issue', { pull_request: {} }),
    item(2, 'Issue thứ hai'),
  ], { headers: { link: `<${issuesPage2}>; rel="last", <${issuesPage2}>; rel="next"` } }));
  replies.set(issuesPage2, Response.json([item(1, 'Tiêu đề mới')]));
  replies.set(pullsUrl, Response.json([
    item(3, 'PR đổi trạng thái', { draft: true }),
    item(4, 'PR nháp mới', { draft: true }),
  ], { headers: { link: `<${pullsPage2}>; rel="next"` } }));
  replies.set(pullsPage2, Response.json([
    item(3, '[Giả](https://example.com) <b>@user</b>\n## chen &amp; `code` **đậm**', { draft: false }),
  ], { headers: { link: '<https://example.com/pulls?page=3>; rel="next"' } }));

  const { exitCode, markdown, requests } = await runFixture(replies);
  assert.equal(exitCode, 0);
  assert.deepEqual([...requests.keys()].sort(), [...replies.keys()].sort());
  assert.equal(requests.get(issuesPage2).headers.Authorization, undefined);
  assert.match(markdown, /Issue đang mở \(2\)\n\n- #1 Tiêu đề mới[^\n]+\n- #2 Issue thứ hai/);
  assert.match(markdown, /PR nháp \(1\)\n\n- #4 PR nháp mới/);
  assert.match(markdown, /PR mở sẵn sàng rà \(1\)\n\n- #3 &#91;Giả&#93;&#40;https&#58;&#47;&#47;example&#46;com&#41;/);
  assert.ok(markdown.includes('&#60;b&#62;&#64;&#8203;user&#60;&#47;b&#62; &#35;&#35; chen &#38;amp&#59; &#96;code&#96; &#42;&#42;đậm&#42;&#42;'));
  assert.doesNotMatch(markdown, /@user|<b>|\[Giả\]|Tiêu đề cũ|PR xuất hiện trong issue|PR đổi trạng thái/);
});

test('phân biệt danh sách rỗng với lỗi và bỏ các dòng phiên bản tùy chọn khi thiếu', async () => {
  const replies = fixtures();
  replies.set(apkUrl, Response.json({ apk: { latestVersion: '1.2.3', latestBuild: '42' } }));
  const { exitCode, markdown } = await runFixture(replies);
  assert.equal(exitCode, 0);
  assert.match(markdown, /Android APK 1\.2\.3\n/);
  assert.doesNotMatch(markdown, /bản dựng|Tải APK|Web |Chưa lấy được/);
  assert.match(markdown, /Chưa có lượt chạy nào\./);
  assert.equal(markdown.match(/\(0\)\n\n- Không có mục nào\./g)?.length, 3);
});

test('bỏ cả danh sách nếu trang sau lỗi HTTP, vẫn in các nguồn còn lại', async () => {
  const replies = fixtures();
  replies.set(apkUrl, new Error('mất mạng'));
  replies.set(issuesUrl, Response.json([{ number: 1, title: 'Dữ liệu trang đầu' }], {
    headers: { link: `<${issuesPage2}>; rel="next"` },
  }));
  replies.set(issuesPage2, new Response('<h1>Rate limit</h1>', {
    status: 429,
    headers: { link: `<${issuesPage2}&page=3>; rel="next"` },
  }));

  const { exitCode, markdown, requests } = await runFixture(replies);
  assert.equal(exitCode, 1);
  assert.deepEqual([...requests.keys()].sort(), [...replies.keys()].sort());
  assert.match(markdown, /Chưa đọc được phiên bản: yêu cầu thất bại hoặc phản hồi không phải JSON\./);
  assert.match(markdown, /Issue đang mở — Chưa lấy được danh sách: máy chủ trả lỗi HTTP 429\./);
  assert.doesNotMatch(markdown, /Dữ liệu trang đầu/);
  assert.match(markdown, /Chưa có lượt chạy nào\./);
  assert.match(markdown, /PR mở sẵn sàng rà \(0\)/);
});

test('báo lỗi khi JSON sai cấu trúc hoặc không đọc được và vẫn in APK', async () => {
  const replies = fixtures();
  replies.set(runsUrl, Response.json({ workflow_runs: null }));
  replies.set(pullsUrl, new Response('không phải JSON'));

  const { exitCode, markdown } = await runFixture(replies);
  assert.equal(exitCode, 1);
  assert.match(markdown, /Android APK 1\.2\.3/);
  assert.match(markdown, /Chưa lấy được lượt chạy: phản hồi thiếu dữ liệu hoặc sai định dạng\./);
  for (const section of ['PR nháp', 'PR mở sẵn sàng rà']) {
    assert.ok(markdown.includes(`${section} — Chưa lấy được danh sách: yêu cầu thất bại hoặc phản hồi không phải JSON.`));
  }
});
