/**
 * Tự động xét, dựng ứng viên APK React Native Android đã ký và xuất dữ liệu cho bước tự phát hành
 * trong workflow `chuan-bi-phat-hanh-rn.yml`.
 * - Không tự đặt `da_thu_cai_de_may_that`, không tự tạo Release/tag/PR trong script này.
 * - Khi có đủ ứng viên (dựng mới hoặc dùng lại đúng phiên bản) và `vars.PHAT_HANH_BAT == 'true'`,
 *   workflow sẽ gọi `phat-hanh-rn.yml` ở đường tự động (`tu_dong: true`, ghi rõ chưa thử trên máy thật).
 * - Không đọc khóa ký, không in bí mật; chỉ gọi `gh` API/workflow_dispatch với quyền tối thiểu.
 * - Nếu `main` đã đi sang commit khác trước khi dựng xong: kết thúc xanh kèm cảnh báo; lượt CI xanh kế tiếp trên SHA mới sẽ tự thử lại.
 * - Cổng kiểm đỏ thật trên đúng SHA `main` thì ném lỗi để workflow đỏ, không thử lại trên cùng SHA (lượt CI xanh kế tiếp trên SHA mới sẽ thử lại cho tới khi có ứng viên).
 */
import childProcess from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  ARTIFACT_PREFIX,
  MOBILE_RELEASE_WORKFLOW,
  REPO,
  parseRunId,
  parseStrictVersion
} from './rn-release-gate.mjs';

export const RN_VERSION_FILE = 'apps/mobile/rn-version.json';
export const RELEASE_WORKFLOW_FILE = 'mobile-rn-release.yml';

// Khớp chính xác danh sách cổng, tên job và tên bước trong apps/mobile/scripts/verify-rn-apk-release.mjs.
export const CI_GATE = {
  file: 'ci.yml',
  event: 'push',
  job: 'verify',
  steps: ['Tổng hợp các bước bắt buộc']
};

export const GATE_WORKFLOWS = [
  {
    file: 'mobile-rn-apk.yml',
    event: 'workflow_dispatch',
    job: 'android-smoke',
    steps: [
      'Kiểm thử Jest React Native với Gateway thử thật',
      'Smoke React Native',
      'Smoke gọi thoại'
    ],
    inputs: () => ({})
  },
  {
    file: 'mobile-rn-ios.yml',
    event: 'workflow_dispatch',
    job: 'ios-smoke',
    steps: [
      'Dựng app React Native và chạy đăng ký/đăng nhập thật'
    ],
    inputs: () => ({})
  },
  {
    file: 'mobile-rn-migration.yml',
    event: 'workflow_dispatch',
    job: 'legacy-android-upgrade',
    steps: [
      'Khởi động AVD riêng Android 35 và cài đè thật giữ dữ liệu'
    ],
    inputs: (sourceSha) => ({ source_commit: sourceSha })
  }
];

const HEX40 = /^[0-9a-f]{40}$/;
const positiveInt = (n) => Number.isSafeInteger(n) && n > 0;
const isCompleted = (r) => r?.status === 'completed';
const isPassed = (r) => isCompleted(r) && r.conclusion === 'success';
const candidateArtifactName = (version) => `${ARTIFACT_PREFIX}${version}`;
const releaseTagName = (version) => `rn-v${version}`;
const AUTO_RELEASE_MARKER = 'Chưa thử trên máy thật';
const APP_SOURCE_ROOT_FILES = new Set(['pnpm-lock.yaml', 'pnpm-workspace.yaml', 'package.json']);
const APP_SOURCE_PREFIXES = ['apps/mobile/', 'packages/'];

function isAppSourcePath(filePath) {
  if (typeof filePath !== 'string' || !filePath) return false;
  return APP_SOURCE_ROOT_FILES.has(filePath) || APP_SOURCE_PREFIXES.some((prefix) => filePath.startsWith(prefix));
}

function assertCandidateMatchesSource({ gh, repo, candidate, sourceSha }) {
  if (candidate.headSha === sourceSha) return;
  const baseError = `Ứng viên ${candidate.artifactName} (commit ${candidate.headSha}) cũ hơn mã trên main (${sourceSha}); cần nâng apps/mobile/rn-version.json (không tự đăng APK cũ).`;
  const compare = gh.apiJson(`repos/${repo}/compare/${candidate.headSha}...${sourceSha}`);
  if (compare?.status !== 'identical' && compare?.status !== 'ahead') {
    throw new Error(`${baseError} (compare status=${String(compare?.status ?? 'không xác định')})`);
  }
  if (!Array.isArray(compare.files) || compare.files.length >= 300) {
    throw new Error(`${baseError} (không kiểm đủ danh sách tệp thay đổi)`);
  }
  for (const file of compare.files) {
    if (typeof file?.filename !== 'string' || !file.filename) {
      throw new Error(`${baseError} (thiếu tên tệp trong kết quả compare)`);
    }
    if (isAppSourcePath(file.filename) || isAppSourcePath(file.previous_filename)) {
      throw new Error(`${baseError} (có thay đổi mã app: ${file.filename})`);
    }
  }
}

function hasReceiptBranch({ gh, repo = REPO, version }) {
  const branch = `phat-hanh/rn-v${version}`;
  const refs = gh.apiJson(`repos/${repo}/git/matching-refs/heads/${branch}`);
  if (!Array.isArray(refs)) throw new Error(`Không đọc được danh sách nhánh cho ${branch}.`);
  return refs.some((ref) => ref?.ref === `refs/heads/${branch}`);
}

export function assertExactSha(sha, label = 'source_sha') {
  if (typeof sha !== 'string' || !HEX40.test(sha)) {
    throw new Error(`${label} phải là SHA commit 40 ký tự hex thường.`);
  }
  return sha;
}

/** Đọc và kiểm chặt phiên bản khai báo trong `apps/mobile/rn-version.json`. Sai dạng thì ném lỗi. */
export function parseDeclaredVersion(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${RN_VERSION_FILE} phải là đối tượng JSON chứa trường version.`);
  }
  const version = raw.version;
  const build = parseStrictVersion(version);
  return { version, build };
}

/** Đọc biên nhận đã phát hành `apps/landing/rn-release.json`. */
export function parseLiveReceipt(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('apps/landing/rn-release.json không hợp lệ.');
  }
  const version = raw.version;
  const build = parseStrictVersion(version, true);
  if (raw.build !== undefined && raw.build !== build) {
    throw new Error(`apps/landing/rn-release.json có build (${raw.build}) lệch với version (${version}).`);
  }
  return { version, build };
}

/** Lọc artifact chưa hết hạn (kiểm cả cờ `expired` lẫn `expires_at` nếu có). */
export function isArtifactActive(artifact, expectedName, nowMs = Date.now()) {
  if (!artifact || typeof artifact !== 'object') return false;
  if (artifact.name !== expectedName || artifact.expired !== false) return false;
  if (typeof artifact.expires_at === 'string') {
    const expiresMs = Date.parse(artifact.expires_at);
    if (Number.isFinite(expiresMs) && expiresMs <= nowMs) return false;
  }
  return positiveInt(artifact.id);
}

export function sortRunsLatestFirst(runs) {
  return [...runs].sort((a, b) => (b.run_number - a.run_number) || (b.id - a.id));
}

function getLatestMatchingRun(runs, { sourceSha, event, repo }) {
  if (!Array.isArray(runs)) throw new Error('Danh sách workflow run không hợp lệ.');
  return sortRunsLatestFirst(
    runs.filter((r) =>
      r &&
      positiveInt(r.id) &&
      r.head_sha === sourceSha &&
      r.head_branch === 'main' &&
      r.event === event &&
      r.repository?.full_name === repo &&
      r.head_repository?.full_name === repo
    )
  )[0] ?? null;
}

export function verifyWorkflowMeta(workflow, gateFile) {
  const expectedPath = `.github/workflows/${gateFile}`;
  if (!workflow || workflow.path !== expectedPath || !positiveInt(workflow.id) || workflow.state !== 'active') {
    throw new Error(`Workflow ${gateFile} không tồn tại hoặc không ở trạng thái hoạt động.`);
  }
  return workflow;
}

export function verifyGateJobSteps({ gate, run, jobsPayload }) {
  if (!Array.isArray(jobsPayload?.jobs)) {
    throw new Error(`Không đọc được danh sách job của ${gate.file} (run ${run.id}).`);
  }
  const matches = jobsPayload.jobs.filter((j) => j?.name === gate.job);
  const job = matches[0];
  if (
    matches.length !== 1 ||
    !positiveInt(job.id) ||
    job.run_id !== run.id ||
    job.run_attempt !== run.run_attempt ||
    job.head_sha !== run.head_sha ||
    !isPassed(job) ||
    !Array.isArray(job.steps)
  ) {
    throw new Error(`Job bắt buộc '${gate.job}' của ${gate.file} (run ${run.id}) chưa đạt.`);
  }
  for (const stepName of gate.steps) {
    const stepMatches = job.steps.filter((s) => s?.name === stepName);
    if (stepMatches.length !== 1 || !isPassed(stepMatches[0])) {
      throw new Error(`Bước bắt buộc '${stepName}' trong ${gate.file} (run ${run.id}) chưa đạt.`);
    }
  }
  return {
    file: gate.file,
    runId: run.id,
    runAttempt: run.run_attempt,
    jobId: job.id
  };
}

/** Tạo client bọc `gh` bằng `execFileSync` (không dùng shell, dễ giả lập trong unit test). */
export function createGhClient({ repo = REPO, execFileSync = childProcess.execFileSync } = {}) {
  const runGh = (args) => {
    try {
      return execFileSync('gh', args, {
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      });
    } catch {
      const target = args[0] === 'api' ? args[args.length - 1] : args.slice(0, 3).join(' ');
      throw new Error(`Không gọi được lệnh gh (${target}).`);
    }
  };

  return {
    apiJson(apiPath) {
      return JSON.parse(runGh(['api', apiPath]));
    },
    apiPaginatedArray(apiPath) {
      const raw = JSON.parse(runGh(['api', '--paginate', '--slurp', apiPath]));
      return Array.isArray(raw) && raw.every(Array.isArray) ? raw.flat() : raw;
    },
    apiPaginatedItems(apiPath, key) {
      const raw = JSON.parse(runGh(['api', '--paginate', '--slurp', apiPath]));
      if (Array.isArray(raw)) {
        const items = [];
        for (const page of raw) {
          if (!Array.isArray(page?.[key])) {
            throw new Error(`Phản hồi phân trang thiếu mảng '${key}' (${apiPath}).`);
          }
          items.push(...page[key]);
        }
        return items;
      }
      if (!Array.isArray(raw?.[key])) {
        throw new Error(`Phản hồi API thiếu mảng '${key}' (${apiPath}).`);
      }
      return raw[key];
    },
    dispatchWorkflow({ file, ref = 'main', inputs = {} }) {
      const args = ['workflow', 'run', file, '--repo', repo, '--ref', ref];
      for (const [k, v] of Object.entries(inputs)) {
        args.push('-f', `${k}=${String(v)}`);
      }
      runGh(args);
    }
  };
}

/** Lấy SHA hiện tại của nhánh `main` trên repo qua GitHub API. */
export function getRemoteMainSha(gh, repo = REPO) {
  const data = gh.apiJson(`repos/${repo}/git/ref/heads/main`);
  return assertExactSha(data?.object?.sha, 'origin/main SHA');
}

/** Kiểm đã có Release hoặc git tag `rn-v<version>` chưa (job xet chỉ có `contents: read` nên GitHub có thể không liệt kê draft; chốt draft thật ở `phat-hanh-rn.yml`). */
export function findExistingReleaseOrTag({ gh, repo = REPO, version }) {
  const tag = releaseTagName(version);
  const releases = gh.apiPaginatedArray(`repos/${repo}/releases?per_page=100`);
  if (!Array.isArray(releases)) throw new Error('Không đọc được danh sách GitHub Release.');
  const matches = releases.filter((r) => r?.tag_name === tag);
  if (matches.length > 1) {
    throw new Error(`Có nhiều hơn một GitHub Release mang tag ${tag}.`);
  }
  const release = matches[0];
  if (release) {
    return {
      kind: release.draft ? 'draft-release' : 'release',
      tag,
      body: typeof release.body === 'string' ? release.body : '',
      target_commitish: typeof release.target_commitish === 'string' ? release.target_commitish : null
    };
  }

  const refs = gh.apiJson(`repos/${repo}/git/matching-refs/tags/${encodeURIComponent(tag)}`);
  if (!Array.isArray(refs)) throw new Error('Không đọc được danh sách git tag.');
  const tagRef = refs.find((ref) => ref?.ref === `refs/tags/${tag}`);
  if (tagRef) {
    let targetSha = null;
    if (tagRef.object?.type === 'commit' && HEX40.test(tagRef.object.sha ?? '')) {
      targetSha = tagRef.object.sha;
    } else if (tagRef.object?.type === 'tag' && HEX40.test(tagRef.object.sha ?? '')) {
      const tagObj = gh.apiJson(`repos/${repo}/git/tags/${tagRef.object.sha}`);
      if (tagObj?.object?.type === 'commit' && HEX40.test(tagObj.object.sha ?? '')) {
        targetSha = tagObj.object.sha;
      }
    }
    return { kind: 'tag', tag, targetSha };
  }
  return null;
}

/** Kiểm đã có artifact `rn-signed-candidate-<version>` chưa hết hạn từ lượt `mobile-rn-release.yml` thành công trên `main` (tùy chọn lọc theo `headSha`). */
export function findExistingCandidateArtifact({ gh, repo = REPO, version, headSha, nowMs = Date.now() }) {
  if (headSha !== undefined && !HEX40.test(headSha ?? '')) {
    throw new Error('headSha lọc ứng viên phải là SHA commit 40 ký tự hex thường.');
  }
  const name = candidateArtifactName(version);
  const workflow = verifyWorkflowMeta(
    gh.apiJson(`repos/${repo}/actions/workflows/${RELEASE_WORKFLOW_FILE}`),
    RELEASE_WORKFLOW_FILE
  );
  const items = gh.apiPaginatedItems(
    `repos/${repo}/actions/artifacts?name=${encodeURIComponent(name)}&per_page=100`,
    'artifacts'
  );
  const active = items
    .filter((a) => isArtifactActive(a, name, nowMs))
    .sort((a, b) => b.id - a.id);
  const checkedRuns = new Set();
  for (const artifact of active) {
    const runId = artifact.workflow_run?.id;
    if (!positiveInt(runId) || checkedRuns.has(runId)) continue;
    checkedRuns.add(runId);
    const run = gh.apiJson(`repos/${repo}/actions/runs/${runId}`);
    if (
      run?.path === MOBILE_RELEASE_WORKFLOW &&
      run.workflow_id === workflow.id &&
      run.repository?.full_name === repo &&
      run.head_repository?.full_name === repo &&
      run.event === 'workflow_dispatch' &&
      run.head_branch === 'main' &&
      isPassed(run) &&
      HEX40.test(run.head_sha ?? '') &&
      (headSha === undefined || run.head_sha === headSha)
    ) {
      return {
        runId: String(run.id),
        artifactId: artifact.id,
        artifactName: artifact.name,
        headSha: run.head_sha
      };
    }
  }
  return null;
}

/** Xét toàn bộ điều kiện dựng/bỏ qua/chờ lại theo trạng thái ở job `xet`. */
export function evaluatePlan({
  eventName,
  sourceSha,
  declaredRaw,
  liveRaw,
  gh,
  repo = REPO,
  nowMs = Date.now(),
  appConfigured = false
}) {
  assertExactSha(sourceSha, 'source_sha');
  if (eventName !== 'workflow_run' && eventName !== 'workflow_dispatch') {
    throw new Error(`Sự kiện không được hỗ trợ: ${String(eventName)}`);
  }

  // Luôn kiểm dạng phiên bản trước tiên: sai dạng thì báo đỏ ngay.
  const declared = parseDeclaredVersion(declaredRaw);
  const live = parseLiveReceipt(liveRaw);

  if (declared.build <= live.build) {
    return {
      action: 'skip',
      version: declared.version,
      build: declared.build,
      sourceSha,
      reason: `Phiên bản khai báo ${declared.version} (${declared.build}) không cao hơn bản đang phát hành ${live.version} (${live.build}).`
    };
  }

  const existingRelease = findExistingReleaseOrTag({ gh, repo, version: declared.version });
  if (existingRelease) {
    if (existingRelease.kind === 'draft-release') {
      throw new Error(`Release ${existingRelease.tag} đang ở trạng thái draft; dừng để xử lý thủ công, không tự xóa.`);
    }

    if (existingRelease.kind === 'tag') {
      if (!existingRelease.targetSha) {
        throw new Error(`Đã tồn tại tag ${existingRelease.tag} nhưng không xác định được commit đích; dừng để kiểm tra, không tự xóa.`);
      }
      const existingCandidate = findExistingCandidateArtifact({
        gh,
        repo,
        version: declared.version,
        headSha: existingRelease.targetSha,
        nowMs
      });
      if (!existingCandidate) {
        throw new Error(`Đã tồn tại tag ${existingRelease.tag} (commit ${existingRelease.targetSha}) nhưng chưa có Release và không còn artifact ứng viên còn hạn khớp commit (lệch commit hoặc hết hạn); dừng để kiểm tra, không tự xóa.`);
      }
      return {
        action: 'skip',
        version: declared.version,
        build: declared.build,
        sourceSha,
        candidateRunId: existingCandidate.runId,
        reason: `Tag ${existingRelease.tag} khớp ứng viên ${existingCandidate.artifactName} (run ${existingCandidate.runId}); bỏ qua dựng và chuyển sang bước hoàn tất phát hành.`
      };
    }

    // Không đụng vào biên nhận của Release do đường bấm tay tạo.
    if (!existingRelease.body.includes(AUTO_RELEASE_MARKER)) {
      return {
        action: 'skip',
        version: declared.version,
        build: declared.build,
        sourceSha,
        reason: `Release ${existingRelease.tag} không có ghi chú '${AUTO_RELEASE_MARKER}' (đường bấm tay); bỏ qua, không đụng vào biên nhận.`
      };
    }

    // Tránh chạy lại mỗi lần CI xanh khi nhánh biên nhận đã tồn tại và chưa cấu hình GitHub App.
    if (!appConfigured && hasReceiptBranch({ gh, repo, version: declared.version })) {
      return {
        action: 'skip',
        version: declared.version,
        build: declared.build,
        sourceSha,
        reason: `Release tự động ${existingRelease.tag} và nhánh phat-hanh/rn-v${declared.version} đã tồn tại, GitHub App chưa cấu hình; bỏ qua.`
      };
    }

    if (!HEX40.test(existingRelease.target_commitish ?? '')) {
      return {
        action: 'skip',
        version: declared.version,
        build: declared.build,
        sourceSha,
        reason: `Release tự động ${existingRelease.tag} có target_commitish không phải SHA 40 hex; bỏ qua.`
      };
    }

    const existingCandidate = findExistingCandidateArtifact({
      gh,
      repo,
      version: declared.version,
      headSha: existingRelease.target_commitish,
      nowMs
    });
    if (existingCandidate) {
      return {
        action: 'skip',
        version: declared.version,
        build: declared.build,
        sourceSha,
        candidateRunId: existingCandidate.runId,
        reason: `Đã có Release ${existingRelease.tag} (không draft) nhưng biên nhận trên main chưa cập nhật; dùng lại ứng viên (run ${existingCandidate.runId}) để kiểm immutable_match và hoàn tất biên nhận.`
      };
    }

    return {
      action: 'skip',
      version: declared.version,
      build: declared.build,
      sourceSha,
      reason: `Đã tồn tại ${existingRelease.kind} ${existingRelease.tag} nhưng không còn artifact ứng viên còn hạn khớp commit ${existingRelease.target_commitish} để tự hoàn tất biên nhận.`
    };
  }

  const existingCandidate = findExistingCandidateArtifact({ gh, repo, version: declared.version, nowMs });
  if (existingCandidate) {
    assertCandidateMatchesSource({ gh, repo, candidate: existingCandidate, sourceSha });
    return {
      action: 'skip',
      version: declared.version,
      build: declared.build,
      sourceSha,
      candidateRunId: existingCandidate.runId,
      reason: `Đã có artifact ${existingCandidate.artifactName} chưa hết hạn từ lượt ${RELEASE_WORKFLOW_FILE} thành công (run ${existingCandidate.runId}).`
    };
  }

  const mainSha = getRemoteMainSha(gh, repo);
  if (mainSha !== sourceSha) {
    return {
      action: 'cho_lai',
      version: declared.version,
      build: declared.build,
      sourceSha,
      mainSha,
      reason: `Nhánh main đã chuyển từ ${sourceSha} sang ${mainSha} trước khi bắt đầu dựng; kết thúc xanh để lượt CI xanh kế tiếp trên SHA mới tự thử lại.`
    };
  }

  return {
    action: 'dung',
    version: declared.version,
    build: declared.build,
    sourceSha,
    reason: `Sẵn sàng dựng ứng viên RN Android ${declared.version} (${declared.build}) tại SHA ${sourceSha}.`
  };
}

function listWorkflowRunsForSha({ gh, repo, workflowId, sourceSha, event }) {
  const data = gh.apiJson(
    `repos/${repo}/actions/workflows/${workflowId}/runs?head_sha=${sourceSha}&branch=main&event=${event}&per_page=100`
  );
  if (!Array.isArray(data?.workflow_runs)) {
    throw new Error(`Không đọc được danh sách run cho workflow ${workflowId}.`);
  }
  return data.workflow_runs;
}

function verifyRunStillMatches({ run, workflow, gateFile, event, sourceSha, repo }) {
  const path = `.github/workflows/${gateFile}`;
  if (
    !run ||
    run.path !== path ||
    run.workflow_id !== workflow.id ||
    run.head_sha !== sourceSha ||
    run.head_branch !== 'main' ||
    run.event !== event ||
    run.repository?.full_name !== repo ||
    run.head_repository?.full_name !== repo
  ) {
    throw new Error(`Lượt chạy ${gateFile} (run ${run?.id}) không khớp đúng SHA main ${sourceSha}.`);
  }
}

function checkCandidateArtifactInRun({ gh, repo, runId, version, nowMs = Date.now() }) {
  const name = candidateArtifactName(version);
  const items = gh.apiPaginatedItems(
    `repos/${repo}/actions/runs/${runId}/artifacts?per_page=100`,
    'artifacts'
  );
  const matches = items.filter((a) => isArtifactActive(a, name, nowMs));
  if (matches.length !== 1) {
    throw new Error(`Lượt ${RELEASE_WORKFLOW_FILE} (run ${runId}) cần đúng 1 artifact ${name} chưa hết hạn (tìm thấy: ${matches.length}).`);
  }
  return matches[0];
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Đảm bảo đủ 4 cổng xanh (CI push + 3 workflow_dispatch) trên ĐÚNG `sourceSha`,
 * rồi dispatch và chờ `mobile-rn-release.yml` tạo artifact `rn-signed-candidate-<version>`.
 */
export async function runPrepareCandidate({
  gh,
  repo = REPO,
  sourceSha,
  version,
  build = parseStrictVersion(version),
  now = () => Date.now(),
  sleep = defaultSleep,
  pollIntervalMs = 30_000,
  dispatchLookupTimeoutMs = 5 * 60_000,
  gateTimeoutMs = 120 * 60_000,
  candidateTimeoutMs = 100 * 60_000,
  log = (msg) => console.log(msg)
}) {
  assertExactSha(sourceSha, 'source_sha');
  const expectedBuild = parseStrictVersion(version);
  if (build !== expectedBuild) throw new Error('build không khớp phiên bản RN.');

  const movedResult = (mainSha, stage) => ({
    status: 'main_moved',
    version,
    build,
    sourceSha,
    mainSha,
    reason: `Nhánh main đã chuyển từ ${sourceSha} sang ${mainSha} ở bước ${stage}; kết thúc xanh để lượt CI xanh kế tiếp trên SHA mới tự thử lại.`
  });

  const checkMainMoved = (stage) => {
    const mainSha = getRemoteMainSha(gh, repo);
    return mainSha !== sourceSha ? movedResult(mainSha, stage) : null;
  };

  // Kiểm tra nhanh main trước khi chạm bất kỳ workflow nào.
  const initialMoved = checkMainMoved('khởi đầu');
  if (initialMoved) return initialMoved;

  // Bước 1: Kiểm CI push trên đúng SHA (nếu còn đang chạy thì chờ, đỏ thật thì dừng).
  const ciWorkflow = verifyWorkflowMeta(gh.apiJson(`repos/${repo}/actions/workflows/${CI_GATE.file}`), CI_GATE.file);
  const ciDeadline = now() + gateTimeoutMs;
  while (true) {
    const ciRuns = listWorkflowRunsForSha({ gh, repo, workflowId: ciWorkflow.id, sourceSha, event: CI_GATE.event });
    const latestCi = getLatestMatchingRun(ciRuns, { sourceSha, event: CI_GATE.event, repo });
    if (latestCi && isPassed(latestCi)) {
      const fullCi = gh.apiJson(`repos/${repo}/actions/runs/${latestCi.id}`);
      verifyRunStillMatches({ run: fullCi, workflow: ciWorkflow, gateFile: CI_GATE.file, event: CI_GATE.event, sourceSha, repo });
      const ciJobs = gh.apiJson(`repos/${repo}/actions/runs/${fullCi.id}/attempts/${fullCi.run_attempt}/jobs?per_page=100`);
      verifyGateJobSteps({ gate: CI_GATE, run: fullCi, jobsPayload: ciJobs });
      log(`Cổng ${CI_GATE.file} đã xanh (run ${fullCi.id}).`);
      break;
    }
    const moved = checkMainMoved('kiểm CI');
    if (moved) return moved;
    if (!latestCi) {
      throw new Error(`Không tìm thấy lượt chạy ${CI_GATE.file} (push/main) cho SHA ${sourceSha}.`);
    }
    if (isCompleted(latestCi)) {
      throw new Error(`Cổng ${CI_GATE.file} đã thất bại (run ${latestCi.id}, conclusion=${latestCi.conclusion}).`);
    }
    if (now() >= ciDeadline) {
      throw new Error(`Hết thời gian chờ cổng ${CI_GATE.file} (run ${latestCi.id}).`);
    }
    log(`Đang chờ ${CI_GATE.file} (run ${latestCi.id}, status=${latestCi.status})...`);
    await sleep(pollIntervalMs);
  }

  // Bước 2: Dispatch (không trùng) và chờ 3 cổng workflow_dispatch trên đúng SHA main.
  const gateStates = [];
  for (const gate of GATE_WORKFLOWS) {
    const workflow = verifyWorkflowMeta(gh.apiJson(`repos/${repo}/actions/workflows/${gate.file}`), gate.file);
    const runs = listWorkflowRunsForSha({ gh, repo, workflowId: workflow.id, sourceSha, event: gate.event });
    const latest = getLatestMatchingRun(runs, { sourceSha, event: gate.event, repo });
    if (latest && isPassed(latest)) {
      const fullRun = gh.apiJson(`repos/${repo}/actions/runs/${latest.id}`);
      verifyRunStillMatches({ run: fullRun, workflow, gateFile: gate.file, event: gate.event, sourceSha, repo });
      const jobs = gh.apiJson(`repos/${repo}/actions/runs/${fullRun.id}/attempts/${fullRun.run_attempt}/jobs?per_page=100`);
      verifyGateJobSteps({ gate, run: fullRun, jobsPayload: jobs });
      log(`Cổng ${gate.file} đã xanh sẵn (run ${fullRun.id}), không dispatch trùng.`);
      gateStates.push({ gate, workflow, status: 'passed', runId: fullRun.id, knownRunIds: new Set() });
      continue;
    }
    if (latest && !isCompleted(latest)) {
      log(`Cổng ${gate.file} đang chạy (run ${latest.id}), không dispatch trùng.`);
      gateStates.push({ gate, workflow, status: 'polling', runId: latest.id, knownRunIds: new Set() });
      continue;
    }
    if (latest && isCompleted(latest)) {
      const moved = checkMainMoved(`kiểm cổng ${gate.file}`);
      if (moved) return moved;
      throw new Error(`Cổng ${gate.file} đã thất bại trên SHA ${sourceSha} (run ${latest.id}, conclusion=${latest.conclusion}). Không thử lại trên cùng SHA.`);
    }

    const movedBeforeDispatch = checkMainMoved(`trước khi dispatch ${gate.file}`);
    if (movedBeforeDispatch) return movedBeforeDispatch;

    const knownRunIds = new Set(runs.map((r) => r.id).filter(positiveInt));
    gh.dispatchWorkflow({ file: gate.file, ref: 'main', inputs: gate.inputs(sourceSha) });
    log(`Đã dispatch ${gate.file} trên main cho SHA ${sourceSha}.`);
    gateStates.push({
      gate,
      workflow,
      status: 'lookup',
      runId: null,
      knownRunIds,
      lookupDeadline: now() + dispatchLookupTimeoutMs
    });
  }

  const gateDeadline = now() + gateTimeoutMs;
  while (gateStates.some((s) => s.status !== 'passed')) {
    for (const state of gateStates) {
      if (state.status === 'passed') continue;

      if (state.status === 'lookup') {
        const runs = listWorkflowRunsForSha({ gh, repo, workflowId: state.workflow.id, sourceSha, event: state.gate.event });
        const fresh = sortRunsLatestFirst(
          runs.filter((r) =>
            r &&
            positiveInt(r.id) &&
            !state.knownRunIds.has(r.id) &&
            r.head_sha === sourceSha &&
            r.head_branch === 'main' &&
            r.event === state.gate.event &&
            r.repository?.full_name === repo &&
            r.head_repository?.full_name === repo
          )
        )[0];
        if (fresh) {
          state.runId = fresh.id;
          state.status = 'polling';
          log(`Đã xác nhận lượt chạy ${state.gate.file} đúng SHA ${sourceSha}: run ${fresh.id}.`);
        } else {
          const moved = checkMainMoved(`tìm lượt chạy ${state.gate.file}`);
          if (moved) return moved;
          if (now() >= state.lookupDeadline) {
            throw new Error(`Không tìm thấy lượt chạy mới của ${state.gate.file} cho SHA ${sourceSha} sau khi dispatch.`);
          }
          continue;
        }
      }

      if (state.status === 'polling') {
        const run = gh.apiJson(`repos/${repo}/actions/runs/${state.runId}`);
        verifyRunStillMatches({ run, workflow: state.workflow, gateFile: state.gate.file, event: state.gate.event, sourceSha, repo });
        if (isPassed(run)) {
          const jobs = gh.apiJson(`repos/${repo}/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`);
          verifyGateJobSteps({ gate: state.gate, run, jobsPayload: jobs });
          state.status = 'passed';
          log(`Cổng ${state.gate.file} đã xanh (run ${run.id}).`);
          continue;
        }
        if (isCompleted(run)) {
          const moved = checkMainMoved(`hoàn tất ${state.gate.file}`);
          if (moved) return moved;
          throw new Error(`Cổng ${state.gate.file} thất bại (run ${run.id}, conclusion=${run.conclusion}). Không thử lại trên cùng SHA.`);
        }
      }
    }

    if (gateStates.every((s) => s.status === 'passed')) break;
    const moved = checkMainMoved('chờ 3 cổng kiểm thử');
    if (moved) return moved;
    if (now() >= gateDeadline) {
      const pending = gateStates.filter((s) => s.status !== 'passed').map((s) => s.gate.file).join(', ');
      throw new Error(`Hết thời gian chờ cổng kiểm thử: ${pending}.`);
    }
    await sleep(pollIntervalMs);
  }

  // Bước 3: Dispatch (không trùng) và chờ mobile-rn-release.yml dựng ứng viên đã ký.
  const releaseWorkflow = verifyWorkflowMeta(
    gh.apiJson(`repos/${repo}/actions/workflows/${RELEASE_WORKFLOW_FILE}`),
    RELEASE_WORKFLOW_FILE
  );
  const relRuns = listWorkflowRunsForSha({ gh, repo, workflowId: releaseWorkflow.id, sourceSha, event: 'workflow_dispatch' });
  const latestRel = getLatestMatchingRun(relRuns, { sourceSha, event: 'workflow_dispatch', repo });

  let candidateRunId = null;
  let candidateLookupDeadline = null;
  let knownRelIds = new Set();

  if (latestRel && isPassed(latestRel)) {
    const fullRun = gh.apiJson(`repos/${repo}/actions/runs/${latestRel.id}`);
    verifyRunStillMatches({ run: fullRun, workflow: releaseWorkflow, gateFile: RELEASE_WORKFLOW_FILE, event: 'workflow_dispatch', sourceSha, repo });
    const artifact = checkCandidateArtifactInRun({ gh, repo, runId: fullRun.id, version, nowMs: now() });
    return {
      status: 'done',
      version,
      build,
      sourceSha,
      candidateRunId: String(fullRun.id),
      artifactName: artifact.name,
      reused: true,
      gateRunIds: gateStates.map((s) => ({ file: s.gate.file, runId: String(s.runId) }))
    };
  }
  if (latestRel && !isCompleted(latestRel)) {
    candidateRunId = latestRel.id;
    log(`${RELEASE_WORKFLOW_FILE} đang chạy (run ${latestRel.id}), không dispatch trùng.`);
  } else if (latestRel && isCompleted(latestRel)) {
    const moved = checkMainMoved(`kiểm ${RELEASE_WORKFLOW_FILE}`);
    if (moved) return moved;
    throw new Error(`${RELEASE_WORKFLOW_FILE} đã thất bại trên SHA ${sourceSha} (run ${latestRel.id}, conclusion=${latestRel.conclusion}). Không thử lại trên cùng SHA.`);
  } else {
    const movedBeforeRel = checkMainMoved(`trước khi dispatch ${RELEASE_WORKFLOW_FILE}`);
    if (movedBeforeRel) return movedBeforeRel;
    knownRelIds = new Set(relRuns.map((r) => r.id).filter(positiveInt));
    gh.dispatchWorkflow({
      file: RELEASE_WORKFLOW_FILE,
      ref: 'main',
      inputs: {
        source_commit: sourceSha,
        release_version: version,
        confirm_candidate: 'true'
      }
    });
    candidateLookupDeadline = now() + dispatchLookupTimeoutMs;
    log(`Đã dispatch ${RELEASE_WORKFLOW_FILE} cho phiên bản ${version} (SHA ${sourceSha}).`);
  }

  const candidateDeadline = now() + candidateTimeoutMs;
  while (true) {
    if (candidateRunId === null) {
      const runs = listWorkflowRunsForSha({ gh, repo, workflowId: releaseWorkflow.id, sourceSha, event: 'workflow_dispatch' });
      const fresh = sortRunsLatestFirst(
        runs.filter((r) =>
          r &&
          positiveInt(r.id) &&
          !knownRelIds.has(r.id) &&
          r.head_sha === sourceSha &&
          r.head_branch === 'main' &&
          r.event === 'workflow_dispatch' &&
          r.repository?.full_name === repo &&
          r.head_repository?.full_name === repo
        )
      )[0];
      if (fresh) {
        candidateRunId = fresh.id;
        log(`Đã xác nhận lượt chạy ${RELEASE_WORKFLOW_FILE} đúng SHA ${sourceSha}: run ${fresh.id}.`);
      } else {
        const moved = checkMainMoved(`tìm lượt chạy ${RELEASE_WORKFLOW_FILE}`);
        if (moved) return moved;
        if (now() >= candidateLookupDeadline) {
          throw new Error(`Không tìm thấy lượt chạy mới của ${RELEASE_WORKFLOW_FILE} cho SHA ${sourceSha}.`);
        }
        await sleep(pollIntervalMs);
        continue;
      }
    }

    const run = gh.apiJson(`repos/${repo}/actions/runs/${candidateRunId}`);
    verifyRunStillMatches({ run, workflow: releaseWorkflow, gateFile: RELEASE_WORKFLOW_FILE, event: 'workflow_dispatch', sourceSha, repo });
    if (isPassed(run)) {
      const artifact = checkCandidateArtifactInRun({ gh, repo, runId: run.id, version, nowMs: now() });
      return {
        status: 'done',
        version,
        build,
        sourceSha,
        candidateRunId: String(run.id),
        artifactName: artifact.name,
        reused: false,
        gateRunIds: gateStates.map((s) => ({ file: s.gate.file, runId: String(s.runId) }))
      };
    }
    if (isCompleted(run)) {
      const moved = checkMainMoved(`hoàn tất ${RELEASE_WORKFLOW_FILE}`);
      if (moved) return moved;
      throw new Error(`${RELEASE_WORKFLOW_FILE} thất bại (run ${run.id}, conclusion=${run.conclusion}). Không tự thử lại.`);
    }

    const moved = checkMainMoved(`chờ ${RELEASE_WORKFLOW_FILE}`);
    if (moved) return moved;
    if (now() >= candidateDeadline) {
      throw new Error(`Hết thời gian chờ ${RELEASE_WORKFLOW_FILE} (run ${run.id}).`);
    }
    await sleep(pollIntervalMs);
  }
}

export function formatCandidateSummary({ repo = REPO, candidateRunId, version, build, sourceSha, artifactName, reused = false }) {
  const safeId = parseRunId(String(candidateRunId));
  parseStrictVersion(version);
  assertExactSha(sourceSha, 'source_sha');
  const runUrl = `https://github.com/${repo}/actions/runs/${safeId}`;
  return [
    `### Ứng viên RN Android \`${version}\` (build \`${build}\`) đã sẵn sàng`,
    '',
    `- **\`candidate_run_id\`:** \`${safeId}\``,
    `- **Lượt dựng ứng viên:** ${runUrl}${reused ? ' _(dùng lại lượt xanh có sẵn)_' : ''}`,
    `- **Artifact đã ký:** \`${artifactName}\``,
    `- **Source commit:** \`${sourceSha}\``,
    '',
    '#### Bước phát hành tiếp theo',
    `- Khi biến repo \`PHAT_HANH_BAT\` = \`true\`, job \`tu-dang\` sẽ tự động gọi **Phát hành RN Android** (\`phat-hanh-rn.yml\`) ở đường tự động (**Chưa thử trên máy thật**, không đặt \`da_thu_cai_de_may_that\`).`,
    `- Nếu \`PHAT_HANH_BAT\` đang tắt, có thể tải artifact \`${artifactName}\`, thử cài đè trên máy Android thật (\`adb install -r\`, **không** gỡ app), rồi bấm tay **Phát hành RN Android** (\`phat-hanh-rn.yml\`) trên \`main\` với \`candidate_run_id\` = \`${safeId}\` và \`da_thu_cai_de_may_that\` = \`true\`.`,
    '',
    '_Script dựng ứng viên không đặt cờ xác nhận máy thật; mọi cổng verify-run, chữ ký, ABI, tổ tiên main và Release bất biến vẫn chạy ở `phat-hanh-rn.yml`._'
  ].join('\n') + '\n';
}

/** Định dạng tóm tắt job cho lệnh `xet`. */
export function formatPlanSummary(plan) {
  if (plan.action === 'cho_lai') {
    return `### Hoãn dựng RN \`${plan.version}\` (main đã chuyển SHA)\n\n- ${plan.reason}\n`;
  }
  if (plan.action === 'skip') {
    if (plan.candidateRunId) {
      return `### Dùng lại ứng viên, chuyển sang phát hành RN \`${plan.version}\`\n\n- ${plan.reason}\n`;
    }
    return `### Bỏ qua chuẩn bị phát hành RN \`${plan.version}\`\n\n- ${plan.reason}\n`;
  }
  return '';
}

function appendOutputs(outputPath, entries) {
  if (!outputPath) return;
  const lines = Object.entries(entries).map(([k, v]) => `${k}=${String(v)}`);
  appendFileSync(outputPath, lines.join('\n') + '\n');
}

function appendSummary(summaryPath, markdown) {
  if (!summaryPath) return;
  appendFileSync(summaryPath, markdown.endsWith('\n') ? markdown : markdown + '\n');
}

if (import.meta.main === undefined) {
  throw new Error('Cần Node.js 24.2+ để chạy chuan-bi-phat-hanh-rn.');
}
if (import.meta.main) {
  const { values: a, positionals: [cmd] } = parseArgs({
    allowPositionals: true,
    options: {
      event: { type: 'string' },
      'source-sha': { type: 'string' },
      repo: { type: 'string', default: REPO },
      'version-file': { type: 'string', default: RN_VERSION_FILE },
      'live-receipt': { type: 'string', default: 'apps/landing/rn-release.json' },
      version: { type: 'string' },
      'run-info': { type: 'string' },
      out: { type: 'string' },
      'github-output': { type: 'string' },
      'github-summary': { type: 'string' },
      'gate-timeout-min': { type: 'string', default: '120' },
      'candidate-timeout-min': { type: 'string', default: '100' },
      'poll-sec': { type: 'string', default: '30' }
    }
  });

  const gh = createGhClient({ repo: a.repo });

  if (cmd === 'xet') {
    if (!a.event || !a['source-sha']) {
      throw new Error('Cần --event và --source-sha cho lệnh xet.');
    }
    const declaredRaw = JSON.parse(readFileSync(a['version-file'], 'utf8'));
    const liveRaw = JSON.parse(readFileSync(a['live-receipt'], 'utf8'));
    const plan = evaluatePlan({
      eventName: a.event,
      sourceSha: a['source-sha'],
      declaredRaw,
      liveRaw,
      gh,
      repo: a.repo,
      appConfigured: process.env.APP_CONFIGURED === 'true'
    });
    if (a.out) writeFileSync(a.out, JSON.stringify(plan, null, 2) + '\n');
    console.log(plan.reason);

    if (plan.action === 'cho_lai') {
      console.log(`::warning::${plan.reason}`);
      appendSummary(a['github-summary'], formatPlanSummary(plan));
    } else if (plan.action === 'skip') {
      appendSummary(a['github-summary'], formatPlanSummary(plan));
    }

    appendOutputs(a['github-output'], {
      ket_qua: plan.action,
      version: plan.version,
      build: plan.build,
      source_sha: plan.sourceSha,
      candidate_run_id: plan.candidateRunId ?? ''
    });
  } else if (cmd === 'dung') {
    if (!a['source-sha'] || !a.version) {
      throw new Error('Cần --source-sha và --version cho lệnh dung.');
    }
    const gateTimeoutMin = Number(a['gate-timeout-min']);
    const candidateTimeoutMin = Number(a['candidate-timeout-min']);
    const pollSec = Number(a['poll-sec']);
    if (!Number.isFinite(gateTimeoutMin) || gateTimeoutMin <= 0 ||
        !Number.isFinite(candidateTimeoutMin) || candidateTimeoutMin <= 0 ||
        !Number.isFinite(pollSec) || pollSec <= 0) {
      throw new Error('Tham số thời gian chờ/chu kỳ kiểm không hợp lệ.');
    }
    const result = await runPrepareCandidate({
      gh,
      repo: a.repo,
      sourceSha: a['source-sha'],
      version: a.version,
      gateTimeoutMs: gateTimeoutMin * 60_000,
      candidateTimeoutMs: candidateTimeoutMin * 60_000,
      pollIntervalMs: pollSec * 1_000
    });
    if (a.out) writeFileSync(a.out, JSON.stringify(result, null, 2) + '\n');

    if (result.status === 'main_moved') {
      console.log(`::warning::${result.reason}`);
      appendSummary(a['github-summary'], `### Hoãn dựng RN \`${result.version}\` (main đã chuyển SHA)\n\n- ${result.reason}\n`);
      appendOutputs(a['github-output'], {
        ket_qua: 'cho_lai',
        version: result.version,
        candidate_run_id: ''
      });
    } else {
      console.log(`Đã dựng xong ứng viên RN ${result.version}: candidate_run_id=${result.candidateRunId}`);
      appendOutputs(a['github-output'], {
        ket_qua: 'done',
        version: result.version,
        candidate_run_id: result.candidateRunId,
        artifact_name: result.artifactName
      });
    }
  } else if (cmd === 'summary') {
    if (!a['run-info'] || !a['source-sha'] || !a.version || !a['github-summary']) {
      throw new Error('Cần --run-info, --source-sha, --version và --github-summary cho lệnh summary.');
    }
    const info = JSON.parse(readFileSync(a['run-info'], 'utf8'));
    if (info.version !== a.version || info.headSha !== a['source-sha']) {
      throw new Error('Thông tin verify-run không khớp version hoặc source_sha đã dựng.');
    }
    const reused = Boolean(a.out && JSON.parse(readFileSync(a.out, 'utf8')).reused);
    appendSummary(
      a['github-summary'],
      formatCandidateSummary({
        repo: a.repo,
        candidateRunId: info.runId,
        version: info.version,
        build: info.build,
        sourceSha: info.headSha,
        artifactName: info.artifactName,
        reused
      })
    );
  } else {
    throw new Error('Lệnh không hợp lệ. Dùng: xet | dung | summary');
  }
}
