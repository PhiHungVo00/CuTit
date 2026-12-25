// Công cụ CHỈ ĐỌC: "ai đang giữ việc này" (issue/PR mở, nhánh remote mới, worktree có thay đổi chưa commit).
// Chạy: node tools/ai-dang-giu/main.mjs <đường-dẫn-tệp|thư-mục|từ-khóa> [thêm...] [--no-fetch]
// Node thuần, không phụ thuộc gói. Mọi lệnh ngoài gọi bằng execFile bất đồng bộ với mảng tham số (không qua shell).
// Không tạo/sửa issue, PR hay tệp nào; chỉ đọc (riêng git fetch --quiet origin khi không có --no-fetch).

import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildReport,
  isLockfile,
  issueMatchesBranch,
  matchTarget,
  normalizeRepoPath,
  parseJqLines,
  parseStatusPorcelainZ,
  parseWorktreesPorcelain,
  sanitizeInline,
} from './lib.mjs';

export const USAGE =
  'node tools/ai-dang-giu/main.mjs <đường-dẫn-tệp|thư-mục|từ-khóa> [thêm...] [--no-fetch]';

const MAX_BUFFER = 64 * 1024 * 1024;
const CONCURRENCY = 12;

export function defaultExec(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      {
        encoding: 'utf8',
        maxBuffer: MAX_BUFFER,
        windowsHide: true,
        ...options,
      },
      (err, stdout, stderr) => {
        if (err) {
          if (err.stderr == null && stderr != null) err.stderr = stderr;
          if (err.stdout == null && stdout != null) err.stdout = stdout;
          reject(err);
          return;
        }
        resolve(stdout);
      },
    );
  });
}

export function errorReason(err, cmd) {
  if (err && err.code === 'ENOENT') return `không tìm thấy lệnh ${cmd}`;
  let stderr = err?.stderr;
  if (Buffer.isBuffer(stderr)) stderr = stderr.toString('utf8');
  const firstLine =
    typeof stderr === 'string'
      ? stderr
          .split(/\r?\n/)
          .map((s) => s.trim())
          .find(Boolean)
      : '';
  const raw = firstLine || err?.message || String(err) || 'lỗi không rõ';
  const clean = sanitizeInline(raw).slice(0, 300) || 'lỗi không rõ';
  if (err && typeof err.status === 'number') return `${cmd} lỗi (mã ${err.status}): ${clean}`;
  return clean;
}

async function attempt(exec, cmd, args, opts) {
  try {
    const out = await exec(cmd, args, opts);
    const stdout = Buffer.isBuffer(out) ? out.toString('utf8') : String(out ?? '');
    return { ok: true, stdout };
  } catch (err) {
    return { ok: false, error: errorReason(err, cmd) };
  }
}

// Chạy tối đa `limit` việc cùng lúc, trả kết quả theo đúng thứ tự đầu vào.
async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const count = Math.min(Math.max(1, limit), items.length);
  const runners = [];
  for (let i = 0; i < count; i += 1) {
    runners.push(
      (async () => {
        while (next < items.length) {
          const idx = next;
          next += 1;
          results[idx] = await worker(items[idx], idx);
        }
      })(),
    );
  }
  await Promise.all(runners);
  return results;
}

function canonicalFs(p) {
  let out = String(p ?? '');
  try {
    out = realpathSync.native(out);
  } catch {
    try {
      out = realpathSync(out);
    } catch {
      // giữ nguyên đường dẫn
    }
  }
  out = resolve(out).replace(/\\/g, '/').replace(/\/+$/, '');
  if (process.platform === 'win32') out = out.toLowerCase();
  return out;
}

function parseJsonArray(stdout) {
  const data = JSON.parse(stdout);
  if (!Array.isArray(data)) throw new Error('dữ liệu trả về không phải mảng');
  return data;
}

/**
 * Chạy toàn bộ luồng dò. Trả về Promise<{ exitCode, text, holders, incomplete }>.
 * Nhận exec/cwd/env/now để kiểm thử (không gọi mạng thật trong test).
 */
export async function run({
  argv = process.argv.slice(2),
  cwd = process.cwd(),
  exec = defaultExec,
  env = process.env,
  now = Date.now(),
  log = () => {},
  errLog = () => {},
} = {}) {
  const noFetch = argv.includes('--no-fetch');
  const args = argv.filter((a) => a !== '--no-fetch');

  if (args.length === 0 || args.every((a) => !normalizeRepoPath(a).trim())) {
    const text = `Thiếu tham số.\nCách dùng: ${USAGE}`;
    log(text);
    return { exitCode: 2, text, holders: 0, incomplete: false };
  }

  errLog('Đang dò, có thể mất một lúc…');

  const baseEnv = { ...env, GIT_TERMINAL_PROMPT: '0' };
  const plainOpts = { cwd, env };
  const gitOpts = { cwd, env: baseEnv };
  const statusOpts = { cwd, env: { ...baseEnv, GIT_OPTIONAL_LOCKS: '0' } };

  // ---- Bối cảnh hiện tại (để đánh dấu "(của bạn)") ----
  const [rootRes, branchRes] = await Promise.all([
    attempt(exec, 'git', ['rev-parse', '--show-toplevel'], gitOpts),
    attempt(exec, 'git', ['branch', '--show-current'], gitOpts),
  ]);
  const currentRoot = rootRes.ok ? canonicalFs(rootRes.stdout.trim()) : null;
  const currentBranch = branchRes.ok ? branchRes.stdout.trim() : '';

  const issues = { ok: false, error: '', items: [] };
  const prs = { ok: false, error: '', items: [] };
  const branches = { ok: false, error: '', items: [] };
  const worktrees = { ok: false, error: '', items: [] };

  // ---- 1. Issue đang mở ----
  const loadIssues = async () => {
    try {
      const res = await exec(
        'gh',
        ['issue', 'list', '--state', 'open', '--limit', '500', '--json', 'number,title,body,url'],
        plainOpts,
      );
      for (const it of parseJsonArray(String(res ?? ''))) {
        if (!it) continue;
        const m = matchTarget({ title: it.title, body: it.body, branch: '', paths: [] }, args);
        if (m.matched) {
          issues.items.push({
            number: it.number,
            title: it.title || '',
            url: it.url || '',
            matchedPaths: m.matchedPaths,
            isSelf: issueMatchesBranch(it, currentBranch),
          });
        }
      }
      issues.ok = true;
    } catch (err) {
      issues.error = errorReason(err, 'gh');
    }
  };

  // ---- 2. PR đang mở (kèm tệp của từng PR) ----
  const loadPrs = async () => {
    let prList = null;
    try {
      const res = await exec(
        'gh',
        [
          'pr',
          'list',
          '--state',
          'open',
          '--limit',
          '500',
          '--json',
          'number,title,body,headRefName,url,isDraft,isCrossRepository',
        ],
        plainOpts,
      );
      prList = parseJsonArray(String(res ?? ''));
    } catch (err) {
      prs.error = errorReason(err, 'gh');
    }

    if (prList) {
      const list = prList.filter(Boolean);
      const results = await runPool(list, CONCURRENCY, async (it) => {
        try {
          const out = await exec(
            'gh',
            [
              'api',
              '--paginate',
              `repos/{owner}/{repo}/pulls/${it.number}/files`,
              '--jq',
              '.[] | .filename, (.previous_filename // empty)',
            ],
            plainOpts,
          );
          const paths = parseJqLines(String(out ?? ''))
            .map(normalizeRepoPath)
            .filter((p) => p && !isLockfile(p));
          return { ok: true, paths };
        } catch (err) {
          return { ok: false, error: `PR #${it.number}: ${errorReason(err, 'gh')}` };
        }
      });

      const fileErrors = [];
      for (let i = 0; i < list.length; i += 1) {
        const it = list[i];
        const got = results[i];
        let paths = [];
        if (got.ok) {
          paths = got.paths;
        } else {
          fileErrors.push(got.error);
        }
        const branch = it.headRefName || '';
        const m = matchTarget({ title: it.title, body: it.body, branch, paths }, args);
        if (m.matched) {
          prs.items.push({
            number: it.number,
            title: it.title || '',
            branch,
            url: it.url || '',
            isDraft: !!it.isDraft,
            isCrossRepository: !!it.isCrossRepository,
            matchedPaths: m.matchedPaths,
            isSelf: !!currentBranch && branch === currentBranch,
          });
        }
      }
      if (fileErrors.length > 0) {
        prs.error = `không lấy được tệp: ${fileErrors.join('; ')}`;
        prs.ok = false;
      } else {
        prs.ok = true;
      }
    }
  };

  // ---- 3. Nhánh remote origin/* có commit trong 7 ngày gần đây, chưa nằm trong origin/main ----
  const loadBranches = async () => {
    const branchErrors = [];
    if (!noFetch) {
      const fetched = await attempt(exec, 'git', ['fetch', '--quiet', 'origin'], gitOpts);
      if (!fetched.ok) branchErrors.push(fetched.error);
    }
    const refsRes = await attempt(
      exec,
      'git',
      ['for-each-ref', '--format=%(refname:short)%09%(committerdate:unix)', 'refs/remotes/origin'],
      gitOpts,
    );
    if (!refsRes.ok) {
      branchErrors.push(refsRes.error);
    } else {
      const cutoffSec = Math.floor(now / 1000) - 7 * 24 * 3600;
      const candidates = [];
      for (const line of refsRes.stdout.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const tab = line.indexOf('\t');
        const name = (tab >= 0 ? line.slice(0, tab) : line).trim();
        const tsRaw = tab >= 0 ? line.slice(tab + 1).trim() : '';
        if (!name || !name.startsWith('origin/')) continue;
        if (name === 'origin/HEAD' || name === 'origin/main') continue;
        const ts = Number(tsRaw);
        if (!Number.isFinite(ts) || ts < cutoffSec) continue;
        candidates.push(name);
      }

      const results = await runPool(candidates, CONCURRENCY, async (name) => {
        const cnt = await attempt(
          exec,
          'git',
          ['rev-list', '--count', '--since=7.days', `origin/main..${name}`],
          gitOpts,
        );
        if (!cnt.ok) return { revError: cnt.error };
        if (Number(cnt.stdout.trim()) <= 0) return { count: 0 };
        const diff = await attempt(
          exec,
          'git',
          ['diff', '-z', '--name-only', `origin/main...${name}`],
          gitOpts,
        );
        if (!diff.ok) return { diffError: diff.error };
        const paths = diff.stdout
          .split('\0')
          .map(normalizeRepoPath)
          .filter((p) => p && !isLockfile(p));
        return { paths };
      });

      for (let i = 0; i < candidates.length; i += 1) {
        const name = candidates[i];
        const res = results[i];
        if (res.revError) {
          branchErrors.push(res.revError);
          break;
        }
        if (res.diffError) {
          branchErrors.push(`${name}: ${res.diffError}`);
          continue;
        }
        if (!res.paths) continue;
        const m = matchTarget({ title: '', body: '', branch: name, paths: res.paths }, args);
        if (m.matched) {
          branches.items.push({
            name,
            matchedPaths: m.matchedPaths,
            isSelf: !!currentBranch && name === `origin/${currentBranch}`,
          });
        }
      }
    }
    if (branchErrors.length > 0) {
      branches.error = [...new Set(branchErrors)].join('; ');
      branches.ok = false;
    } else {
      branches.ok = true;
    }
  };

  // ---- 4. Worktree trên máy có tệp chưa commit ----
  const loadWorktrees = async () => {
    const wtErrors = [];
    const wtList = await attempt(exec, 'git', ['worktree', 'list', '--porcelain'], gitOpts);
    if (!wtList.ok) {
      wtErrors.push(wtList.error);
    } else {
      const list = parseWorktreesPorcelain(wtList.stdout).filter((wt) => !wt.bare && !wt.prunable);
      const results = await runPool(list, CONCURRENCY, (wt) =>
        attempt(exec, 'git', ['-C', wt.path, 'status', '--porcelain', '-z', '--untracked-files=all'], statusOpts),
      );
      for (let i = 0; i < list.length; i += 1) {
        const wt = list[i];
        const st = results[i];
        if (!st.ok) {
          wtErrors.push(`${wt.path}: ${st.error}`);
          continue;
        }
        const paths = parseStatusPorcelainZ(st.stdout)
          .map(normalizeRepoPath)
          .filter((p) => p && !isLockfile(p));
        if (paths.length === 0) continue;
        const m = matchTarget({ title: '', body: '', branch: wt.branch || '', paths }, args);
        if (!m.matched) continue;
        const isSelf = currentRoot != null && canonicalFs(wt.path) === currentRoot;
        worktrees.items.push({
          path: wt.path,
          branch: wt.branch || '',
          matchedPaths: m.matchedPaths,
          isSelf,
        });
      }
    }
    if (wtErrors.length > 0) {
      worktrees.error = wtErrors.join('; ');
      worktrees.ok = false;
    } else {
      worktrees.ok = true;
    }
  };

  await Promise.all([loadIssues(), loadPrs(), loadBranches(), loadWorktrees()]);

  const report = buildReport({ args, issues, prs, branches, worktrees });
  log(report.text);
  return {
    exitCode: report.exitCode,
    text: report.text,
    holders: report.holders,
    incomplete: report.incomplete,
  };
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  process.argv[1].length > 0 &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
  const result = await run({
    argv: process.argv.slice(2),
    log: (m) => console.log(m),
    errLog: (m) => console.error(m),
  });
  process.exitCode = result.exitCode;
}
