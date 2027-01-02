/**
 * Chạy tự động quy trình phát kho bài đóng sẵn lên máy chủ thử trong cùng một job:
 *   1. Gửi "kho-bai thu" qua SSH tới forced command /opt/becutit/cap-nhat-tu-github.sh.
 *   2. Phân tích nghiêm ngặt stdout từ apps/gateway/src/tools/phat-kho-bai.ts:
 *      - Đúng một dòng "Không có mục mới hoặc thay đổi cần phát hành." -> xanh và dừng (da_ghi=false).
 *      - Đúng một dòng khớp neo đầu-cuối:
 *        "OK: chạy thử đạt. Sẵn sàng phát hành bản <N> với: ghi <base> <hash16>"
 *        (và N === base + 1, khớp planHash/Phiên bản gốc nếu có)
 *        -> gửi đúng "kho-bai ghi <base> <hash16>".
 *      - Mọi trường hợp khác (exit != 0, lỗi SSH, không nhận ra, nhiều dòng, mâu thuẫn)
 *        -> đỏ và dừng, tuyệt đối không ghi.
 *
 * Repo công khai: tuyệt đối không in khóa SSH, biến môi trường hay cấu hình máy chủ.
 */
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const NO_CHANGES_LINE = 'Không có mục mới hoặc thay đổi cần phát hành.';
export const READY_LINE_RE = /^OK: chạy thử đạt\. Sẵn sàng phát hành bản ([1-9][0-9]{0,9}) với: ghi ([1-9][0-9]{0,8}) ([0-9a-f]{16})$/;

const NEAR_READY_RE = /^\s*OK:\s*chạy thử đạt/i;
const NEAR_NO_CHANGES_RE = /^\s*Không có mục mới hoặc thay đổi cần phát hành/i;
const BASE_VERSION_RE = /^[1-9][0-9]{0,8}$/;
const PLAN_HASH_RE = /^[0-9a-f]{16}$/;
const SSH_TARGET = 'becutit-deploy@ssh.becutit.me';
const DEFAULT_KNOWN_HOSTS = 'deploy/azure/known_hosts';

function writeOutput(env, pairs) {
  if (!env.GITHUB_OUTPUT) return;
  const content = Object.entries(pairs).map(([k, v]) => `${k}=${v}\n`).join('');
  appendFileSync(env.GITHUB_OUTPUT, content, 'utf8');
}

function appendSummary(env, text) {
  if (!env.GITHUB_STEP_SUMMARY) return;
  appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`, 'utf8');
}

function markdownCodeBlock(text) {
  const safeText = typeof text === 'string' ? text : '';
  const runs = safeText.match(/`+/g) ?? [];
  const maxRun = runs.reduce((max, run) => Math.max(max, run.length), 2);
  const fence = '`'.repeat(Math.max(3, maxRun + 1));
  const body = safeText.endsWith('\n') ? safeText : `${safeText}\n`;
  return `${fence}text\n${body}${fence}`;
}

function formatRunSummary(title, res) {
  const parts = [`### ${title}`, ''];
  if (res.stdout) {
    parts.push(markdownCodeBlock(res.stdout));
  } else {
    parts.push('_(stdout trống)_');
  }
  if (res.stderr) {
    parts.push('', 'Stderr:', markdownCodeBlock(res.stderr));
  }
  parts.push('');
  return parts.join('\n');
}

export function buildSshArgs(keyFile, knownHostsPath = DEFAULT_KNOWN_HOSTS) {
  return [
    '-i', keyFile,
    '-o', 'StrictHostKeyChecking=yes',
    '-o', `UserKnownHostsFile=${knownHostsPath}`,
    '-o', 'GlobalKnownHostsFile=/dev/null',
    '-o', 'HostKeyAlias=becutit-thu',
    '-o', 'IdentitiesOnly=yes',
    '-o', 'BatchMode=yes',
    '-o', 'ProxyCommand=cloudflared access ssh --hostname %h',
    '-o', 'ServerAliveInterval=15',
    SSH_TARGET,
  ];
}

export function parseThuOutput(stdout) {
  if (typeof stdout !== 'string') {
    return { action: 'error', reason: 'Đầu ra chạy thử (thu) không phải chuỗi hợp lệ.' };
  }

  const lines = stdout.split(/\r?\n/);
  const readyMatches = [];
  const noChangeMatches = [];
  const nearReadyLines = [];
  const nearNoChangeLines = [];
  const planHashLines = [];
  const baseVersionLines = [];

  for (const line of lines) {
    const readyMatch = READY_LINE_RE.exec(line);
    if (readyMatch) {
      readyMatches.push(readyMatch);
    } else if (NEAR_READY_RE.test(line)) {
      nearReadyLines.push(line);
    }

    if (line === NO_CHANGES_LINE) {
      noChangeMatches.push(line);
    } else if (NEAR_NO_CHANGES_RE.test(line)) {
      nearNoChangeLines.push(line);
    }

    if (/^\s*planHash:/i.test(line)) {
      planHashLines.push(line);
    }
    if (/^\s*Phiên bản gốc:/i.test(line)) {
      baseVersionLines.push(line);
    }
  }

  if (nearReadyLines.length > 0) {
    return {
      action: 'error',
      reason: `Phát hiện ${nearReadyLines.length} dòng gần khớp thông báo sẵn sàng phát hành nhưng sai định dạng.`,
    };
  }
  if (nearNoChangeLines.length > 0) {
    return {
      action: 'error',
      reason: `Phát hiện ${nearNoChangeLines.length} dòng gần khớp thông báo không có thay đổi nhưng sai định dạng.`,
    };
  }
  if (readyMatches.length > 0 && noChangeMatches.length > 0) {
    return {
      action: 'error',
      reason: 'Kết quả chạy thử mâu thuẫn: có cả dòng sẵn sàng phát hành lẫn dòng không có thay đổi.',
    };
  }
  if (noChangeMatches.length > 1) {
    return {
      action: 'error',
      reason: `Kết quả chạy thử bất thường: có ${noChangeMatches.length} dòng không có thay đổi.`,
    };
  }
  if (readyMatches.length > 1) {
    return {
      action: 'error',
      reason: `Kết quả chạy thử bất thường: có ${readyMatches.length} dòng sẵn sàng phát hành.`,
    };
  }

  if (noChangeMatches.length === 1) {
    if (planHashLines.length > 0) {
      return {
        action: 'error',
        reason: 'Kết quả chạy thử mâu thuẫn: có planHash bên cạnh thông báo không có thay đổi.',
      };
    }
    return { action: 'noop', reason: NO_CHANGES_LINE };
  }

  if (readyMatches.length === 1) {
    const [, newVersionRaw, baseVersionRaw, planHash] = readyMatches[0];
    if (!BASE_VERSION_RE.test(baseVersionRaw) || !PLAN_HASH_RE.test(planHash)) {
      return {
        action: 'error',
        reason: 'base_version hoặc plan_hash trong kết quả chạy thử không hợp lệ.',
      };
    }
    const baseVersion = Number(baseVersionRaw);
    const newVersion = Number(newVersionRaw);
    if (!Number.isSafeInteger(baseVersion) || !Number.isSafeInteger(newVersion) || newVersion !== baseVersion + 1) {
      return {
        action: 'error',
        reason: `Phiên bản mới (${newVersionRaw}) không bằng phiên bản gốc cộng 1 (${baseVersionRaw} + 1).`,
      };
    }
    for (const line of planHashLines) {
      if (line !== `planHash: ${planHash}`) {
        return {
          action: 'error',
          reason: 'Dòng planHash không khớp với dòng OK: chạy thử đạt.',
        };
      }
    }
    for (const line of baseVersionLines) {
      if (line !== `Phiên bản gốc: ${baseVersionRaw}`) {
        return {
          action: 'error',
          reason: 'Dòng Phiên bản gốc không khớp với dòng OK: chạy thử đạt.',
        };
      }
    }
    return {
      action: 'write',
      baseVersion: baseVersionRaw,
      newVersion: newVersionRaw,
      planHash,
      header: `kho-bai ghi ${baseVersionRaw} ${planHash}`,
    };
  }

  return {
    action: 'error',
    reason: 'Không nhận ra kết quả chạy thử (thu): thiếu dòng kết luận hợp lệ.',
  };
}

function defaultRunSsh(args, input, env) {
  const res = spawnSync('ssh', args, {
    input,
    encoding: 'utf8',
    shell: false,
    timeout: 10 * 60 * 1000,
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

function isSshOk(res) {
  return Boolean(res) && !res.error && !res.signal && res.status === 0;
}

function formatSshFailure(res) {
  if (!res) return 'không có phản hồi từ SSH';
  if (res.error) return `lỗi tiến trình SSH (${res.error.code || 'unknown'})`;
  if (res.signal) return `SSH bị dừng bởi tín hiệu ${res.signal}`;
  return `mã thoát ${String(res.status)}`;
}

export function runTuPhatKhoBai(env, deps = {}) {
  const runSsh = deps.runSsh ?? defaultRunSsh;
  const knownHostsPath = deps.knownHostsPath ?? DEFAULT_KNOWN_HOSTS;
  const log = deps.log ?? ((line) => console.log(line));
  const errLog = deps.errLog ?? ((line) => console.error(line));

  const sshKey = env.MAY_CHU_THU_SSH_KEY ?? '';
  if (!sshKey || sshKey.trim().length === 0) {
    const reason = 'Thiếu secret MAY_CHU_THU_SSH_KEY trong environment may-chu-thu.';
    errLog(`::error::${reason}`);
    writeOutput(env, { da_ghi: 'false' });
    return { code: 1, action: 'error', reason };
  }

  let knownHostsOk = false;
  try {
    knownHostsOk = statSync(knownHostsPath).size > 0;
  } catch {
    knownHostsOk = false;
  }
  if (!knownHostsOk) {
    const reason = `Thiếu hoặc rỗng tệp ${knownHostsPath}.`;
    errLog(`::error::${reason}`);
    writeOutput(env, { da_ghi: 'false' });
    return { code: 1, action: 'error', reason };
  }

  // Không truyền khóa bí mật vào môi trường tiến trình con.
  const childEnv = { ...env };
  delete childEnv.MAY_CHU_THU_SSH_KEY;

  const baseTemp = env.RUNNER_TEMP || tmpdir();
  const keyDir = mkdtempSync(join(baseTemp, 'phat-kho-bai-'));
  const keyFile = join(keyDir, 'may-chu-thu.key');
  const removeKeyDir = () => {
    try {
      rmSync(keyDir, { recursive: true, force: true });
    } catch {
      // Bỏ qua lỗi dọn tệp tạm khi thoát.
    }
  };
  const onSignal = () => {
    removeKeyDir();
    process.exit(1);
  };
  if (deps.installSignalHandlers !== false) {
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);
  }

  try {
    chmodSync(keyDir, 0o700);
    const keyContent = sshKey.endsWith('\n') ? sshKey : `${sshKey}\n`;
    writeFileSync(keyFile, keyContent, { mode: 0o600 });
    const sshArgs = buildSshArgs(keyFile, knownHostsPath);

    log('==> Gửi lệnh chạy thử: kho-bai thu');
    const thuRes = runSsh(sshArgs, 'kho-bai thu\n', childEnv);
    if (thuRes?.stdout) log(thuRes.stdout);
    if (thuRes?.stderr) errLog(thuRes.stderr);
    appendSummary(env, formatRunSummary('Tự phát kho bài — chạy thử (thu)', thuRes ?? {}));

    if (!isSshOk(thuRes)) {
      const reason = `Bước chạy thử (thu) thất bại (${formatSshFailure(thuRes)}); dừng và không ghi.`;
      errLog(`::error::${reason}`);
      appendSummary(env, `> **Dừng:** ${reason}`);
      writeOutput(env, { da_ghi: 'false' });
      return { code: 1, action: 'error', reason };
    }

    const parsed = parseThuOutput(thuRes.stdout);
    if (parsed.action === 'noop') {
      log(`OK: ${parsed.reason} Dừng mà không ghi.`);
      appendSummary(env, `**Kết luận:** ${parsed.reason} Không gửi lệnh ghi.`);
      writeOutput(env, { da_ghi: 'false' });
      return { code: 0, action: 'noop', reason: parsed.reason };
    }

    if (parsed.action !== 'write') {
      const reason = `${parsed.reason} Dừng và không ghi.`;
      errLog(`::error::${reason}`);
      appendSummary(env, `> **Dừng:** ${reason}`);
      writeOutput(env, { da_ghi: 'false' });
      return { code: 1, action: 'error', reason };
    }

    if (!BASE_VERSION_RE.test(parsed.baseVersion) || !PLAN_HASH_RE.test(parsed.planHash)) {
      const reason = 'Tham số ghi suy ra từ kết quả chạy thử không hợp lệ; dừng và không ghi.';
      errLog(`::error::${reason}`);
      writeOutput(env, { da_ghi: 'false' });
      return { code: 1, action: 'error', reason };
    }

    const writeHeader = `kho-bai ghi ${parsed.baseVersion} ${parsed.planHash}`;
    log(`==> Gửi lệnh ghi thật: ${writeHeader}`);
    const ghiRes = runSsh(sshArgs, `${writeHeader}\n`, childEnv);
    if (ghiRes?.stdout) log(ghiRes.stdout);
    if (ghiRes?.stderr) errLog(ghiRes.stderr);
    appendSummary(env, formatRunSummary(`Tự phát kho bài — ghi thật (${writeHeader})`, ghiRes ?? {}));

    if (!isSshOk(ghiRes)) {
      const reason = `Bước ghi thật (${writeHeader}) thất bại (${formatSshFailure(ghiRes)}).`;
      errLog(`::error::${reason}`);
      appendSummary(env, `> **Lỗi:** ${reason}`);
      writeOutput(env, { da_ghi: 'false' });
      return { code: 1, action: 'error', reason, baseVersion: parsed.baseVersion, planHash: parsed.planHash };
    }

    log(`OK: đã phát hành kho bài từ bản ${parsed.baseVersion} lên bản ${parsed.newVersion} (planHash ${parsed.planHash}).`);
    writeOutput(env, {
      da_ghi: 'true',
      base_version: parsed.baseVersion,
    });
    return {
      code: 0,
      action: 'write',
      baseVersion: parsed.baseVersion,
      newVersion: parsed.newVersion,
      planHash: parsed.planHash,
    };
  } finally {
    if (deps.installSignalHandlers !== false) {
      process.removeListener('SIGINT', onSignal);
      process.removeListener('SIGTERM', onSignal);
    }
    removeKeyDir();
  }
}

function main() {
  const envCopy = { ...process.env };
  delete process.env.MAY_CHU_THU_SSH_KEY;
  const result = runTuPhatKhoBai(envCopy);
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
