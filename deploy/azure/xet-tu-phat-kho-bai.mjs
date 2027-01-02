/**
 * Xét xem lượt chạy "Cập nhật máy chủ thử" có thực sự triển khai thành công hay không
 * trước khi cho phép job tự phát kho bài xếp hàng vào concurrency group cap-nhat-may-chu-thu.
 *
 * Script chạy trong job riêng (chỉ quyền contents: read, actions: read; không secret,
 * không environment, không concurrency group). Lỗi gọi GitHub API hoặc phản hồi không hợp lệ
 * phải làm job đỏ (mã 1), không bỏ qua âm thầm.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const TARGET_JOB_NAME = 'Kiểm tra máy chủ sau triển khai';

const REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const POSITIVE_INT_RE = /^[1-9][0-9]*$/;

function writeOutputAndSummary(env, value, summary) {
  if (env.GITHUB_OUTPUT) {
    appendFileSync(env.GITHUB_OUTPUT, `chay=${value}\n`, 'utf8');
  }
  if (env.GITHUB_STEP_SUMMARY) {
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n`, 'utf8');
  }
}

function defaultRunGh(args, env) {
  const res = spawnSync('gh', args, {
    encoding: 'utf8',
    shell: false,
    timeout: 60_000,
    maxBuffer: 10 * 1024 * 1024,
    env,
  });
  return {
    status: res.status,
    signal: res.signal ?? null,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    error: res.error ?? null,
  };
}

export function runXetTuPhatKhoBai(env, deps = {}) {
  const runGh = deps.runGh ?? defaultRunGh;
  const log = deps.log ?? ((line) => console.log(line));
  const errLog = deps.errLog ?? ((line) => console.error(line));

  const outputFile = env.GITHUB_OUTPUT ?? '';
  if (!outputFile) {
    errLog('::error::Thiếu biến GITHUB_OUTPUT.');
    return { code: 1, chay: null, reason: 'Thiếu biến GITHUB_OUTPUT.' };
  }

  const repo = env.GITHUB_REPOSITORY ?? '';
  if (!REPO_RE.test(repo)) {
    errLog('::error::GITHUB_REPOSITORY không hợp lệ.');
    return { code: 1, chay: null, reason: 'GITHUB_REPOSITORY không hợp lệ.' };
  }

  const runId = env.RUN_ID ?? '';
  if (!POSITIVE_INT_RE.test(runId)) {
    errLog('::error::RUN_ID không hợp lệ.');
    return { code: 1, chay: null, reason: 'RUN_ID không hợp lệ.' };
  }

  const runAttempt = env.RUN_ATTEMPT ?? '';
  if (!POSITIVE_INT_RE.test(runAttempt)) {
    errLog('::error::RUN_ATTEMPT không hợp lệ.');
    return { code: 1, chay: null, reason: 'RUN_ATTEMPT không hợp lệ.' };
  }

  const ghToken = env.GH_TOKEN ?? '';
  if (!ghToken || ghToken.trim().length === 0) {
    errLog('::error::Thiếu GH_TOKEN để gọi GitHub API.');
    return { code: 1, chay: null, reason: 'Thiếu GH_TOKEN để gọi GitHub API.' };
  }

  const headRepo = env.HEAD_REPO ?? '';
  if (headRepo !== repo) {
    const reason = `Bỏ qua tự phát kho bài: head_repository (${headRepo || '<trống>'}) khác ${repo}.`;
    writeOutputAndSummary(env, 'false', reason);
    log(reason);
    return { code: 0, chay: false, reason };
  }

  const headBranch = env.HEAD_BRANCH ?? '';
  if (headBranch !== 'main') {
    const reason = `Bỏ qua tự phát kho bài: head_branch (${headBranch || '<trống>'}) khác main.`;
    writeOutputAndSummary(env, 'false', reason);
    log(reason);
    return { code: 0, chay: false, reason };
  }

  const runConclusion = env.RUN_CONCLUSION ?? '';
  if (runConclusion !== 'success') {
    const reason = `Bỏ qua tự phát kho bài: lượt kích hoạt có conclusion=${runConclusion || '<trống>'} (khác success).`;
    writeOutputAndSummary(env, 'false', reason);
    log(reason);
    return { code: 0, chay: false, reason };
  }

  const endpoint = `repos/${repo}/actions/runs/${runId}/attempts/${runAttempt}/jobs?per_page=100`;
  const ghRes = runGh(['api', '--paginate', '--slurp', endpoint], env);
  if (ghRes.error || ghRes.signal || ghRes.status !== 0) {
    const reason = 'Không gọi được GitHub API lấy danh sách jobs của lượt triển khai.';
    errLog(`::error::${reason}`);
    return { code: 1, chay: null, reason };
  }

  let pages;
  try {
    pages = JSON.parse(ghRes.stdout);
  } catch {
    const reason = 'Phản hồi JSON danh sách jobs không hợp lệ.';
    errLog(`::error::${reason}`);
    return { code: 1, chay: null, reason };
  }

  if (!Array.isArray(pages) || pages.length === 0) {
    const reason = 'Phản hồi danh sách jobs không phải mảng trang JSON hợp lệ.';
    errLog(`::error::${reason}`);
    return { code: 1, chay: null, reason };
  }

  const jobs = [];
  for (const page of pages) {
    if (!page || !Array.isArray(page.jobs)) {
      const reason = 'Trang phản hồi danh sách jobs thiếu mảng jobs.';
      errLog(`::error::${reason}`);
      return { code: 1, chay: null, reason };
    }
    for (const job of page.jobs) {
      jobs.push(job);
    }
  }

  const firstTotal = pages[0]?.total_count;
  if (typeof firstTotal === 'number' && jobs.length < firstTotal) {
    const reason = `Danh sách jobs từ GitHub API không đầy đủ (${jobs.length}/${firstTotal}).`;
    errLog(`::error::${reason}`);
    return { code: 1, chay: null, reason };
  }

  const matching = jobs.filter((job) => job && job.name === TARGET_JOB_NAME);
  if (matching.length === 0) {
    const reason = `Bỏ qua tự phát kho bài: lượt ${runId} (lần ${runAttempt}) không chạy job "${TARGET_JOB_NAME}".`;
    writeOutputAndSummary(env, 'false', reason);
    log(reason);
    return { code: 0, chay: false, reason };
  }
  if (matching.length > 1) {
    const reason = `Phát hiện ${matching.length} job trùng tên "${TARGET_JOB_NAME}" trong lượt ${runId} (lần ${runAttempt}).`;
    errLog(`::error::${reason}`);
    return { code: 1, chay: null, reason };
  }

  const target = matching[0];
  if (target.status !== 'completed' || target.conclusion !== 'success') {
    const reason = `Bỏ qua tự phát kho bài: job "${TARGET_JOB_NAME}" của lượt ${runId} (lần ${runAttempt}) có status=${String(target.status)}, conclusion=${String(target.conclusion)}.`;
    writeOutputAndSummary(env, 'false', reason);
    log(reason);
    return { code: 0, chay: false, reason };
  }

  const reason = `Đủ điều kiện tự phát kho bài: job "${TARGET_JOB_NAME}" của lượt ${runId} (lần ${runAttempt}) đã thành công.`;
  writeOutputAndSummary(env, 'true', reason);
  log(reason);
  return { code: 0, chay: true, reason };
}

function main() {
  const result = runXetTuPhatKhoBai(process.env);
  process.exit(result.code);
}

const entry = process.argv[1];
let isMain = false;
if (entry) {
  try {
    isMain = realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    // Được import trong kiểm thử.
  }
}
if (isMain) {
  main();
}
