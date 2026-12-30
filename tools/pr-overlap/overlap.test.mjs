// Kiểm thử công cụ nhắc trùng tệp PR: node --test tools/pr-overlap/overlap.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BOT_LOGIN,
  COMMENT_FOOTER,
  MARKER,
  buildComment,
  buildNoOverlapComment,
  buildSummary,
  extractFilePaths,
  findOverlaps,
  intersectPaths,
  isDependabotLogin,
  isLockfile,
  sanitizeInline,
} from './overlap.mjs';
import { run } from './main.mjs';

test('extractFilePaths: tính previous_filename, bỏ pnpm-lock.yaml mọi đường dẫn, sắp xếp & khử trùng', () => {
  const paths = extractFilePaths([
    { filename: 'src/b.ts', previous_filename: 'src/a.ts' },
    { filename: 'pnpm-lock.yaml' },
    { filename: 'apps/gateway/pnpm-lock.yaml' },
    { filename: 'apps\\x\\y.ts' },
    { filename: 'src/b.ts' },
    null,
    {},
  ]);
  assert.deepEqual(paths, ['apps/x/y.ts', 'src/a.ts', 'src/b.ts']);
});

test('isLockfile và isDependabotLogin', () => {
  assert.equal(isLockfile('pnpm-lock.yaml'), true);
  assert.equal(isLockfile('a/b/pnpm-lock.yaml'), true);
  assert.equal(isLockfile('a/pnpm-lock.yaml.bak'), false);
  assert.equal(isLockfile('packages/x/pnpm-lock.yaml/readme'), false);
  assert.equal(isDependabotLogin('dependabot[bot]'), true);
  assert.equal(isDependabotLogin('Dependabot-preview'), true);
  assert.equal(isDependabotLogin('alice'), false);
  assert.equal(isDependabotLogin(undefined), false);
});

test('findOverlaps: bỏ PR hiện tại, PR dependabot, lockfile; bắt tệp đổi tên', () => {
  const current = ['src/a.ts', 'docs/readme.md', 'pnpm-lock.yaml'];
  const overlaps = findOverlaps(
    current,
    [
      {
        number: 10,
        user: { login: 'alice' },
        head: { ref: 'feat/a' },
        html_url: 'https://github.com/o/r/pull/10',
        files: [
          { filename: 'src/a.ts' },
          { filename: 'src/new.ts', previous_filename: 'docs/readme.md' },
          { filename: 'other.txt' },
        ],
      },
      { number: 11, user: { login: 'bob' }, files: [{ filename: 'src/a.ts' }] }, // chính PR hiện tại
      { number: 12, user: { login: 'dependabot[bot]' }, files: [{ filename: 'src/a.ts' }] },
      {
        number: 13,
        user: { login: 'carol' },
        head: { ref: 'lock' },
        html_url: 'https://github.com/o/r/pull/13',
        files: [{ filename: 'pnpm-lock.yaml' }, { filename: 'nested/pnpm-lock.yaml' }],
      },
      {
        number: 9,
        user: { login: 'dave' },
        head: { ref: 'feat/b' },
        html_url: 'https://github.com/o/r/pull/9',
        files: [{ filename: 'docs/readme.md' }],
      },
    ],
    { currentNumber: 11 },
  );
  assert.deepEqual(
    overlaps.map((o) => [o.number, o.branch, o.files]),
    [
      [9, 'feat/b', ['docs/readme.md']],
      [10, 'feat/a', ['docs/readme.md', 'src/a.ts']],
    ],
  );
  assert.deepEqual(
    overlaps[1].url,
    'https://github.com/o/r/pull/10',
    'giữ link PR',
  );
  assert.deepEqual(intersectPaths(['b', 'a', 'a'], ['a', 'c']), ['a']);
});

// Inspect only the generated PR bullet's Markdown hyperlink destination, not
// a matching substring in ordinary text, a file path, query, or another PR.
function assertPrDestination(body, number, origin, pathname) {
  const links = [...body.matchAll(/^- \*\*PR \[#(\d+)\]\(([^()\r\n]+)\)\*\* · nhánh /gm)]
    .filter(([, n]) => Number(n) === number);
  assert.equal(links.length, 1, 'PR phải có đúng một liên kết');
  const destination = links[0][2];
  const url = new URL(destination);
  assert.equal(url.origin, origin);
  assert.equal(url.pathname, pathname);
  assert.equal(url.username, '');
  assert.equal(url.password, '');
  assert.equal(url.search, '');
  assert.equal(url.hash, '');
  assert.equal(destination, `${origin}${pathname}`);
}

test('sanitizeInline và buildComment: chặn backtick, xuống dòng, HTML, @mention; có marker và footer', () => {
  const evilName = 'src/`</code><img src=x>\n@everyone.ts';
  const evilBranch = 'feat/`x`\r\n@here';
  const overlaps = [
    {
      number: 42,
      branch: evilBranch,
      url: 'https://github.com/o/r/pull/42',
      files: [evilName, 'src/ok.ts'],
      title: 'KHÔNG ĐƯỢC ĐƯA TIÊU ĐỀ VÀO',
    },
  ];
  const body = buildComment(overlaps);
  assert.ok(body.startsWith(MARKER));
  assert.ok(body.includes(COMMENT_FOOTER));
  assert.ok(body.trimEnd().endsWith(COMMENT_FOOTER));
  assert.ok(body.includes('#42'));
  assertPrDestination(body, 42, 'https://github.com', '/o/r/pull/42');
  assert.ok(body.includes('nhánh'));
  assert.ok(body.includes('trao đổi'));
  assert.ok(!body.includes('KHÔNG ĐƯỢC ĐƯA TIÊU ĐỀ VÀO'));
  // Không còn backtick lạ trong dữ liệu không tin cậy
  assert.ok(!sanitizeInline(evilName).includes('`'));
  assert.ok(!sanitizeInline(evilName).includes('\n'));
  assert.ok(!body.includes('@everyone'));
  assert.ok(!body.includes('@here'));
  assert.ok(!body.includes('</code>'));
  assert.ok(!body.includes('<img'));
});

test('kiểm liên kết PR đúng đích: không nhận host gần giống, đường dẫn/PR khác hay chỉ có dòng chữ URL', () => {
  const origin = 'https://github.com', pathname = '/o/r/pull/42';
  const expected = `${origin}${pathname}`;
  const fixture = (url) => buildComment([{ number: 42, branch: 'feat/a', url, files: [expected] }]);
  assertPrDestination(fixture(expected), 42, origin, pathname);
  for (const wrong of [
    'https://github.com.evil.invalid/o/r/pull/42',
    'https://github.com@evil.invalid/o/r/pull/42',
    'https://fixture@github.com/o/r/pull/42',
    'https://github.com/o/r/pull/420',
    `${expected}?next=other`,
    `${expected}#issuecomment-1`,
    `https://evil.invalid/redirect?target=${expected}`,
    '', // the expected URL is still present in a code span, not a PR link
  ]) {
    assert.throws(() => assertPrDestination(fixture(wrong), 42, origin, pathname), { code: 'ERR_ASSERTION' });
  }
});

test('buildComment: giới hạn tệp mỗi PR, số PR, và độ dài dưới 60000 ký tự', () => {
  const files = Array.from({ length: 25 }, (_, i) => `src/file-${i}.ts`);
  const many = [
    { number: 1, branch: 'b', url: 'https://github.com/o/r/pull/1', files },
    { number: 2, branch: 'c', url: 'https://github.com/o/r/pull/2', files },
  ];
  const body = buildComment(many, { maxFilesPerPr: 20, maxPrs: 1 });
  assert.ok(body.includes('src/file-19.ts'));
  assert.ok(!body.includes('src/file-20.ts'));
  assert.ok(body.includes('và 5 tệp nữa'));
  assert.ok(body.includes('và 1 PR nữa'));

  const huge = Array.from({ length: 20 }, (_, i) => ({
    number: i + 1,
    branch: `nhanh-${i}-${'x'.repeat(80)}`,
    url: `https://github.com/o/r/pull/${i + 1}`,
    files: Array.from({ length: 20 }, (__, j) => `thu-muc/${i}/${'y'.repeat(150)}-${j}.ts`),
  }));
  const longBody = buildComment(huge);
  assert.ok(longBody.length < 60000, `độ dài ${longBody.length}`);
  assert.ok(longBody.length <= 59000);
  assert.ok(longBody.startsWith(MARKER));
  assert.ok(longBody.trimEnd().endsWith(COMMENT_FOOTER));

  const tiny = buildComment(many, { maxLength: 300 });
  assert.ok(tiny.length <= 300);
});

test('buildNoOverlapComment và buildSummary', () => {
  const no = buildNoOverlapComment();
  assert.ok(no.includes(MARKER));
  assert.ok(no.includes('không còn trùng'));
  assert.ok(no.includes(COMMENT_FOOTER));

  const empty = buildSummary({ currentNumber: 5, overlaps: [] });
  assert.ok(empty.includes('#5'));
  assert.ok(empty.includes('không có tệp nào trùng'));

  const dep = buildSummary({ currentNumber: 6, dependabot: true });
  assert.ok(dep.includes('dependabot'));

  const withWarn = buildSummary({
    currentNumber: 7,
    overlaps: [{ number: 8, branch: 'x', files: ['a.ts'] }],
    warnings: ['lỗi <b> @user'],
  });
  assert.ok(withWarn.includes('#8'));
  assert.ok(withWarn.includes('Cảnh báo'));
  assert.ok(!withWarn.includes('<b>'));
});

// ---------- Luồng main với fetch giả ----------

function jsonResponse(body, status = 200, headers = {}) {
  const h = new Headers(headers);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: h,
    async json() {
      return body;
    },
    async text() {
      return JSON.stringify(body);
    },
  };
}

function makeHarness(t, { eventPr, pulls = [], filesByPull = {}, comments = [], errors = [] }) {
  const dir = mkdtempSync(join(tmpdir(), 'pr-overlap-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const eventPath = join(dir, 'event.json');
  const summaryPath = join(dir, 'summary.md');
  writeFileSync(summaryPath, '');
  const event = {
    action: 'synchronize',
    pull_request: eventPr,
    repository: { full_name: 'o/r' },
  };
  writeFileSync(eventPath, JSON.stringify(event));

  const store = {
    pulls: pulls.map((p) => ({ ...p })),
    filesByPull: new Map(Object.entries(filesByPull).map(([k, v]) => [Number(k), v])),
    comments: comments.map((c) => ({ ...c, user: c.user || { login: BOT_LOGIN } })),
    calls: [],
  };
  let nextId = 5000;

  const matchError = (method, pathname) =>
    errors.find(
      (e) =>
        e.method === method &&
        (e.exact ? pathname === e.pattern : pathname.includes(e.pattern)),
    );

  async function fakeFetch(url, init = {}) {
    const u = new URL(url);
    const method = (init.method || 'GET').toUpperCase();
    const pathname = u.pathname;
    const page = Number(u.searchParams.get('page') || '1');
    const perPage = Number(u.searchParams.get('per_page') || '30');
    const body = init.body ? JSON.parse(init.body) : undefined;
    store.calls.push({ method, url, pathname, page, search: u.search, body, headers: init.headers });

    const err = matchError(method, pathname);
    if (err) return jsonResponse({ message: err.message || 'Forbidden' }, err.status || 403);

    if (method === 'GET' && pathname === '/repos/o/r/pulls') {
      const slice = store.pulls.slice((page - 1) * perPage, page * perPage);
      return jsonResponse(slice);
    }
    let m = pathname.match(/^\/repos\/o\/r\/pulls\/(\d+)\/files$/);
    if (method === 'GET' && m) {
      const list = store.filesByPull.get(Number(m[1])) || [];
      return jsonResponse(list.slice((page - 1) * perPage, page * perPage));
    }
    m = pathname.match(/^\/repos\/o\/r\/issues\/(\d+)\/comments$/);
    if (method === 'GET' && m) {
      return jsonResponse(store.comments.slice((page - 1) * perPage, page * perPage));
    }
    if (method === 'POST' && m) {
      const created = {
        id: nextId++,
        user: { login: BOT_LOGIN },
        body: body.body,
      };
      store.comments.push(created);
      return jsonResponse(created, 201);
    }
    m = pathname.match(/^\/repos\/o\/r\/issues\/comments\/(\d+)$/);
    if (method === 'PATCH' && m) {
      const c = store.comments.find((x) => x.id === Number(m[1]));
      if (!c) return jsonResponse({ message: 'Not Found' }, 404);
      c.body = body.body;
      return jsonResponse(c);
    }
    return jsonResponse({ message: `unexpected ${method} ${pathname}` }, 404);
  }

  const logs = [];
  const warns = [];
  const env = {
    GITHUB_TOKEN: 'fake-token-value',
    GITHUB_REPOSITORY: 'o/r',
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_STEP_SUMMARY: summaryPath,
    GITHUB_API_URL: 'https://api.github.test',
  };
  return {
    env,
    store,
    logs,
    warns,
    fetch: fakeFetch,
    run: () =>
      run({
        fetch: fakeFetch,
        env,
        log: (x) => logs.push(x),
        warn: (x) => warns.push(x),
      }),
    summary: () => readFileSync(summaryPath, 'utf8'),
  };
}

const basePr = (number, login, ref = 'feat/x') => ({
  number,
  user: { login },
  head: { ref },
  html_url: `https://github.com/o/r/pull/${number}`,
});

test('main: có trùng → đăng một bình luận, ghi summary, bỏ qua dependabot/lockfile, tính tệp đổi tên', async (t) => {
  const h = makeHarness(t, {
    eventPr: basePr(1, 'alice', 'feat/current'),
    pulls: [
      basePr(1, 'alice', 'feat/current'),
      basePr(2, 'bob', 'feat/bob'),
      basePr(3, 'dependabot[bot]', 'deps'),
      basePr(4, 'carol', 'feat/carol'),
    ],
    filesByPull: {
      1: [
        { filename: 'src/a.ts' },
        { filename: 'src/old.ts', previous_filename: 'src/renamed.ts' },
        { filename: 'pnpm-lock.yaml' },
      ],
      2: [{ filename: 'src/a.ts', previous_filename: 'src/x.ts' }, { filename: 'pnpm-lock.yaml' }],
      3: [{ filename: 'src/a.ts' }],
      4: [{ filename: 'sub/pnpm-lock.yaml' }, { filename: 'src/other.ts' }],
    },
  });
  const result = await h.run();
  assert.equal(result.warnings.length, 0);
  assert.ok(h.summary().includes('#2'));
  assert.ok(h.summary().includes('src/a.ts'));
  assert.ok(!h.summary().includes('#3'));
  assert.ok(!h.summary().includes('pnpm-lock.yaml'));
  const commentCalls = h.store.calls.filter((c) => c.method === 'POST');
  assert.equal(commentCalls.length, 1);
  assert.ok(commentCalls[0].headers.Authorization.includes('Bearer'));
  assert.ok(commentCalls[0].body.body.includes(MARKER));
  assert.ok(commentCalls[0].body.body.includes('#2'));
  assertPrDestination(commentCalls[0].body.body, 2, 'https://github.com', '/o/r/pull/2');
  assert.ok(!commentCalls[0].body.body.includes('#3'));
  assert.equal(h.store.comments.length, 1);
});

test('main: đổi tên tệp ở PR hiện tại cũng tính trùng', async (t) => {
  const h = makeHarness(t, {
    eventPr: basePr(1, 'alice'),
    pulls: [basePr(1, 'alice'), basePr(2, 'bob')],
    filesByPull: {
      1: [{ filename: 'src/newName.ts', previous_filename: 'src/oldName.ts' }],
      2: [{ filename: 'src/oldName.ts' }],
    },
  });
  await h.run();
  assert.equal(h.store.comments.length, 1);
  assert.ok(h.store.comments[0].body.includes('src/oldName.ts'));
});

test('main: hết trùng → sửa bình luận cũ thành "không còn trùng"', async (t) => {
  const old = {
    id: 77,
    user: { login: BOT_LOGIN },
    body: `${MARKER}\n### Nhắc cũ\n`,
  };
  const h = makeHarness(t, {
    eventPr: basePr(1, 'alice'),
    pulls: [basePr(1, 'alice'), basePr(2, 'bob')],
    filesByPull: { 1: [{ filename: 'src/a.ts' }], 2: [{ filename: 'src/b.ts' }] },
    comments: [
      old,
      { id: 78, user: { login: 'someone-else' }, body: `${MARKER}\nkhông phải bot` },
    ],
  });
  await h.run();
  assert.equal(h.store.calls.filter((c) => c.method === 'POST').length, 0);
  const patches = h.store.calls.filter((c) => c.method === 'PATCH');
  assert.equal(patches.length, 1);
  assert.ok(patches[0].pathname.endsWith('/issues/comments/77'));
  assert.ok(h.store.comments[0].body.includes('không còn trùng'));
  assert.ok(h.store.comments[0].body.includes(COMMENT_FOOTER));
  assert.equal(h.store.comments.length, 2, 'không đụng bình luận của người khác');
  assert.ok(h.summary().includes('không có tệp nào trùng'));
});

test('main: bình luận bot đã đúng nội dung → không PATCH', async (t) => {
  const desired = buildComment([
    { number: 2, branch: 'feat/bob', url: 'https://github.com/o/r/pull/2', files: ['src/a.ts'] },
  ]);
  const h = makeHarness(t, {
    eventPr: basePr(1, 'alice'),
    pulls: [basePr(1, 'alice'), basePr(2, 'bob', 'feat/bob')],
    filesByPull: { 1: [{ filename: 'src/a.ts' }], 2: [{ filename: 'src/a.ts' }] },
    comments: [{ id: 90, user: { login: BOT_LOGIN }, body: desired }],
  });
  await h.run();
  assert.equal(h.store.calls.filter((c) => c.method === 'PATCH' || c.method === 'POST').length, 0);
});

test('main: chưa từng trùng → không đăng bình luận, vẫn ghi summary', async (t) => {
  const h = makeHarness(t, {
    eventPr: basePr(1, 'alice'),
    pulls: [basePr(1, 'alice'), basePr(2, 'bob')],
    filesByPull: { 1: [{ filename: 'src/a.ts' }], 2: [{ filename: 'src/b.ts' }] },
  });
  await h.run();
  assert.equal(h.store.calls.filter((c) => c.method === 'POST' || c.method === 'PATCH').length, 0);
  assert.ok(h.summary().includes('#1'));
  assert.ok(h.summary().includes('không có tệp nào trùng'));
});

test('main: PR hiện tại của dependabot → chỉ ghi summary rồi thoát', async (t) => {
  const h = makeHarness(t, {
    eventPr: basePr(1, 'dependabot[bot]', 'dependabot/npm'),
    pulls: [basePr(1, 'dependabot[bot]'), basePr(2, 'bob')],
    filesByPull: { 1: [{ filename: 'src/a.ts' }], 2: [{ filename: 'src/a.ts' }] },
  });
  await h.run();
  assert.equal(h.store.calls.length, 0, 'không gọi API nào');
  assert.ok(h.summary().includes('dependabot'));
  assert.equal(h.store.comments.length, 0);
});

test('main: lỗi 403 khi bình luận (token chỉ đọc / fork) → cảnh báo, không ném lỗi, vẫn có summary', async (t) => {
  const h = makeHarness(t, {
    eventPr: basePr(1, 'alice'),
    pulls: [basePr(1, 'alice'), basePr(2, 'bob')],
    filesByPull: { 1: [{ filename: 'src/a.ts' }], 2: [{ filename: 'src/a.ts' }] },
    errors: [{ method: 'POST', pattern: '/issues/1/comments', status: 403, message: 'Resource not accessible' }],
  });
  const res = await h.run();
  assert.equal(res.warnings.length, 1);
  assert.ok(res.warnings[0].includes('403'));
  assert.ok(h.warns.some((w) => w.includes('403')));
  assert.ok(h.summary().includes('Cảnh báo'));
  assert.ok(h.summary().includes('403'));
  assert.equal(h.store.comments.length, 0);
});

test('main: lỗi API khi lấy danh sách PR → cảnh báo, không bình luận, vẫn ghi summary', async (t) => {
  const h = makeHarness(t, {
    eventPr: basePr(1, 'alice'),
    pulls: [basePr(2, 'bob')],
    filesByPull: { 1: [{ filename: 'src/a.ts' }], 2: [{ filename: 'src/a.ts' }] },
    errors: [
      { method: 'GET', pattern: '/repos/o/r/pulls', exact: true, status: 500, message: 'boom' },
    ],
  });
  const res = await h.run();
  assert.ok(res.warnings.length >= 1);
  assert.equal(h.store.calls.filter((c) => c.method === 'POST' || c.method === 'PATCH').length, 0);
  assert.ok(h.summary().includes('Cảnh báo'));
});

test('main: thiếu token → cảnh báo, vẫn ghi summary, không gọi API', async (t) => {
  const h = makeHarness(t, {
    eventPr: basePr(1, 'alice'),
    pulls: [basePr(2, 'bob')],
    filesByPull: { 1: [{ filename: 'src/a.ts' }], 2: [{ filename: 'src/a.ts' }] },
  });
  h.env.GITHUB_TOKEN = '';
  await h.run();
  assert.ok(h.warns.some((w) => w.includes('token')));
  assert.equal(h.store.calls.filter((c) => c.method === 'POST' || c.method === 'PATCH').length, 0);
  assert.ok(h.summary().includes('#1'));
});

test('main: có nhiều bình luận cũ → chỉ sửa bình luận đầu tiên của bot có marker', async (t) => {
  const h = makeHarness(t, {
    eventPr: basePr(1, 'alice'),
    pulls: [basePr(1, 'alice'), basePr(2, 'bob')],
    filesByPull: { 1: [{ filename: 'src/a.ts' }], 2: [{ filename: 'src/a.ts' }] },
    comments: [
      { id: 1, user: { login: BOT_LOGIN }, body: `${MARKER}\ncũ 1` },
      { id: 2, user: { login: BOT_LOGIN }, body: `${MARKER}\ncũ 2` },
    ],
  });
  await h.run();
  const patches = h.store.calls.filter((c) => c.method === 'PATCH');
  assert.equal(patches.length, 1);
  assert.ok(patches[0].pathname.endsWith('/issues/comments/1'));
});
