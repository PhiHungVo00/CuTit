import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CI_GATE,
  GATE_WORKFLOWS,
  RELEASE_WORKFLOW_FILE,
  createGhClient,
  evaluatePlan,
  findExistingCandidateArtifact,
  findExistingReleaseOrTag,
  formatCandidateSummary,
  formatPlanSummary,
  parseDeclaredVersion,
  parseLiveReceipt,
  runPrepareCandidate
} from './chuan-bi-phat-hanh-rn.mjs';
import { REPO } from './rn-release-gate.mjs';

const SHA_1 = '1'.repeat(40);
const SHA_2 = '2'.repeat(40);
const NOW_MS = Date.parse('2027-01-02T12:00:00Z');

const WORKFLOW_IDS = {
  'ci.yml': 10,
  'mobile-rn-apk.yml': 11,
  'mobile-rn-ios.yml': 12,
  'mobile-rn-migration.yml': 13,
  'mobile-rn-release.yml': 14
};

function makeWorkflow(file) {
  return { id: WORKFLOW_IDS[file], path: `.github/workflows/${file}`, state: 'active' };
}

function makeRun({ id, file, event, sha = SHA_1, status = 'completed', conclusion = 'success', runNumber = id, attempt = 1 }) {
  return {
    id,
    run_number: runNumber,
    run_attempt: attempt,
    path: `.github/workflows/${file}`,
    workflow_id: WORKFLOW_IDS[file],
    head_sha: sha,
    head_branch: 'main',
    event,
    status,
    conclusion,
    repository: { full_name: REPO },
    head_repository: { full_name: REPO }
  };
}

function makeJobs(gate, run) {
  return {
    jobs: [
      {
        id: run.id * 10,
        run_id: run.id,
        run_attempt: run.run_attempt,
        head_sha: run.head_sha,
        name: gate.job,
        status: 'completed',
        conclusion: 'success',
        steps: gate.steps.map((name) => ({ name, status: 'completed', conclusion: 'success' }))
      }
    ]
  };
}

function makeFakeGh(state) {
  const dispatched = [];
  const gh = {
    dispatched,
    apiJson(apiPath) {
      if (apiPath === `repos/${REPO}/git/ref/heads/main`) {
        return { object: { sha: state.mainSha ?? SHA_1 } };
      }
      const wfMatch = /^repos\/[^/]+\/[^/]+\/actions\/workflows\/([^/]+)$/.exec(apiPath);
      if (wfMatch) return makeWorkflow(wfMatch[1]);

      const runsListMatch = /^repos\/[^/]+\/[^/]+\/actions\/workflows\/(\d+)\/runs\?/.exec(apiPath);
      if (runsListMatch) {
        const wfId = Number(runsListMatch[1]);
        const url = new URL(`https://api.example/${apiPath}`);
        const sha = url.searchParams.get('head_sha');
        const event = url.searchParams.get('event');
        const list = (state.runs ?? []).filter((r) => r.workflow_id === wfId && r.head_sha === sha && r.event === event);
        return { workflow_runs: list };
      }

      const jobsMatch = /^repos\/[^/]+\/[^/]+\/actions\/runs\/(\d+)\/attempts\/(\d+)\/jobs/.exec(apiPath);
      if (jobsMatch) {
        const runId = Number(jobsMatch[1]);
        const run = (state.runs ?? []).find((r) => r.id === runId);
        if (!run) throw new Error(`missing run ${runId}`);
        if (state.jobsByRunId?.[runId]) return state.jobsByRunId[runId];
        const gate = [CI_GATE, ...GATE_WORKFLOWS].find((g) => WORKFLOW_IDS[g.file] === run.workflow_id);
        return makeJobs(gate, run);
      }

      const runMatch = /^repos\/[^/]+\/[^/]+\/actions\/runs\/(\d+)$/.exec(apiPath);
      if (runMatch) {
        const runId = Number(runMatch[1]);
        const run = (state.runs ?? []).find((r) => r.id === runId);
        if (!run) throw new Error(`missing run ${runId}`);
        return run;
      }

      const tagMatch = /^repos\/[^/]+\/[^/]+\/git\/matching-refs\/tags\/(.+)$/.exec(apiPath);
      if (tagMatch) {
        const tag = decodeURIComponent(tagMatch[1]);
        return (state.tags ?? [])
          .filter((t) => (typeof t === 'string' ? t === tag : t.name === tag))
          .map((t) => (typeof t === 'string' ? { ref: `refs/tags/${t}` } : { ref: `refs/tags/${t.name}`, object: t.object }));
      }

      const tagObjMatch = /^repos\/[^/]+\/[^/]+\/git\/tags\/([0-9a-f]{40})$/.exec(apiPath);
      if (tagObjMatch) {
        const obj = state.tagObjects?.[tagObjMatch[1]];
        if (!obj) throw new Error(`missing tag object ${tagObjMatch[1]}`);
        return obj;
      }

      const branchMatch = /^repos\/[^/]+\/[^/]+\/git\/matching-refs\/heads\/(.+)$/.exec(apiPath);
      if (branchMatch) {
        const prefix = branchMatch[1];
        return (state.branches ?? [])
          .filter((b) => b.startsWith(prefix))
          .map((b) => ({ ref: `refs/heads/${b}` }));
      }

      const compareMatch = /^repos\/[^/]+\/[^/]+\/compare\/([0-9a-f]{40})\.\.\.([0-9a-f]{40})$/.exec(apiPath);
      if (compareMatch) {
        if (state.compareCalls) state.compareCalls.push(`${compareMatch[1]}...${compareMatch[2]}`);
        const key = `${compareMatch[1]}...${compareMatch[2]}`;
        if (state.compares?.[key] !== undefined) return state.compares[key];
        throw new Error(`unexpected compare: ${key}`);
      }

      throw new Error(`unexpected apiJson: ${apiPath}`);
    },
    apiPaginatedArray(apiPath) {
      if (apiPath.startsWith(`repos/${REPO}/releases?`)) {
        return state.releases ?? [];
      }
      throw new Error(`unexpected apiPaginatedArray: ${apiPath}`);
    },
    apiPaginatedItems(apiPath, key) {
      if (apiPath.startsWith(`repos/${REPO}/actions/artifacts?`)) {
        const url = new URL(`https://api.example/${apiPath}`);
        const name = url.searchParams.get('name');
        return (state.artifacts ?? []).filter((a) => a.name === name);
      }
      const runArtMatch = /^repos\/[^/]+\/[^/]+\/actions\/runs\/(\d+)\/artifacts/.exec(apiPath);
      if (runArtMatch && key === 'artifacts') {
        const runId = Number(runArtMatch[1]);
        return (state.runArtifacts?.[runId] ?? []);
      }
      throw new Error(`unexpected apiPaginatedItems: ${apiPath}`);
    },
    dispatchWorkflow({ file, ref, inputs }) {
      dispatched.push({ file, ref, inputs });
      if (state.onDispatch) state.onDispatch({ file, ref, inputs, state });
    }
  };
  return gh;
}

test('parseDeclaredVersion và parseLiveReceipt: kiểm chặt x.y.z và chặn sai dạng', () => {
  assert.deepEqual(parseDeclaredVersion({ version: '1.2.0' }), { version: '1.2.0', build: 1002000 });
  assert.deepEqual(parseLiveReceipt({ version: '1.1.0', build: 1001000 }), { version: '1.1.0', build: 1001000 });
  assert.deepEqual(parseLiveReceipt({ version: '0.0.0', build: 0 }), { version: '0.0.0', build: 0 });
  for (const bad of [{}, { version: '1.2' }, { version: 'v1.2.0' }, { version: '01.2.0' }, { version: '0.0.0' }, { version: '1.1000.0' }, { version: '1.2.0 ' }]) {
    assert.throws(() => parseDeclaredVersion(bad), undefined, JSON.stringify(bad));
  }
  assert.throws(() => parseLiveReceipt({ version: '1.1.0', build: 1001001 }));
});

test('apps/mobile/rn-version.json hiện tại bằng apps/landing/rn-release.json để không kích hoạt gì', () => {
  const declared = parseDeclaredVersion(JSON.parse(readFileSync(new URL('../../mobile/rn-version.json', import.meta.url), 'utf8')));
  const live = parseLiveReceipt(JSON.parse(readFileSync(new URL('../../landing/rn-release.json', import.meta.url), 'utf8')));
  assert.equal(declared.version, live.version);
  assert.equal(declared.build, live.build);
});

test('evaluatePlan: xét theo trạng thái — kiểm đầy đủ điều kiện dựng, bỏ qua, main di chuyển và sai dạng', () => {
  const baseLive = { version: '1.1.0', build: 1001000 };

  // Sai dạng phiên bản -> đỏ ngay
  assert.throws(() => evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: 'bad' },
    liveRaw: baseLive,
    gh: makeFakeGh({})
  }));

  // Tự động (CI push xanh trên main): chỉ cần cao hơn live, chưa release/tag, chưa candidate -> dựng!
  assert.equal(evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({ mainSha: SHA_1 }),
    nowMs: NOW_MS
  }).action, 'dung');

  // Bấm tay: đủ điều kiện -> dựng!
  assert.equal(evaluatePlan({
    eventName: 'workflow_dispatch',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({ mainSha: SHA_1 }),
    nowMs: NOW_MS
  }).action, 'dung');

  // Phiên bản không cao hơn live -> bỏ qua (cả tự động lẫn bấm tay)
  assert.equal(evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.1.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({}),
    nowMs: NOW_MS
  }).action, 'skip');
  assert.equal(evaluatePlan({
    eventName: 'workflow_dispatch',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.1.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({}),
    nowMs: NOW_MS
  }).action, 'skip');

  // Release draft -> báo đỏ, không tự xóa.
  assert.equal(findExistingReleaseOrTag({ gh: makeFakeGh({ releases: [{ tag_name: 'rn-v1.2.0', draft: true }] }), version: '1.2.0' }).kind, 'draft-release');
  assert.throws(() => evaluatePlan({
    eventName: 'workflow_dispatch',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({ releases: [{ tag_name: 'rn-v1.2.0', draft: true }] }),
    nowMs: NOW_MS
  }), /draft.*không tự xóa/i);

  // Chỉ có tag (thiếu Release, không có ứng viên hoặc lệch commit) -> báo đỏ, không tự xóa.
  assert.throws(() => evaluatePlan({
    eventName: 'workflow_dispatch',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({ tags: ['rn-v1.2.0'] }),
    nowMs: NOW_MS
  }), /tag.*không tự xóa/i);

  // Đã có artifact rn-signed-candidate-1.2.0 chưa hết hạn từ mobile-rn-release success -> bỏ qua dựng nhưng xuất candidateRunId để tự đăng lại.
  const okRelRun = makeRun({ id: 500, file: RELEASE_WORKFLOW_FILE, event: 'workflow_dispatch', sha: SHA_1 });
  const ghWithCand = makeFakeGh({
    runs: [okRelRun],
    artifacts: [{ id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } }]
  });
  assert.equal(findExistingCandidateArtifact({ gh: ghWithCand, version: '1.2.0', nowMs: NOW_MS }).runId, '500');
  const reusePlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: ghWithCand,
    nowMs: NOW_MS
  });
  assert.equal(reusePlan.action, 'skip');
  assert.equal(reusePlan.candidateRunId, '500');

  // Chỉ có tag lệch commit với ứng viên -> báo đỏ, không tự xóa.
  assert.throws(() => evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({
      tags: [{ name: 'rn-v1.2.0', object: { type: 'commit', sha: SHA_2 } }],
      runs: [okRelRun],
      artifacts: [{ id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } }]
    }),
    nowMs: NOW_MS
  }), /lệch commit.*không tự xóa/i);

  // Chỉ có tag khớp commit với ứng viên (lightweight hoặc annotated) -> skip kèm candidateRunId để hoàn tất Release.
  const tagMatchPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({
      tags: [{ name: 'rn-v1.2.0', object: { type: 'tag', sha: SHA_2 } }],
      tagObjects: { [SHA_2]: { object: { type: 'commit', sha: SHA_1 } } },
      runs: [okRelRun],
      artifacts: [{ id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } }]
    }),
    nowMs: NOW_MS
  });
  assert.equal(tagMatchPlan.action, 'skip');
  assert.equal(tagMatchPlan.candidateRunId, '500');

  // Đã có Release (tự động, không draft) mà rn-release.json trên main chưa cập nhật và còn ứng viên khớp target_commitish -> xuất candidateRunId để hoàn tất biên nhận.
  const autoRelease = { tag_name: 'rn-v1.2.0', draft: false, body: '> **Chưa thử trên máy thật.**', target_commitish: SHA_1 };
  const relMeta = findExistingReleaseOrTag({ gh: makeFakeGh({ releases: [autoRelease] }), version: '1.2.0' });
  assert.equal(relMeta.body, autoRelease.body);
  assert.equal(relMeta.target_commitish, SHA_1);
  const relWithoutReceiptPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({
      releases: [autoRelease],
      runs: [okRelRun],
      artifacts: [{ id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } }]
    }),
    nowMs: NOW_MS
  });
  assert.equal(relWithoutReceiptPlan.action, 'skip');
  assert.equal(relWithoutReceiptPlan.candidateRunId, '500');

  // Release đường bấm tay (thiếu ghi chú 'Chưa thử trên máy thật') -> skip không xuất candidateRunId.
  const manualRelPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({
      releases: [{ tag_name: 'rn-v1.2.0', draft: false, body: 'Bản xác nhận cài đè máy thật.', target_commitish: SHA_1 }],
      runs: [okRelRun],
      artifacts: [{ id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } }]
    }),
    nowMs: NOW_MS
  });
  assert.equal(manualRelPlan.action, 'skip');
  assert.equal(manualRelPlan.candidateRunId, undefined);

  // Release tự động nhưng ứng viên chỉ có ở SHA khác target_commitish (hoặc target_commitish không phải SHA 40 hex) -> skip không xuất candidateRunId.
  const otherRelRun = makeRun({ id: 501, file: RELEASE_WORKFLOW_FILE, event: 'workflow_dispatch', sha: SHA_2 });
  const relMismatchPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({
      releases: [{ ...autoRelease, target_commitish: SHA_1 }],
      runs: [otherRelRun],
      artifacts: [{ id: 10, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 501 } }]
    }),
    nowMs: NOW_MS
  });
  assert.equal(relMismatchPlan.action, 'skip');
  assert.equal(relMismatchPlan.candidateRunId, undefined);

  const relBadTargetPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({
      releases: [{ ...autoRelease, target_commitish: 'main' }],
      runs: [okRelRun],
      artifacts: [{ id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } }]
    }),
    nowMs: NOW_MS
  });
  assert.equal(relBadTargetPlan.action, 'skip');
  assert.equal(relBadTargetPlan.candidateRunId, undefined);

  // Release tự động + có nhiều ứng viên còn hạn -> chọn đúng ứng viên khớp target_commitish (không lấy cái mới nhất).
  const relPickMatchingPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_2,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({
      releases: [autoRelease],
      runs: [okRelRun, otherRelRun],
      artifacts: [
        { id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } },
        { id: 10, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 501 } }
      ]
    }),
    nowMs: NOW_MS
  });
  assert.equal(relPickMatchingPlan.action, 'skip');
  assert.equal(relPickMatchingPlan.candidateRunId, '500');

  // Tag khớp ứng viên cũ hơn trong nhiều ứng viên còn hạn -> chọn đúng ứng viên theo headSha.
  const tagPickMatchingPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_2,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({
      tags: [{ name: 'rn-v1.2.0', object: { type: 'commit', sha: SHA_1 } }],
      runs: [okRelRun, otherRelRun],
      artifacts: [
        { id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } },
        { id: 10, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 501 } }
      ]
    }),
    nowMs: NOW_MS
  });
  assert.equal(tagPickMatchingPlan.action, 'skip');
  assert.equal(tagPickMatchingPlan.candidateRunId, '500');

  // Release tự động + nhánh phat-hanh/rn-v1.2.0 đã tồn tại: chưa cấu hình App -> skip không candidateRunId; đã cấu hình App (hoặc chỉ trùng tiền tố nhánh) -> vẫn trả candidateRunId.
  const branchNoAppPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    appConfigured: false,
    gh: makeFakeGh({
      releases: [autoRelease],
      branches: ['phat-hanh/rn-v1.2.0'],
      runs: [okRelRun],
      artifacts: [{ id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } }]
    }),
    nowMs: NOW_MS
  });
  assert.equal(branchNoAppPlan.action, 'skip');
  assert.equal(branchNoAppPlan.candidateRunId, undefined);

  const branchWithAppPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    appConfigured: true,
    gh: makeFakeGh({
      releases: [autoRelease],
      branches: ['phat-hanh/rn-v1.2.0'],
      runs: [okRelRun],
      artifacts: [{ id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } }]
    }),
    nowMs: NOW_MS
  });
  assert.equal(branchWithAppPlan.action, 'skip');
  assert.equal(branchWithAppPlan.candidateRunId, '500');

  const prefixBranchPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    appConfigured: false,
    gh: makeFakeGh({
      releases: [autoRelease],
      branches: ['phat-hanh/rn-v1.2.0-backup'],
      runs: [okRelRun],
      artifacts: [{ id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } }]
    }),
    nowMs: NOW_MS
  });
  assert.equal(prefixBranchPlan.action, 'skip');
  assert.equal(prefixBranchPlan.candidateRunId, '500');

  // Đã có Release (tự động, không draft) nhưng KHÔNG còn ứng viên -> skip không xuất candidateRunId.
  const relNoCandPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({ releases: [autoRelease] }),
    nowMs: NOW_MS
  });
  assert.equal(relNoCandPlan.action, 'skip');
  assert.equal(relNoCandPlan.candidateRunId, undefined);

  // Chưa có Release/tag, dùng lại ứng viên khác SHA: compare đạt (chỉ đổi docs/file ngoài app) thì dùng lại; đổi mã app, status lệch hoặc >= 300 file thì báo đỏ.
  const compareCalls = [];
  const reuseDocsPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_2,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({
      compareCalls,
      compares: {
        [`${SHA_1}...${SHA_2}`]: {
          status: 'ahead',
          files: [
            { filename: 'docs/a.md', previous_filename: 'README.md' },
            { filename: 'apps/host-shell/package.json' }
          ]
        }
      },
      runs: [okRelRun],
      artifacts: [{ id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } }]
    }),
    nowMs: NOW_MS
  });
  assert.equal(reuseDocsPlan.action, 'skip');
  assert.equal(reuseDocsPlan.candidateRunId, '500');
  assert.deepEqual(compareCalls, [`${SHA_1}...${SHA_2}`]);

  const sameShaCompareCalls = [];
  evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({
      compareCalls: sameShaCompareCalls,
      runs: [okRelRun],
      artifacts: [{ id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } }]
    }),
    nowMs: NOW_MS
  });
  assert.equal(sameShaCompareCalls.length, 0);

  for (const badCompare of [
    { status: 'behind', files: [] },
    { status: 'diverged', files: [] },
    { status: 'ahead' },
    { status: 'ahead', files: Array.from({ length: 300 }, (_, i) => ({ filename: `docs/${i}.md` })) },
    { status: 'ahead', files: [{ filename: 'apps/mobile/App.tsx' }] },
    { status: 'ahead', files: [{ filename: 'docs/moved.md', previous_filename: 'packages/shared/index.ts' }] },
    { status: 'ahead', files: [{ filename: 'pnpm-lock.yaml' }] },
    { status: 'ahead', files: [{ filename: 'pnpm-workspace.yaml' }] },
    { status: 'ahead', files: [{ filename: 'package.json' }] }
  ]) {
    assert.throws(() => evaluatePlan({
      eventName: 'workflow_run',
      sourceSha: SHA_2,
      declaredRaw: { version: '1.2.0' },
      liveRaw: baseLive,
      gh: makeFakeGh({
        compares: { [`${SHA_1}...${SHA_2}`]: badCompare },
        runs: [okRelRun],
        artifacts: [{ id: 9, name: 'rn-signed-candidate-1.2.0', expired: false, workflow_run: { id: 500 } }]
      }),
      nowMs: NOW_MS
    }), /rn-version\.json/);
  }

  // Ứng viên khác phiên bản khai báo không được dùng lại.
  const wrongVerPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({
      mainSha: SHA_1,
      runs: [okRelRun],
      artifacts: [{ id: 9, name: 'rn-signed-candidate-1.3.0', expired: false, workflow_run: { id: 500 } }]
    }),
    nowMs: NOW_MS
  });
  assert.equal(wrongVerPlan.action, 'dung');
  assert.equal(wrongVerPlan.candidateRunId, undefined);

  // main đã đi khỏi SHA -> cho_lai (kết thúc xanh kèm cảnh báo, không còn dấu rn-cho-lai)
  const movedPlan = evaluatePlan({
    eventName: 'workflow_run',
    sourceSha: SHA_1,
    declaredRaw: { version: '1.2.0' },
    liveRaw: baseLive,
    gh: makeFakeGh({ mainSha: SHA_2 }),
    nowMs: NOW_MS
  });
  assert.equal(movedPlan.action, 'cho_lai');
  assert.doesNotMatch(movedPlan.reason, /rn-cho-lai/);
});

test('runPrepareCandidate: dispatch đúng 3 cổng + mobile-rn-release rồi trả candidate_run_id', async () => {
  let nextId = 100;
  const ciRun = makeRun({ id: 1, file: 'ci.yml', event: 'push', sha: SHA_1 });
  const state = {
    mainSha: SHA_1,
    runs: [ciRun],
    runArtifacts: {},
    onDispatch({ file, ref, inputs, state: s }) {
      assert.equal(ref, 'main');
      if (file === 'mobile-rn-migration.yml') {
        assert.deepEqual(inputs, { source_commit: SHA_1 });
      } else if (file === RELEASE_WORKFLOW_FILE) {
        assert.deepEqual(inputs, { source_commit: SHA_1, release_version: '1.2.0', confirm_candidate: 'true' });
      } else {
        assert.deepEqual(inputs, {});
      }
      const id = nextId++;
      const run = makeRun({ id, file, event: 'workflow_dispatch', sha: SHA_1, status: 'completed', conclusion: 'success' });
      s.runs.push(run);
      if (file === RELEASE_WORKFLOW_FILE) {
        s.runArtifacts[id] = [{ id: 900, name: 'rn-signed-candidate-1.2.0', expired: false }];
      }
    }
  };

  const gh = makeFakeGh(state);
  const res = await runPrepareCandidate({
    gh,
    sourceSha: SHA_1,
    version: '1.2.0',
    sleep: async () => {},
    pollIntervalMs: 0,
    log: () => {}
  });
  assert.equal(res.status, 'done');
  assert.equal(res.candidateRunId, '103');
  assert.equal(res.artifactName, 'rn-signed-candidate-1.2.0');
  assert.equal(res.reused, false);
  assert.deepEqual(gh.dispatched.map((d) => d.file), [
    'mobile-rn-apk.yml',
    'mobile-rn-ios.yml',
    'mobile-rn-migration.yml',
    'mobile-rn-release.yml'
  ]);
});

test('runPrepareCandidate: không dispatch trùng khi cổng đã xanh hoặc đang chạy', async () => {
  const ciRun = makeRun({ id: 1, file: 'ci.yml', event: 'push', sha: SHA_1 });
  const apkRun = makeRun({ id: 2, file: 'mobile-rn-apk.yml', event: 'workflow_dispatch', sha: SHA_1 });
  const iosRun = makeRun({ id: 3, file: 'mobile-rn-ios.yml', event: 'workflow_dispatch', sha: SHA_1, status: 'in_progress', conclusion: null });
  const migRun = makeRun({ id: 4, file: 'mobile-rn-migration.yml', event: 'workflow_dispatch', sha: SHA_1 });
  const relRun = makeRun({ id: 5, file: RELEASE_WORKFLOW_FILE, event: 'workflow_dispatch', sha: SHA_1 });

  let polls = 0;
  const gh = makeFakeGh({
    mainSha: SHA_1,
    runs: [ciRun, apkRun, iosRun, migRun, relRun],
    runArtifacts: { 5: [{ id: 901, name: 'rn-signed-candidate-1.2.0', expired: false }] }
  });

  const res = await runPrepareCandidate({
    gh,
    sourceSha: SHA_1,
    version: '1.2.0',
    sleep: async () => {
      polls++;
      // Giả lập ios hoàn tất sau 1 nhịp chờ.
      iosRun.status = 'completed';
      iosRun.conclusion = 'success';
    },
    pollIntervalMs: 0,
    log: () => {}
  });
  assert.equal(res.status, 'done');
  assert.equal(res.reused, true);
  assert.equal(res.candidateRunId, '5');
  assert.equal(polls, 1);
  assert.equal(gh.dispatched.length, 0);
});

test('runPrepareCandidate: main đổi SHA trước khi xong thì trả main_moved, cổng đỏ thật thì ném lỗi', async () => {
  const ciRun = makeRun({ id: 1, file: 'ci.yml', event: 'push', sha: SHA_1 });
  const apkFail = makeRun({ id: 2, file: 'mobile-rn-apk.yml', event: 'workflow_dispatch', sha: SHA_1, status: 'completed', conclusion: 'failure' });

  // Cổng đỏ khi main vẫn ở SHA_1 -> ném lỗi (không tự thử lại).
  const ghFail = makeFakeGh({ mainSha: SHA_1, runs: [ciRun, apkFail] });
  await assert.rejects(() => runPrepareCandidate({
    gh: ghFail,
    sourceSha: SHA_1,
    version: '1.2.0',
    sleep: async () => {},
    log: () => {}
  }), /mobile-rn-apk\.yml/);
  assert.equal(ghFail.dispatched.length, 0);

  // main đã chuyển sang SHA_2 -> trả main_moved (kết thúc xanh kèm cảnh báo), không ném lỗi.
  const ghMoved = makeFakeGh({ mainSha: SHA_2, runs: [ciRun] });
  const moved = await runPrepareCandidate({
    gh: ghMoved,
    sourceSha: SHA_1,
    version: '1.2.0',
    sleep: async () => {},
    log: () => {}
  });
  assert.equal(moved.status, 'main_moved');
  assert.equal(moved.mainSha, SHA_2);
  assert.equal(ghMoved.dispatched.length, 0);

  // main chuyển giữa lúc đang chờ mobile-rn-release -> trả main_moved.
  const apkOk = makeRun({ id: 2, file: 'mobile-rn-apk.yml', event: 'workflow_dispatch', sha: SHA_1 });
  const iosOk = makeRun({ id: 3, file: 'mobile-rn-ios.yml', event: 'workflow_dispatch', sha: SHA_1 });
  const migOk = makeRun({ id: 4, file: 'mobile-rn-migration.yml', event: 'workflow_dispatch', sha: SHA_1 });
  const relRunning = makeRun({ id: 5, file: RELEASE_WORKFLOW_FILE, event: 'workflow_dispatch', sha: SHA_1, status: 'in_progress', conclusion: null });
  const midState = { mainSha: SHA_1, runs: [ciRun, apkOk, iosOk, migOk, relRunning] };
  const movedMid = await runPrepareCandidate({
    gh: makeFakeGh(midState),
    sourceSha: SHA_1,
    version: '1.2.0',
    sleep: async () => { midState.mainSha = SHA_2; },
    log: () => {}
  });
  assert.equal(movedMid.status, 'main_moved');
});

test('createGhClient: gọi gh không qua shell và phân trang đúng', () => {
  const calls = [];
  const gh = createGhClient({
    repo: REPO,
    execFileSync(cmd, args, opts) {
      calls.push({ cmd, args, shell: opts?.shell });
      if (args.includes('--slurp')) {
        return JSON.stringify([{ artifacts: [{ id: 1 }] }, { artifacts: [{ id: 2 }] }]);
      }
      if (args[0] === 'workflow') return '';
      return JSON.stringify({ ok: true });
    }
  });
  assert.deepEqual(gh.apiPaginatedItems('repos/a/b/actions/artifacts?per_page=100', 'artifacts'), [{ id: 1 }, { id: 2 }]);
  gh.dispatchWorkflow({ file: 'mobile-rn-migration.yml', ref: 'main', inputs: { source_commit: SHA_1 } });
  assert.equal(calls[0].cmd, 'gh');
  assert.notEqual(calls[0].shell, true);
  assert.deepEqual(calls[1].args, ['workflow', 'run', 'mobile-rn-migration.yml', '--repo', REPO, '--ref', 'main', '-f', `source_commit=${SHA_1}`]);
});

test('formatPlanSummary: skip có candidateRunId phải báo dùng lại ứng viên', () => {
  const reuseMd = formatPlanSummary({ action: 'skip', version: '1.2.0', candidateRunId: '500', reason: 'Dùng lại.' });
  assert.match(reuseMd, /Dùng lại ứng viên, chuyển sang phát hành/);
  assert.doesNotMatch(reuseMd, /Bỏ qua/);

  const skipMd = formatPlanSummary({ action: 'skip', version: '1.2.0', reason: 'Không cần dựng.' });
  assert.match(skipMd, /Bỏ qua chuẩn bị phát hành/);

  const holdMd = formatPlanSummary({ action: 'cho_lai', version: '1.2.0', reason: 'main đã đổi.' });
  assert.match(holdMd, /Hoãn dựng RN/);
});

test('formatCandidateSummary và workflow tĩnh tuân thủ quyền tối thiểu, SHA 40 ký tự, công tắc PHAT_HANH_BAT và gọi lồng an toàn', () => {
  const md = formatCandidateSummary({
    repo: REPO,
    candidateRunId: '123456',
    version: '1.2.0',
    build: 1002000,
    sourceSha: SHA_1,
    artifactName: 'rn-signed-candidate-1.2.0'
  });
  assert.match(md, /123456/);
  assert.match(md, /rn-signed-candidate-1\.2\.0/);
  assert.match(md, /Phát hành RN Android/);
  assert.match(md, /PHAT_HANH_BAT/);
  assert.match(md, /Chưa thử trên máy thật/);
  assert.match(md, /da_thu_cai_de_may_that/);
  assert.doesNotMatch(md, /BẮT BUỘC làm trước khi phát hành/);

  const wf = readFileSync(new URL('../../../.github/workflows/chuan-bi-phat-hanh-rn.yml', import.meta.url), 'utf8');
  // Mọi uses: ngoài workflow cục bộ phat-hanh-rn.yml phải ghim SHA 40 ký tự.
  for (const m of wf.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)) {
    if (m[1] === './.github/workflows/phat-hanh-rn.yml') continue;
    assert.match(m[1], /@[0-9a-f]{40}$/, `Action chưa ghim SHA 40 ký tự: ${m[1]}`);
  }
  assert.match(wf, /uses:\s*\.\/\.github\/workflows\/phat-hanh-rn\.yml/);
  // Không nội suy ${{ }} trong run:.
  const lines = wf.split(/\r?\n/);
  let inRun = false;
  let runIndent = 0;
  for (const line of lines) {
    const runMatch = /^(\s*)run:\s*(.*)$/.exec(line);
    if (runMatch) {
      assert.doesNotMatch(runMatch[2], /\$\{\{/, `Nội suy trực tiếp trong run: ${line}`);
      inRun = runMatch[2] === '|' || runMatch[2] === '|-' || runMatch[2] === '>';
      runIndent = runMatch[1].length;
      continue;
    }
    if (inRun) {
      if (!line.trim()) continue;
      const indent = line.match(/^\s*/)[0].length;
      if (indent <= runIndent) {
        inRun = false;
      } else {
        assert.doesNotMatch(line, /\$\{\{/, `Nội suy trực tiếp trong khối run: ${line}`);
      }
    }
  }
  // Không bao giờ gọi workflow run thủ công hay đặt cờ da_thu_cai_de_may_that=true.
  assert.doesNotMatch(wf, /workflow\s+run\s+phat-hanh-rn\.yml/);
  assert.doesNotMatch(wf, /da_thu_cai_de_may_that\s*[:=]\s*true/);
  assert.doesNotMatch(wf, /da_thu_cai_de_may_that:/);
  assert.match(wf, /cancel-in-progress:\s*false/);
  assert.match(wf, /actions:\s*write/);
  assert.match(wf, /APP_CONFIGURED:\s*\$\{\{\s*vars\.RN_BIEN_NHAN_CLIENT_ID != ''\s*\}\}/);

  // Job tu-dang chỉ chạy khi bật PHAT_HANH_BAT == 'true', dùng !cancelled(), truyền tu_dong: true, đủ quyền và secrets: inherit.
  const tuDangIdx = wf.indexOf('\n  tu-dang:\n');
  assert.ok(tuDangIdx > 0, 'Thiếu job tu-dang trong chuan-bi-phat-hanh-rn.yml');
  const tuDangBlock = wf.slice(tuDangIdx);
  assert.match(tuDangBlock, /needs:\s*\[xet,\s*dung-ung-vien\]/);
  assert.match(tuDangBlock, /!cancelled\(\)/);
  assert.match(tuDangBlock, /vars\.PHAT_HANH_BAT == 'true'/);
  assert.match(tuDangBlock, /needs\.xet\.result == 'success'/);
  assert.match(tuDangBlock, /needs\.xet\.outputs\.ket_qua == 'dung'/);
  assert.match(tuDangBlock, /needs\.dung-ung-vien\.result == 'success'/);
  assert.match(tuDangBlock, /needs\.dung-ung-vien\.outputs\.ket_qua == 'done'/);
  assert.match(tuDangBlock, /needs\.dung-ung-vien\.outputs\.verified == 'true'/);
  assert.match(tuDangBlock, /needs\.xet\.outputs\.ket_qua == 'skip'/);
  assert.match(tuDangBlock, /needs\.dung-ung-vien\.result == 'skipped'/);
  assert.match(tuDangBlock, /needs\.xet\.outputs\.candidate_run_id != ''/);
  assert.match(tuDangBlock, /actions:\s*read/);
  assert.match(tuDangBlock, /contents:\s*write/);
  assert.doesNotMatch(tuDangBlock, /actions:\s*write/);
  assert.match(tuDangBlock, /tu_dong:\s*true/);
  assert.match(tuDangBlock, /secrets:\s*inherit/);

  // Đã bỏ hẳn xét theo diff và dấu chờ thử lại rn-cho-lai.
  assert.doesNotMatch(wf, /rn-cho-lai/);
  assert.doesNotMatch(wf, /changed-files/);
  assert.doesNotMatch(wf, /marker-dir/);
  assert.doesNotMatch(wf, /fetch-depth/);
  assert.doesNotMatch(wf, /HEAD\^1/);
  assert.doesNotMatch(wf, /upload-artifact/);
});
