// Kiểm thử công cụ "ai đang giữ việc": node --test tools/ai-dang-giu/ai-dang-giu.test.mjs
// Không gọi mạng thật: mọi lệnh ngoài đều được giả lập (exec giả) hoặc PATH rỗng.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  buildReport,
  contentContainsBranch,
  formatFiles,
  isLockfile,
  issueMatchesBranch,
  matchTarget,
  normalizeArg,
  parseJqLines,
  parseStatusPorcelainZ,
  parseWorktreesPorcelain,
  pathMatchesArg,
  sanitizeInline,
} from './lib.mjs';
import { run, USAGE } from './main.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MAIN = join(HERE, 'main.mjs');
const NOW = Date.UTC(2026, 11, 25, 9, 0, 0);
const NOW_S = Math.floor(NOW / 1000);

// ---------- Hàm thuần ----------

test('lib: sanitizeInline loại ký tự điều khiển, gộp khoảng trắng', () => {
  assert.equal(sanitizeInline(null), '');
  assert.equal(sanitizeInline('  a\x1b[31m\n\tb\u0007  '), 'a [31m b');
  assert.doesNotMatch(sanitizeInline('x\u0000\u0007\ny'), /[\u0000-\u001f]/);
});

test('lib: đường dẫn Windows, khớp đúng/tiền tố thư mục/đuôi theo ranh giới "/"', () => {
  assert.equal(normalizeArg(' apps\\gateway\\src\\ '), 'apps/gateway/src');
  assert.equal(normalizeArg('./src//a.ts'), 'src/a.ts');
  assert.equal(normalizeArg('.'), '');
  assert.equal(pathMatchesArg('src/a.ts', 'src/a.ts'), true);
  assert.equal(pathMatchesArg('src/a.ts', 'src'), true);
  assert.equal(pathMatchesArg('apps/web/src/a.ts', 'src/a.ts'), true);
  assert.equal(pathMatchesArg('apps/web/xsrc/a.ts', 'src/a.ts'), false);
  assert.equal(pathMatchesArg('src/a.ts.bak', 'src/a.ts'), false);
  assert.equal(pathMatchesArg('src/b.ts', 'src/a.ts'), false);
  assert.equal(isLockfile('pnpm-lock.yaml'), true);
  assert.equal(isLockfile('apps/gateway/pnpm-lock.yaml'), true);
  assert.equal(isLockfile('apps/gateway/pnpm-lock.yaml.bak'), false);
  assert.equal(isLockfile('pnpm-lock.yaml/readme.md'), false);
});

test('lib: matchTarget khớp đường dẫn + từ khóa không phân biệt hoa thường, bỏ pnpm-lock.yaml', () => {
  const target = {
    title: 'Không khớp',
    body: 'Có Đăng Nhập ở đây',
    branch: 'feat/Login',
    paths: ['docs/x.md', 'apps/a.ts', 'pnpm-lock.yaml', 'apps\\b.ts'],
  };
  assert.equal(matchTarget(target, ['đăng nhập']).matched, true);
  assert.equal(matchTarget(target, ['LOGIN']).matched, true);
  assert.equal(matchTarget(target, ['không có gì']).matched, false);
  assert.deepEqual(matchTarget(target, ['apps']).matchedPaths, ['apps/a.ts', 'apps/b.ts']);
  assert.deepEqual(matchTarget(target, ['apps\\a.ts']).matchedPaths, ['apps/a.ts']);
  assert.equal(matchTarget(target, ['pnpm-lock.yaml']).matched, false);
  assert.equal(matchTarget({ title: '', body: '', branch: '', paths: ['pnpm-lock.yaml'] }, ['lock']).matched, false);
});

test('lib: contentContainsBranch khớp đúng ranh giới token, bỏ nhánh rỗng/main', () => {
  assert.equal(contentContainsBranch('## Nhánh\na/sua\n', 'a/sua'), true);
  assert.equal(contentContainsBranch('nhánh `a/sua`, xong', 'a/sua'), true);
  assert.equal(contentContainsBranch('(a/sua)', 'a/sua'), true);
  assert.equal(contentContainsBranch('a/sua.', 'a/sua'), true);
  assert.equal(contentContainsBranch('a/sua\nkhác', 'a/sua'), true);
  assert.equal(contentContainsBranch('a/sua-2', 'a/sua'), false);
  assert.equal(contentContainsBranch('a/sua2', 'a/sua'), false);
  assert.equal(contentContainsBranch('x/a/sua', 'a/sua'), false);
  assert.equal(contentContainsBranch('a/sua/x', 'a/sua'), false);
  assert.equal(contentContainsBranch('a/sua\n', ''), false);
  assert.equal(contentContainsBranch('main', 'main'), false);
  assert.equal(contentContainsBranch('nhánh main', ' main '), false);
  assert.equal(
    issueMatchesBranch({ title: 'Sửa', body: '## Nhánh\nfeat/mine\n' }, 'feat/mine'),
    true,
  );
  assert.equal(
    issueMatchesBranch({ title: 'feat/mine ngắn', body: '' }, 'feat/mine'),
    true,
  );
  assert.equal(
    issueMatchesBranch({ title: 'Sửa', body: '## Nhánh\nfeat/mine-2\n' }, 'feat/mine'),
    false,
  );
});

test('lib: parseStatusPorcelainZ tính cả đường dẫn cũ khi đổi tên/copy', () => {
  const out = ' M src/a.ts\0R  src/new.ts\0src/old.ts\0?? space file.ts\0C  copy.ts\0copy-src.ts\0';
  assert.deepEqual(parseStatusPorcelainZ(out), [
    'src/a.ts',
    'src/new.ts',
    'src/old.ts',
    'space file.ts',
    'copy.ts',
    'copy-src.ts',
  ]);
});

test('lib: parseWorktreesPorcelain đọc path, branch, bare, detached, prunable', () => {
  const text =
    'worktree C:/repo/wt\r\nHEAD abc\r\nbranch refs/heads/feat/x\r\n\r\n' +
    'worktree /repo/det\r\nHEAD def\r\ndetached\r\n\r\n' +
    'worktree /repo/bare\r\nbare\r\n\r\n' +
    'worktree /repo/gone\r\nHEAD ghi\r\nbranch refs/heads/gone\r\n' +
    'prunable gitdir file points to non-existent location\r\n';
  assert.deepEqual(parseWorktreesPorcelain(text), [
    { path: 'C:/repo/wt', branch: 'feat/x', bare: false, detached: false, prunable: false },
    { path: '/repo/det', branch: '', bare: false, detached: true, prunable: false },
    { path: '/repo/bare', branch: '', bare: true, detached: false, prunable: false },
    { path: '/repo/gone', branch: 'gone', bare: false, detached: false, prunable: true },
  ]);
});

test('lib: parseJqLines và formatFiles (tối đa 10, "và N tệp nữa")', () => {
  assert.deepEqual(parseJqLines('a.ts\r\n\nb.ts\n'), ['a.ts', 'b.ts']);
  assert.equal(formatFiles([]), '');
  assert.equal(formatFiles(['a', 'b'], 1), 'a và 1 tệp nữa');
  const many = Array.from({ length: 12 }, (_, i) => `f${i}`);
  assert.equal(formatFiles(many), 'f0, f1, f2, f3, f4, f5, f6, f7, f8, f9 và 2 tệp nữa');
});

// ---------- run() với exec giả ----------

function fakeExec(opts = {}) {
  const data = {
    issues: [],
    prs: [],
    prFiles: {},
    refs: [],
    revCount: {},
    diffs: {},
    worktrees: '',
    statuses: {},
    root: '/repo/wt',
    currentBranch: 'feat/mine',
    errors: {},
    ...opts,
  };
  const calls = [];

  async function exec(cmd, args, options = {}) {
    calls.push({ cmd, args: [...args], options });
    const key = (() => {
      if (cmd === 'gh') {
        if (args[0] === 'issue') return 'gh-issue';
        if (args[0] === 'pr') return 'gh-pr';
        if (args[0] === 'api') {
          const hit = args.find((a) => /\/pulls\/\d+\/files$/.test(a));
          const n = hit ? hit.match(/pulls\/(\d+)\/files/)[1] : '';
          return `gh-files-${n}`;
        }
      }
      if (cmd === 'git') {
        if (args[0] === 'fetch') return 'git-fetch';
        if (args[0] === 'rev-parse') return 'git-root';
        if (args[0] === 'branch') return 'git-branch';
        if (args[0] === 'for-each-ref') return 'git-refs';
        if (args[0] === 'rev-list') return `git-revlist:${args[args.length - 1]}`;
        if (args[0] === 'diff') return `git-diff:${args[args.length - 1]}`;
        if (args[0] === 'worktree') return 'git-worktrees';
        if (args[0] === '-C' && args[2] === 'status') return `git-status:${args[1]}`;
      }
      return `${cmd}:${args[0] ?? ''}`;
    })();

    const err =
      typeof data.errors === 'function'
        ? data.errors(key, cmd, args, options)
        : data.errors[key];
    if (err) {
      const e = new Error(err.message || 'lỗi giả');
      if (err.code) e.code = err.code;
      if (err.status !== undefined) e.status = err.status;
      if (err.stderr !== undefined) e.stderr = err.stderr;
      throw e;
    }

    if (key === 'gh-issue') return JSON.stringify(data.issues);
    if (key === 'gh-pr') return JSON.stringify(data.prs);
    if (key.startsWith('gh-files-')) return data.prFiles[key.slice('gh-files-'.length)] ?? '';
    if (key === 'git-root') return `${data.root}\n`;
    if (key === 'git-branch') return `${data.currentBranch}\n`;
    if (key === 'git-fetch') return '';
    if (key === 'git-refs') return data.refs.map((r) => `${r.name}\t${r.ts}`).join('\n');
    if (key.startsWith('git-revlist:')) {
      const ref = key.slice('git-revlist:'.length).replace(/^origin\/main\.\./, '');
      return `${data.revCount[ref] ?? 0}\n`;
    }
    if (key.startsWith('git-diff:')) {
      const ref = key.slice('git-diff:'.length).replace(/^origin\/main\.\.\./, '');
      return data.diffs[ref] ?? '';
    }
    if (key === 'git-worktrees') return data.worktrees;
    if (key.startsWith('git-status:')) return data.statuses[key.slice('git-status:'.length)] ?? '';
    throw new Error(`fakeExec không xử lý ${cmd} ${args.join(' ')}`);
  }

  return { exec, calls, data };
}

function baseFixture(overrides = {}) {
  return {
    issues: [],
    prs: [],
    prFiles: {},
    refs: [
      { name: 'origin/HEAD', ts: NOW_S },
      { name: 'origin/main', ts: NOW_S },
    ],
    worktrees: 'worktree /repo/wt\nHEAD abc\nbranch refs/heads/feat/mine\n\n',
    statuses: { '/repo/wt': '' },
    root: '/repo/wt',
    currentBranch: 'feat/mine',
    ...overrides,
  };
}

test('run: kiểm đủ 4 nguồn, không ai giữ → exit 0, gọi lệnh đọc đúng tham số', async () => {
  const f = fakeExec(baseFixture());
  const r = await run({ argv: ['src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 0, r.text);
  assert.equal(r.holders, 0);
  assert.equal(r.incomplete, false);
  assert.match(r.text, /không ai đang giữ/i);

  const fetchCall = f.calls.find((c) => c.cmd === 'git' && c.args[0] === 'fetch');
  assert.deepEqual(fetchCall.args, ['fetch', '--quiet', 'origin']);

  const issueCall = f.calls.find((c) => c.cmd === 'gh' && c.args[0] === 'issue');
  assert.deepEqual(issueCall.args, [
    'issue',
    'list',
    '--state',
    'open',
    '--limit',
    '500',
    '--json',
    'number,title,body,url',
  ]);

  const prCall = f.calls.find((c) => c.cmd === 'gh' && c.args[0] === 'pr');
  assert.deepEqual(prCall.args, [
    'pr',
    'list',
    '--state',
    'open',
    '--limit',
    '500',
    '--json',
    'number,title,body,headRefName,url,isDraft,isCrossRepository',
  ]);

  const wtCall = f.calls.find((c) => c.cmd === 'git' && c.args[0] === 'worktree');
  assert.deepEqual(wtCall.args, ['worktree', 'list', '--porcelain']);

  const statusCall = f.calls.find((c) => c.cmd === 'git' && c.args[0] === '-C');
  assert.ok(statusCall.args.includes('--porcelain'));
  assert.ok(statusCall.args.includes('-z'));
  assert.ok(statusCall.args.includes('--untracked-files=all'));
  assert.equal(statusCall.options.env.GIT_OPTIONAL_LOCKS, '0');

  // Chỉ đọc: không có lệnh tạo/sửa issue, PR, bình luận.
  for (const c of f.calls) {
    if (c.cmd === 'gh' && c.args[0] === 'issue') assert.equal(c.args[1], 'list');
    if (c.cmd === 'gh' && c.args[0] === 'pr') assert.equal(c.args[1], 'list');
    if (c.cmd === 'gh' && c.args[0] === 'api') assert.ok(c.args[1] === '--paginate');
  }
});

test('run: PR khớp qua tệp, bỏ lockfile, tối đa 10 tệp + "và N tệp nữa", có previous_filename', async () => {
  const files = Array.from({ length: 12 }, (_, i) => `src/f${String(i).padStart(2, '0')}.ts`);
  const pr = {
    number: 7,
    title: 'Sửa lỗi',
    body: '',
    headRefName: 'feat/a',
    url: 'https://github.com/o/r/pull/7',
    isDraft: true,
    isCrossRepository: false,
  };
  const f = fakeExec(
    baseFixture({
      prs: [pr],
      prFiles: { 7: [...files.map((x) => `${x}\n`), 'old/keep.ts\n', 'pnpm-lock.yaml\n'].join('') },
    }),
  );
  const r = await run({ argv: ['src'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 1, r.text);
  assert.equal(r.holders, 1);
  assert.match(r.text, /#7/);
  assert.match(r.text, /https:\/\/github\.com\/o\/r\/pull\/7/);
  assert.match(r.text, /nhánh feat\/a/);
  assert.match(r.text, /nháp/);
  assert.match(r.text, /và 2 tệp nữa/);
  assert.ok(!r.text.includes('pnpm-lock.yaml'));

  const apiCall = f.calls.find((c) => c.cmd === 'gh' && c.args[0] === 'api');
  assert.deepEqual(apiCall.args.slice(0, 3), [
    'api',
    '--paginate',
    'repos/{owner}/{repo}/pulls/7/files',
  ]);
  const jq = apiCall.args[apiCall.args.indexOf('--jq') + 1];
  assert.match(jq, /previous_filename/);

  // Khớp qua tên tệp cũ (previous_filename), tham số kiểu đường dẫn Windows.
  const f2 = fakeExec(
    baseFixture({
      prs: [{ ...pr, number: 8, title: 'Khác', isDraft: false }],
      prFiles: { 8: 'new/renamed.ts\nold/keep.ts\n' },
    }),
  );
  const r2 = await run({ argv: ['old\\keep.ts'], cwd: '/repo/wt', exec: f2.exec, env: {}, now: NOW });
  assert.equal(r2.exitCode, 1, r2.text);
  assert.match(r2.text, /#8/);
  assert.match(r2.text, /old\/keep\.ts/);
  assert.ok(!r2.text.includes('new/renamed.ts'));
});

test('run: issue khớp từ khóa không phân biệt hoa thường; ký tự điều khiển bị lọc', async () => {
  const f = fakeExec(
    baseFixture({
      issues: [
        {
          number: 3,
          title: '\x1b[31mLỗi ĐĂNG NHẬP\x07\nngay',
          body: '',
          url: 'https://github.com/o/r/issues/3',
        },
        { number: 4, title: 'Khác', body: 'không liên quan', url: 'https://github.com/o/r/issues/4' },
      ],
    }),
  );
  const r = await run({ argv: ['đăng nhập'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 1, r.text);
  assert.match(r.text, /#3/);
  assert.match(r.text, /https:\/\/github\.com\/o\/r\/issues\/3/);
  assert.ok(!r.text.includes('#4'));
  assert.doesNotMatch(r.text, /[\u0000-\u0008\u000b-\u001f\u007f]/);
});

test('run: nguồn lỗi → ghi rõ KHÔNG kiểm được, exit 2, không kết luận chưa ai giữ', async () => {
  const f = fakeExec(baseFixture({ errors: { 'gh-issue': { code: 'ENOENT' } } }));
  const r = await run({ argv: ['src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 2, r.text);
  assert.equal(r.incomplete, true);
  assert.equal(r.holders, 0);
  assert.match(r.text, /KHÔNG kiểm được issue đang mở/);
  assert.match(r.text, /không tìm thấy lệnh gh/);
  assert.doesNotMatch(r.text, /chưa ai giữ/i);
  assert.doesNotMatch(r.text, /không ai (đang )?giữ/i);
});

test('run: có người giữ dù nguồn khác lỗi → exit 1, vẫn nêu KHÔNG kiểm được', async () => {
  const f = fakeExec(
    baseFixture({
      issues: [
        { number: 1, title: 'Sửa src/a.ts', body: '', url: 'https://github.com/o/r/issues/1' },
      ],
      errors: { 'gh-pr': { status: 1, stderr: 'not logged in\n' } },
    }),
  );
  const r = await run({ argv: ['src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 1, r.text);
  assert.equal(r.holders, 1);
  assert.match(r.text, /CÓ 1 mục/);
  assert.match(r.text, /KHÔNG kiểm được PR đang mở/);
  assert.match(r.text, /gh lỗi \(mã 1\): not logged in/);
});

test('run: --no-fetch bỏ qua git fetch', async () => {
  const f = fakeExec(baseFixture());
  const r = await run({ argv: ['--no-fetch', 'src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 0, r.text);
  assert.ok(!f.calls.some((c) => c.cmd === 'git' && c.args[0] === 'fetch'));
});

test('run: issue ghi đúng tên nhánh hiện tại → (của bạn), không tính người giữ', async () => {
  const f = fakeExec(
    baseFixture({
      issues: [
        {
          number: 21,
          title: 'Sửa src/a.ts',
          body: '## Người hoặc tên phiên agent\nPhiên X\n## Nhánh\nfeat/mine\n## Tệp\na.ts\n',
          url: 'https://github.com/o/r/issues/21',
        },
      ],
    }),
  );
  const r = await run({ argv: ['src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 0, r.text);
  assert.equal(r.holders, 0);
  assert.match(r.text, /#21 .*\(của bạn\)/);
  assert.doesNotMatch(r.text, /CÓ \d+ mục/);
  assert.match(r.text, /không ai đang giữ/);
});

test('run: issue của nhánh khác vẫn tính người giữ', async () => {
  const f = fakeExec(
    baseFixture({
      issues: [
        {
          number: 22,
          title: 'Sửa src/a.ts',
          body: '## Nhánh\nfeat/other\n## Tệp\na.ts\n',
          url: 'https://github.com/o/r/issues/22',
        },
      ],
    }),
  );
  const r = await run({ argv: ['src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 1, r.text);
  assert.equal(r.holders, 1);
  assert.match(r.text, /#22/);
  assert.ok(!r.text.includes('(của bạn)'));
});

test('run: tên nhánh chỉ là tiền tố của nhánh khác → không phải của bạn', async () => {
  const f = fakeExec(
    baseFixture({
      issues: [
        {
          number: 23,
          title: 'Sửa src/a.ts',
          body: '## Nhánh\nfeat/mine-2\n## Tệp\na.ts\n',
          url: 'https://github.com/o/r/issues/23',
        },
      ],
    }),
  );
  const r = await run({ argv: ['src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 1, r.text);
  assert.equal(r.holders, 1);
  assert.ok(!r.text.includes('(của bạn)'));
});

test('run: đang ở nhánh main → issue ghi "main" không được coi là của bạn', async () => {
  const f = fakeExec(
    baseFixture({
      currentBranch: 'main',
      worktrees: 'worktree /repo/wt\nHEAD abc\nbranch refs/heads/main\n\n',
      issues: [
        {
          number: 24,
          title: 'Sửa src/a.ts',
          body: '## Nhánh\nmain\n## Tệp\na.ts\n',
          url: 'https://github.com/o/r/issues/24',
        },
      ],
    }),
  );
  const r = await run({ argv: ['src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 1, r.text);
  assert.equal(r.holders, 1);
  assert.ok(!r.text.includes('(của bạn)'));
});

test('run: worktree/nhánh/PR hiện tại đánh dấu "(của bạn)" và không tính là người khác giữ', async () => {
  const worktrees = [
    'worktree /repo/wt',
    'HEAD aaa',
    'branch refs/heads/feat/mine',
    '',
    'worktree /repo/other',
    'HEAD bbb',
    'branch refs/heads/other',
    '',
  ].join('\n');
  const f = fakeExec(
    baseFixture({
      refs: [
        { name: 'origin/main', ts: NOW_S },
        { name: 'origin/feat/mine', ts: NOW_S },
      ],
      revCount: { 'origin/feat/mine': 2 },
      diffs: { 'origin/feat/mine': 'src/a.ts\0' },
      prs: [
        {
          number: 5,
          title: 'Sửa',
          body: '',
          headRefName: 'feat/mine',
          url: 'https://github.com/o/r/pull/5',
          isDraft: false,
          isCrossRepository: false,
        },
      ],
      prFiles: { 5: 'src/a.ts\n' },
      worktrees,
      statuses: { '/repo/wt': ' M src/a.ts\0', '/repo/other': '' },
    }),
  );
  const r = await run({ argv: ['src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 0, r.text);
  assert.equal(r.holders, 0);
  assert.ok(r.text.includes('(của bạn)'));
  assert.ok((r.text.match(/\(của bạn\)/g) || []).length >= 3, r.text);
  assert.doesNotMatch(r.text, /CÓ \d+ mục/);

  const otherStatus = f.calls.find((c) => c.cmd === 'git' && c.args[0] === '-C' && c.args[1] === '/repo/other');
  assert.ok(otherStatus, 'phải kiểm status worktree khác');
  assert.equal(otherStatus.options.env.GIT_OPTIONAL_LOCKS, '0');
});

test('run: worktree khác có tệp chưa commit (kể cả tên cũ khi đổi tên) → exit 1', async () => {
  const worktrees = ['worktree /repo/other', 'HEAD bbb', 'branch refs/heads/feat/other', ''].join('\n');
  const f = fakeExec(
    baseFixture({
      worktrees,
      statuses: { '/repo/other': 'R  src/new.ts\0src/old.ts\0?? docs/moi.md\0' },
    }),
  );
  const r = await run({ argv: ['src/old.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 1, r.text);
  assert.equal(r.holders, 1);
  assert.match(r.text, /\/repo\/other/);
  assert.match(r.text, /nhánh feat\/other/);
  assert.match(r.text, /src\/old\.ts/);
});

test('run: worktree prunable (thư mục đã mất) được bỏ qua, không tính lỗi', async () => {
  const worktrees = [
    'worktree /repo/wt',
    'HEAD aaa',
    'branch refs/heads/feat/mine',
    '',
    'worktree /repo/gone',
    'HEAD ccc',
    'branch refs/heads/gone',
    'prunable gitdir file points to non-existent location',
    '',
  ].join('\n');
  const f = fakeExec(
    baseFixture({
      worktrees,
      errors: { 'git-status:/repo/gone': { status: 128, stderr: 'cannot change to\n' } },
    }),
  );
  const r = await run({ argv: ['src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 0, r.text);
  assert.equal(r.incomplete, false);
  assert.doesNotMatch(r.text, /KHÔNG kiểm được worktree/);
  assert.ok(!f.calls.some((c) => c.cmd === 'git' && c.args[0] === '-C' && c.args[1] === '/repo/gone'));
});

test('run: nhánh remote mới chưa vào origin/main → exit 1; bỏ nhánh cũ, nhánh đã gộp, lockfile', async () => {
  const refs = [
    { name: 'origin/main', ts: NOW_S },
    { name: 'origin/feat/fix', ts: NOW_S },
    { name: 'origin/feat/cu', ts: NOW_S - 8 * 24 * 3600 },
    { name: 'origin/feat/merged', ts: NOW_S },
  ];
  const f = fakeExec(
    baseFixture({
      refs,
      revCount: { 'origin/feat/fix': 2, 'origin/feat/merged': 0 },
      diffs: { 'origin/feat/fix': 'src/a.ts\0pnpm-lock.yaml\0' },
    }),
  );
  const r = await run({ argv: ['src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 1, r.text);
  assert.match(r.text, /origin\/feat\/fix/);
  assert.match(r.text, /src\/a\.ts/);
  assert.ok(!r.text.includes('pnpm-lock.yaml'));
  assert.ok(!r.text.includes('origin/feat/cu'));
  assert.ok(!r.text.includes('origin/feat/merged'));
  assert.ok(
    f.calls.some(
      (c) => c.cmd === 'git' && c.args[0] === 'diff' && c.args[3] === 'origin/main...origin/feat/fix',
    ),
  );
  assert.ok(
    !f.calls.some((c) => c.cmd === 'git' && c.args[0] === 'rev-list' && c.args[3].endsWith('origin/feat/cu')),
    'nhánh quá 7 ngày không cần chạy rev-list',
  );
});

test('run: lỗi lấy tệp một PR → KHÔNG kiểm được PR đang mở (exit 2 nếu không có ai giữ)', async () => {
  const pr = {
    number: 6,
    title: 'Sửa gì đó',
    body: '',
    headRefName: 'feat/b',
    url: 'https://github.com/o/r/pull/6',
    isDraft: false,
    isCrossRepository: false,
  };
  const fixture = baseFixture({
    prs: [pr],
    errors: { 'gh-files-6': { status: 1, stderr: 'boom\n' } },
  });

  const f = fakeExec(fixture);
  const r = await run({ argv: ['src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 2, r.text);
  assert.match(r.text, /KHÔNG kiểm được PR đang mở/);
  assert.match(r.text, /PR #6/);

  // Nếu tiêu đề PR khớp thì vẫn báo có người giữ (exit 1) kèm cảnh báo thiếu tệp.
  const f2 = fakeExec(fixture);
  const r2 = await run({ argv: ['sửa gì'], cwd: '/repo/wt', exec: f2.exec, env: {}, now: NOW });
  assert.equal(r2.exitCode, 1, r2.text);
  assert.equal(r2.holders, 1);
  assert.match(r2.text, /#6/);
  assert.match(r2.text, /KHÔNG kiểm được PR đang mở/);
});

test('run: git fetch lỗi → KHÔNG kiểm được nhánh remote, exit 2', async () => {
  const f = fakeExec(
    baseFixture({
      errors: { 'git-fetch': { status: 128, stderr: 'fatal: could not read from remote\n' } },
    }),
  );
  const r = await run({ argv: ['src/a.ts'], cwd: '/repo/wt', exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 2, r.text);
  assert.match(r.text, /KHÔNG kiểm được nhánh remote/);
  assert.match(r.text, /git lỗi \(mã 128\): fatal: could not read/);
});

test('run: thiếu tham số → exit 2, in cách dùng, không gọi lệnh nào', async () => {
  const f = fakeExec(baseFixture());
  const r = await run({ argv: [], exec: f.exec, env: {}, now: NOW });
  assert.equal(r.exitCode, 2);
  assert.match(r.text, /Thiếu tham số/);
  assert.ok(r.text.includes(USAGE));
  assert.equal(f.calls.length, 0);

  const r2 = await run({ argv: ['--no-fetch'], exec: f.exec, env: {}, now: NOW });
  assert.equal(r2.exitCode, 2);
  assert.equal(f.calls.length, 0);
});

test('buildReport: nhóm theo nguồn, nêu số mục, link/nhánh/đường dẫn, (của bạn)', () => {
  const rep = buildReport({
    args: ['a.ts'],
    issues: { ok: true, error: '', items: [{ number: 1, title: 'I', url: 'u1' }] },
    prs: {
      ok: true,
      error: '',
      items: [
        { number: 2, title: 'P', branch: 'feat/b', url: 'u2', matchedPaths: ['a.ts'], isSelf: false },
      ],
    },
    branches: { ok: false, error: 'hỏng', items: [] },
    worktrees: { ok: true, error: '', items: [] },
  });
  assert.equal(rep.exitCode, 1);
  assert.equal(rep.incomplete, true);
  assert.match(rep.text, /Issue đang mở khớp \(1\)/);
  assert.match(rep.text, /PR đang mở khớp \(1\)/);
  assert.match(rep.text, /KHÔNG kiểm được nhánh remote: hỏng/);
  assert.match(rep.text, /#1 I — u1/);
  assert.match(rep.text, /#2 P \(nhánh feat\/b\) — u2/);
});

// ---------- Chạy thật main.mjs, không gọi mạng ----------

test('CLI: thiếu tham số → exit 2; thiếu gh/git (PATH rỗng) → KHÔNG kiểm được, exit 2', () => {
  const r1 = spawnSync(process.execPath, [MAIN], { encoding: 'utf8' });
  assert.equal(r1.status, 2);
  assert.match(r1.stdout, /Thiếu tham số/);

  const r2 = spawnSync(process.execPath, [MAIN, '--no-fetch', 'abc'], {
    cwd: tmpdir(),
    encoding: 'utf8',
    env: { ...process.env, PATH: '', Path: '' },
  });
  assert.equal(r2.status, 2, r2.stderr);
  assert.match(r2.stderr, /Đang dò, có thể mất một lúc…/);
  assert.match(r2.stdout, /KHÔNG kiểm được issue đang mở/);
  assert.match(r2.stdout, /KHÔNG kiểm được PR đang mở/);
  assert.match(r2.stdout, /KHÔNG kiểm được nhánh remote/);
  assert.match(r2.stdout, /KHÔNG kiểm được worktree/);
  assert.doesNotMatch(r2.stdout, /chưa ai giữ/i);
});
