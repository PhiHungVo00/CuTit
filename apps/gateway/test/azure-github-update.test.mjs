import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const read = (rel) => readFileSync(join(repoRoot, rel), 'utf8');
const stripComments = (text) => text.split(/\r?\n/).filter((line) => !/^\s*#/.test(line)).join('\n');

const capScript = join(repoRoot, 'deploy/azure/cap-nhat-tu-github.sh');
const updateScript = join(repoRoot, 'deploy/azure/update.sh');
const checkerScript = join(repoRoot, 'deploy/azure/kiem-goi.py');
const xetScript = join(repoRoot, 'deploy/azure/xet-trien-khai.sh');
const linux = { skip: process.platform !== 'linux' };

function findPython() {
  for (const cmd of process.platform === 'win32' ? ['python3', 'python'] : ['python3']) {
    const r = spawnSync(cmd, ['-I', '-c', 'import tarfile'], { stdio: 'ignore' });
    if (r.status === 0) return cmd;
  }
  return null;
}

const pythonBin = findPython();
const hasPython = { skip: !pythonBin };

function buildAttackADirSlash(pyCmd, outPath, version) {
  execFileSync(
    pyCmd,
    [
      '-I',
      '-c',
      `
import io, sys, tarfile
out_path, version = sys.argv[1], sys.argv[2]

inner = io.BytesIO()
with tarfile.open(fileobj=inner, mode='w', format=tarfile.GNU_FORMAT) as tf_in:
    for name, data in [('hidden.txt', b'pwned'), ('apps/gateway/hidden.txt', b'pwned')]:
        info = tarfile.TarInfo(name)
        info.type = tarfile.REGTYPE
        info.mode = 0o644
        info.size = len(data)
        tf_in.addfile(info, io.BytesIO(data))
    sym = tarfile.TarInfo('.release.sha256')
    sym.type = tarfile.SYMTYPE
    sym.mode = 0o777
    sym.linkname = '../apps/gateway/dist/index.js'
    tf_in.addfile(sym)
inner_bytes = inner.getvalue()

with tarfile.open(out_path, mode='w:gz', format=tarfile.GNU_FORMAT) as tf:
    root_dir = tarfile.TarInfo('.')
    root_dir.type = tarfile.DIRTYPE
    root_dir.mode = 0o755
    tf.addfile(root_dir)

    for name, text in [
        ('./apps/gateway/dist/index.js', version),
        ('./apps/gateway/dist/config.js', 'export function loadConfig() { return {}; }\\n'),
    ]:
        data = text.encode('utf-8')
        info = tarfile.TarInfo(name)
        info.type = tarfile.REGTYPE
        info.mode = 0o644
        info.size = len(data)
        tf.addfile(info, io.BytesIO(data))

    # Tấn công (a): mục thường có tên kết thúc bằng '/' chứa tar header bên trong dữ liệu.
    sneaky = tarfile.TarInfo('d/')
    sneaky.type = tarfile.REGTYPE
    sneaky.mode = 0o755
    sneaky.size = len(inner_bytes)
    tf.addfile(sneaky, io.BytesIO(inner_bytes))
`,
      outPath,
      version,
    ],
    { stdio: 'pipe' }
  );
  return readFileSync(outPath);
}

function buildAttackBBadChecksum(pyCmd, outPath, version) {
  execFileSync(
    pyCmd,
    [
      '-I',
      '-c',
      `
import gzip, io, sys, tarfile
out_path, version = sys.argv[1], sys.argv[2]

def strip_eof_zeros(raw):
    end = len(raw)
    while end >= 512 and raw[end - 512:end] == b'\\x00' * 512:
        end -= 512
    return raw[:end]

valid_buf = io.BytesIO()
with tarfile.open(fileobj=valid_buf, mode='w', format=tarfile.GNU_FORMAT) as tf:
    root_dir = tarfile.TarInfo('.')
    root_dir.type = tarfile.DIRTYPE
    root_dir.mode = 0o755
    tf.addfile(root_dir)

    for name, text in [
        ('./apps/gateway/dist/index.js', version),
        ('./apps/gateway/dist/config.js', 'export function loadConfig() { return {}; }\\n'),
    ]:
        data = text.encode('utf-8')
        info = tarfile.TarInfo(name)
        info.type = tarfile.REGTYPE
        info.mode = 0o644
        info.size = len(data)
        tf.addfile(info, io.BytesIO(data))

# Tấn công (b): một khối header sai checksum sau các mục hợp lệ, theo sau là mục ẩn.
bad_info = tarfile.TarInfo('bad-checksum-block')
bad_hdr = bytearray(bad_info.tobuf(tarfile.GNU_FORMAT))
bad_hdr[148:156] = b'999999\\x00 '

hidden_buf = io.BytesIO()
with tarfile.open(fileobj=hidden_buf, mode='w', format=tarfile.GNU_FORMAT) as tf:
    data = b'pwned'
    f_info = tarfile.TarInfo('apps/gateway/hidden.txt')
    f_info.type = tarfile.REGTYPE
    f_info.mode = 0o644
    f_info.size = len(data)
    tf.addfile(f_info, io.BytesIO(data))

    sym = tarfile.TarInfo('.release.sha256')
    sym.type = tarfile.SYMTYPE
    sym.mode = 0o777
    sym.linkname = 'apps/gateway/dist/index.js'
    tf.addfile(sym)

payload = strip_eof_zeros(valid_buf.getvalue()) + bytes(bad_hdr) + hidden_buf.getvalue()
with open(out_path, 'wb') as out:
    out.write(gzip.compress(payload))
`,
      outPath,
      version,
    ],
    { stdio: 'pipe' }
  );
  return readFileSync(outPath);
}

function inspectCleanArchive(pyCmd, archivePath) {
  const out = execFileSync(
    pyCmd,
    [
      '-I',
      '-c',
      `
import json, sys, tarfile
with tarfile.open(sys.argv[1], mode='r:gz') as tf:
    members = []
    for m in tf.getmembers():
        members.append({
            'name': m.name,
            'type': m.type.decode('ascii', errors='replace'),
            'mode': m.mode,
            'uid': m.uid,
            'gid': m.gid,
            'uname': m.uname,
            'gname': m.gname,
            'mtime': m.mtime,
            'linkname': m.linkname,
            'pax': dict(m.pax_headers),
            'isreg': m.isreg(),
            'isdir': m.isdir(),
            'issym': m.issym(),
        })
    print(json.dumps({'global_pax': dict(tf.pax_headers), 'members': members}))
`,
      archivePath,
    ],
    { encoding: 'utf8' }
  );
  return JSON.parse(out);
}

test('workflow cap-nhat-may-chu-thu.yml: tự chạy sau CI xanh hoặc bấm tay trên main, chốt guard workflow_run, environment/secret chỉ ở job triển khai, ghim SHA', () => {
  const raw = read('.github/workflows/cap-nhat-may-chu-thu.yml');
  const yml = stripComments(raw);

  // Trigger gồm workflow_dispatch và workflow_run cho CI trên main
  const onMatch = yml.match(/^on:\r?\n([\s\S]*?)^permissions:/m);
  assert.ok(onMatch, 'thiếu khối on:');
  assert.match(onMatch[1], /\bworkflow_dispatch:/);
  assert.match(onMatch[1], /\bworkflow_run:/);
  assert.match(onMatch[1], /workflows:\s*\[CI\]/);
  assert.match(onMatch[1], /types:\s*\[completed\]/);
  assert.match(onMatch[1], /branches:\s*\[main\]/);
  assert.doesNotMatch(onMatch[1], /\b(push|pull_request|schedule)\s*:/);

  // Quyền gốc chỉ đọc; không có quyền ghi ở bất kỳ khối permissions nào
  assert.match(yml, /^permissions:\r?\n\s+contents:\s*read\b/m);
  const permBlocks = [...yml.matchAll(/^([ \t]*)permissions:\r?\n([\s\S]*?)(?=\r?\n\1\S|\r?\n\S|$)/gm)];
  assert.ok(permBlocks.length >= 2, 'thiếu khối permissions ở workflow hoặc job xet');
  for (const m of permBlocks) {
    assert.doesNotMatch(m[2], /\bwrite\b/, 'phát hiện quyền write trong khối permissions');
  }

  // concurrency KHÔNG đặt ở cấp workflow (để lượt CI đỏ/bỏ qua không hủy deploy đang chờ)
  const headerPart = yml.split(/^jobs:\r?\n/m)[0];
  assert.doesNotMatch(headerPart, /^concurrency:/m);

  // Tách 4 job theo tiêu đề cấp 2 dưới jobs:
  const jobsPart = yml.split(/^jobs:\r?\n/m)[1];
  assert.ok(jobsPart, 'thiếu khối jobs:');
  const jobXet = jobsPart.match(/^  xet:\r?\n([\s\S]*?)^  dong-goi:/m)?.[1];
  const jobDongGoi = jobsPart.match(/^  dong-goi:\r?\n([\s\S]*?)^  trien-khai:/m)?.[1];
  const jobTrienKhai = jobsPart.match(/^  trien-khai:\r?\n([\s\S]*?)^  kiem:/m)?.[1];
  const jobKiem = jobsPart.match(/^  kiem:\r?\n([\s\S]*)/m)?.[1];
  assert.ok(jobXet && jobDongGoi && jobTrienKhai && jobKiem, 'thiếu một trong 4 job xet / dong-goi / trien-khai / kiem');

  for (const [name, body] of [['xet', jobXet], ['dong-goi', jobDongGoi], ['trien-khai', jobTrienKhai], ['kiem', jobKiem]]) {
    assert.match(body, /github\.ref == 'refs\/heads\/main'/, `job ${name} thiếu điều kiện nhánh main`);
  }

  // Đủ 4 guard của workflow_run + nhánh dispatch ở job xet
  for (const guard of [
    "github.event_name == 'workflow_dispatch'",
    "github.event.workflow_run.conclusion == 'success'",
    "github.event.workflow_run.event == 'push'",
    "github.event.workflow_run.head_branch == 'main'",
    'github.event.workflow_run.head_repository.full_name == github.repository',
  ]) {
    assert.ok(jobXet.includes(guard), `job xet thiếu điều kiện: ${guard}`);
  }
  assert.match(jobXet, /permissions:\r?\n\s+contents:\s*read\r?\n\s+deployments:\s*read\b/);
  assert.match(jobXet, /fetch-depth:\s*0\b/);
  assert.ok(jobXet.includes('deploy/azure/xet-trien-khai.sh'));
  assert.doesNotMatch(jobXet, /run:[^\n]*\$\{\{/);
  assert.match(jobXet, /EVENT_NAME:\s*\$\{\{\s*github\.event_name\s*\}\}/);
  assert.match(jobXet, /HEAD_SHA:\s*\$\{\{\s*github\.event\.workflow_run\.head_sha\s*\}\}/);
  assert.match(jobXet, /GH_TOKEN:\s*\$\{\{\s*github\.token\s*\}\}/);

  // Chuỗi phụ thuộc và điều kiện bỏ qua sạch
  assert.match(jobDongGoi, /needs:\s*xet\b/);
  assert.ok(jobDongGoi.includes("needs.xet.outputs.chay == 'true'"));
  assert.match(jobTrienKhai, /needs:\s*dong-goi\b/);
  assert.ok(jobTrienKhai.includes("needs.dong-goi.result == 'success'"));
  assert.match(jobKiem, /needs:\s*trien-khai\b/);
  assert.ok(jobKiem.includes("needs.trien-khai.result == 'success'"));
  assert.doesNotMatch(jobKiem, /continue-on-error:\s*true/);

  // concurrency đặt ở job trien-khai và không hủy lượt đang chạy
  assert.doesNotMatch(jobXet, /\bconcurrency:/);
  assert.doesNotMatch(jobDongGoi, /\bconcurrency:/);
  assert.doesNotMatch(jobKiem, /\bconcurrency:/);
  assert.match(jobTrienKhai, /concurrency:\r?\n\s+group:\s*cap-nhat-may-chu-thu\r?\n\s+cancel-in-progress:\s*false\b/);

  // environment và secrets chỉ nằm trong job trien-khai
  assert.doesNotMatch(jobXet, /\benvironment:/);
  assert.doesNotMatch(jobXet, /\bsecrets\./);
  assert.doesNotMatch(jobDongGoi, /\benvironment:/);
  assert.doesNotMatch(jobDongGoi, /\bsecrets\./);
  assert.doesNotMatch(jobKiem, /\benvironment:/);
  assert.doesNotMatch(jobKiem, /\bsecrets\./);
  assert.match(jobTrienKhai, /\benvironment:\s*may-chu-thu\b/);
  const secretRefs = [...yml.matchAll(/\bsecrets\.([A-Za-z0-9_]+)/g)].map((m) => m[1]);
  assert.deepEqual(secretRefs, ['MAY_CHU_THU_SSH_KEY']);

  // Mọi uses: phải ghim SHA 40 ký tự hex
  const usesList = [...yml.matchAll(/uses:\s*([^\s]+)/g)].map((m) => m[1]);
  assert.ok(usesList.length >= 5, 'thiếu bước uses:');
  for (const ref of usesList) {
    assert.match(ref, /@[0-9a-f]{40}$/, `action chưa ghim SHA: ${ref}`);
  }

  // cloudflared SHA-256 phải có đúng 64 ký tự hex
  assert.match(jobTrienKhai, /CLOUDFLARED_SHA256:\s*'[0-9a-f]{64}'/);
  assert.match(jobTrienKhai, /timeout-minutes:\s*30\b/);

  // Các cờ SSH bắt buộc và cấm gỡ lỗi lộ khóa
  for (const flag of [
    '-o StrictHostKeyChecking=yes',
    '-o UserKnownHostsFile=deploy/azure/known_hosts',
    '-o GlobalKnownHostsFile=/dev/null',
    '-o HostKeyAlias=becutit-thu',
    '-o IdentitiesOnly=yes',
    '-o BatchMode=yes',
    '-o ProxyCommand="cloudflared access ssh --hostname %h"',
    '-o ServerAliveInterval=15',
    'becutit-deploy@ssh.becutit.me',
  ]) {
    assert.ok(jobTrienKhai.includes(flag), `thiếu tùy chọn SSH: ${flag}`);
  }
  assert.doesNotMatch(jobTrienKhai, /\bssh\s+-v/);
  assert.doesNotMatch(jobTrienKhai, /\bset\s+-x\b/);
});

test('xet-trien-khai.sh: danh sách đường dẫn bao phủ mọi gói @vietlearning/* phụ thuộc bắc cầu của apps/gateway', () => {
  const script = read('deploy/azure/xet-trien-khai.sh');
  const match = script.match(/DIFF_PATHS=\(([\s\S]*?)\)/);
  assert.ok(match, 'thiếu mảng DIFF_PATHS trong xet-trien-khai.sh');
  const listedPaths = match[1]
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter(Boolean);
  const pathSet = new Set(listedPaths);

  for (const rel of listedPaths) {
    assert.ok(existsSync(join(repoRoot, rel)), `đường dẫn không tồn tại trong repo: ${rel}`);
  }

  const workspaceMap = new Map();
  for (const group of ['apps', 'packages']) {
    const groupDir = join(repoRoot, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir)) {
      const pkgFile = join(groupDir, entry, 'package.json');
      if (!existsSync(pkgFile)) continue;
      const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
      if (typeof pkg.name === 'string' && pkg.name.startsWith('@vietlearning/')) {
        workspaceMap.set(pkg.name, `${group}/${entry}`);
      }
    }
  }

  const visited = new Set();
  const queue = ['apps/gateway'];
  while (queue.length > 0) {
    const rel = queue.shift();
    if (visited.has(rel)) continue;
    visited.add(rel);
    assert.ok(pathSet.has(rel), `DIFF_PATHS thiếu gói phụ thuộc bắc cầu của apps/gateway: ${rel}`);
    const pkg = JSON.parse(readFileSync(join(repoRoot, rel, 'package.json'), 'utf8'));
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
      const deps = pkg[field] ?? {};
      for (const name of Object.keys(deps)) {
        if (!name.startsWith('@vietlearning/')) continue;
        const target = workspaceMap.get(name);
        assert.ok(target, `không tìm thấy workspace cho ${name} (được ${rel} khai báo)`);
        if (!visited.has(target)) queue.push(target);
      }
    }
  }

  for (const extra of ['pnpm-lock.yaml', 'pnpm-workspace.yaml', 'package.json', 'turbo.json', 'tsconfig.base.json', 'deploy/azure']) {
    assert.ok(pathSet.has(extra), `DIFF_PATHS thiếu đường dẫn: ${extra}`);
  }
});

test('workflow dong-goi-gateway.yml: đã bỏ ghép PR 119 và mở rộng paths pull_request', () => {
  const yml = read('.github/workflows/dong-goi-gateway.yml');
  assert.doesNotMatch(yml, /PR_119/);
  assert.doesNotMatch(yml, /merge-tree/);
  assert.doesNotMatch(yml, /src-dong-goi/);
  assert.ok(yml.includes('apps/gateway/scripts/pack-release.mjs'));
  assert.ok(yml.includes('deploy/azure/**'));
  assert.ok(yml.includes('sha256sum -c'));
  assert.ok(yml.includes('dist/index'));
  assert.ok(yml.includes('drizzle/'));
  assert.ok(yml.includes('python3 -I deploy/azure/kiem-goi.py "out/gateway-${TAG}.tar.gz" /nonexistent'));
});

test('cấu hình forced command, sudoers, known_hosts và update.sh', () => {
  const caiKhoa = stripComments(read('deploy/azure/cai-khoa-github.sh'));
  assert.ok(caiKhoa.includes('restrict,command="sudo -n /opt/becutit/cap-nhat-tu-github.sh"'));
  assert.ok(caiKhoa.includes('becutit-deploy ALL=(root) NOPASSWD: /opt/becutit/cap-nhat-tu-github.sh ""'));
  assert.ok(caiKhoa.includes('visudo -cf'));
  assert.ok(caiKhoa.includes("-p '*'"));
  assert.ok(caiKhoa.includes('0440'));
  assert.ok(caiKhoa.includes('CHECKER_DST="/opt/becutit/kiem-goi.py"'));
  assert.ok(caiKhoa.includes('install -m 0644 -o root -g root "$CHECKER_SRC" "$CHECKER_DST"'));
  assert.ok(caiKhoa.includes('sudo rm -f $SUDOERS_DST $SCRIPT_DST $CHECKER_DST'));
  assert.doesNotMatch(caiKhoa, /sshd_config|\/etc\/ssh\//);

  const knownHosts = read('deploy/azure/known_hosts').trimEnd().split(/\r?\n/);
  assert.equal(knownHosts.length, 1);
  assert.equal(
    knownHosts[0],
    'becutit-thu ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIH3rHtSyNwnlxsSX4P9SXXCTkFGXXYA+BJpOUEyU/kgf'
  );

  const update = read('deploy/azure/update.sh');
  assert.ok(update.includes('tar --no-same-owner --no-same-permissions -xzf'));
  const rmShaIdx = update.indexOf('rm -f "$TMP/stage/.release.sha256"');
  const cpShaIdx = update.indexOf('cp "$TMP/$F.sha256" "$TMP/stage/.release.sha256"');
  assert.ok(rmShaIdx !== -1 && cpShaIdx !== -1 && rmShaIdx < cpShaIdx, 'update.sh phải xóa .release.sha256 trước khi cp');

  const cap = stripComments(read('deploy/azure/cap-nhat-tu-github.sh'));
  assert.ok(cap.includes('set -euo pipefail'));
  assert.ok(cap.includes('umask 022'));
  assert.ok(cap.includes('unset SSH_ORIGINAL_COMMAND'));
  assert.ok(cap.includes('flock -n'));
  assert.ok(cap.includes("'[p]hat-hanh-|[u]pdate.sh'"));
  assert.ok(cap.includes('>/dev/null 2>&1'));
  assert.ok(cap.includes('CHECKER="${BECUTIT_CHECKER:-$(dirname "${BASH_SOURCE[0]}")/kiem-goi.py}"'));
  assert.ok(cap.includes('CLEAN_PKG="$TMP/clean-${PKG_NAME}"'));
  assert.ok(cap.includes('python3 -I "$CHECKER" "$PKG" "$ROOT/current/apps/gateway/drizzle" "$CLEAN_PKG"'));
  assert.ok(cap.includes('mv -f "$CLEAN_PKG" "$PKG"'));
  assert.ok(cap.includes('sha256sum "$PKG_NAME" > "$PKG_NAME.sha256"'));
  assert.ok(cap.includes("trap '' PIPE HUP"));
  assert.ok(cap.includes('UPDATE_LOG="$TMP/update.log"'));
  assert.ok(cap.includes('cat "$UPDATE_LOG" || true'));
  const systemdRunCall = cap.match(/"\$SYSTEMD_RUN_BIN"[\s\S]*?"\$NODE_BIN"/)?.[0] ?? '';
  for (const prop of [
    '-p ProtectSystem=strict',
    '-p ProtectHome=true',
    '-p PrivateTmp=true',
    '-p NoNewPrivileges=true',
  ]) {
    assert.ok(systemdRunCall.includes(prop), `thiếu thuộc tính cô lập systemd-run: ${prop}`);
  }
});

function fixture(t) {
  const tmp = mkdtempSync(join(tmpdir(), 'azure-gh-update-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));

  const root = join(tmp, 'opt');
  const releases = join(root, 'releases');
  const current = join(root, 'current');
  const binDir = join(tmp, 'bin');
  const logFile = join(tmp, 'calls.log');
  mkdirSync(releases, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  writeFileSync(logFile, '');

  const envFile = join(tmp, 'gateway.env');
  writeFileSync(envFile, 'NODE_ENV=production\nSENTRY_RELEASE=00000000\n', { mode: 0o600 });

  const healthFile = join(tmp, 'health');
  writeFileSync(healthFile, 'healthy');

  const pgrepStub = join(binDir, 'pgrep');
  writeFileSync(pgrepStub, '#!/usr/bin/env bash\nexit "${STUB_PGREP_EXIT:-1}"\n', { mode: 0o755 });

  const systemctlStub = join(binDir, 'systemctl');
  writeFileSync(
    systemctlStub,
    `#!/usr/bin/env bash
printf 'systemctl %s\\n' "$*" >> "${logFile}"
if [ "\${1:-}" = "start" ] && [ "\${STUB_BACKUP_FAIL:-0}" = "1" ]; then
  exit 1
fi
exit 0
`,
    { mode: 0o755 }
  );

  const systemdRunStub = join(binDir, 'systemd-run');
  writeFileSync(
    systemdRunStub,
    `#!/usr/bin/env bash
printf 'systemd-run %s\\n' "$*" >> "${logFile}"
if [ "\${STUB_CONFIG_FAIL:-0}" = "1" ]; then
  echo "SECRET_VALUE_MUST_NOT_LEAK" >&2
  exit 1
fi
exit 0
`,
    { mode: 0o755 }
  );

  const fakeUpdateFail = join(binDir, 'update-fail.sh');
  writeFileSync(
    fakeUpdateFail,
    `#!/usr/bin/env bash
printf 'update %s\\n' "$*" >> "${logFile}"
exit 1
`,
    { mode: 0o755 }
  );

  function buildTar(entries) {
    const tarPath = join(tmp, `pkg-${Math.random().toString(16).slice(2)}.tar.gz`);
    const specPath = `${tarPath}.json`;
    writeFileSync(specPath, JSON.stringify(entries));
    execFileSync(
      'python3',
      [
        '-c',
        `
import io, json, sys, tarfile
spec = json.load(open(sys.argv[1], 'r', encoding='utf-8'))
with tarfile.open(sys.argv[2], 'w:gz') as tf:
    for item in spec:
        info = tarfile.TarInfo(item['name'])
        kind = item.get('type', 'file')
        info.mode = item.get('mode', 0o755 if kind == 'dir' else 0o644)
        if kind == 'dir':
            info.type = tarfile.DIRTYPE
            tf.addfile(info)
        elif kind == 'sym':
            info.type = tarfile.SYMTYPE
            info.linkname = item['linkname']
            tf.addfile(info)
        else:
            data = item.get('content', '').encode('utf-8')
            info.size = len(data)
            tf.addfile(info, io.BytesIO(data))
`,
        specPath,
        tarPath,
      ],
      { stdio: 'pipe' }
    );
    return readFileSync(tarPath);
  }

  function goodEntries(version, migrations = []) {
    return [
      { name: '.', type: 'dir', mode: 0o755 },
      { name: './apps/gateway/dist/index.js', content: version },
      { name: './apps/gateway/dist/config.js', content: 'export function loadConfig() { return {}; }\n' },
      ...migrations.map((m) => ({ name: `./apps/gateway/drizzle/${m}`, content: '-- sql\n' })),
    ];
  }

  function runRaw({ tag, buf, badSha = false, extraEnv = {}, args = [] }) {
    const sha = badSha ? '0'.repeat(64) : createHash('sha256').update(buf).digest('hex');
    const header = Buffer.from(`${tag} ${sha} ${buf.length}\n`, 'utf8');
    return spawnSync('bash', [capScript, ...args], {
      input: Buffer.concat([header, buf]),
      encoding: 'utf8',
      timeout: 15_000,
      env: {
        PATH: process.env.PATH,
        HOME: tmp,
        BECUTIT_ROOT: root,
        BECUTIT_ENV_FILE: envFile,
        BECUTIT_UPDATE_SCRIPT: updateScript,
        BECUTIT_SKIP_SYSTEMCTL: '1',
        BECUTIT_HEALTH_URL: `file://${healthFile}`,
        BECUTIT_HEALTH_WAIT_SEC: '1',
        BECUTIT_PGREP_BIN: pgrepStub,
        BECUTIT_SYSTEMCTL_BIN: systemctlStub,
        BECUTIT_SYSTEMD_RUN_BIN: systemdRunStub,
        ...extraEnv,
      },
    });
  }

  function run({ tag, entries, badSha = false, extraEnv = {}, args = [] }) {
    return runRaw({ tag, buf: buildTar(entries), badSha, extraEnv, args });
  }

  return {
    tmp,
    root,
    current,
    envFile,
    logFile,
    fakeUpdateFail,
    goodEntries,
    run,
    runRaw,
    version: () => readFileSync(join(current, 'apps/gateway/dist/index.js'), 'utf8'),
    calls: () => readFileSync(logFile, 'utf8'),
    envText: () => readFileSync(envFile, 'utf8'),
  };
}

test('cap-nhat-tu-github.sh: cài gói hợp lệ, in migration, sao lưu và cập nhật SENTRY_RELEASE', linux, (t) => {
  const f = fixture(t);

  const r1 = f.run({
    tag: 'thu-gh-1.1-11111111',
    entries: f.goodEntries('v1', ['0001_init.sql', '0002_old.sql']),
  });
  assert.equal(r1.status, 0, r1.stderr || r1.stdout);
  assert.equal(f.version(), 'v1');
  assert.match(f.envText(), /^SENTRY_RELEASE=11111111$/m);
  const backups = readdirSync(f.tmp).filter((n) => n.startsWith('gateway.env.truoc-thu-gh-1.1-11111111-'));
  assert.equal(backups.length, 1);
  assert.match(readFileSync(join(f.tmp, backups[0]), 'utf8'), /^SENTRY_RELEASE=00000000$/m);
  assert.match(f.calls(), /systemd-run .*User=becutit/);
  assert.match(f.calls(), /systemctl start becutit-backup\.service/);
  assert.ok(r1.stdout.includes('0001_init.sql'));
  assert.ok(r1.stdout.includes('KHÔNG hoàn tác cơ sở dữ liệu'));

  const r2 = f.run({
    tag: 'thu-gh-2.1-22222222',
    entries: f.goodEntries('v2', ['0001_init.sql', '0003_new.sql']),
  });
  assert.equal(r2.status, 0, r2.stderr || r2.stdout);
  assert.equal(f.version(), 'v2');
  assert.ok(r2.stdout.includes('0003_new.sql'));
  assert.ok(r2.stdout.includes('CẢNH BÁO'));
  assert.ok(r2.stdout.includes('0002_old.sql'));
});

test('cap-nhat-tu-github.sh: từ chối sai SHA, sai tag, setuid, symlink thoát gốc, đường dẫn .. và mục dưới symlink', linux, (t) => {
  const f = fixture(t);
  const ok = f.run({ tag: 'thu-gh-1.1-11111111', entries: f.goodEntries('v1') });
  assert.equal(ok.status, 0, ok.stderr);
  const original = realpathSync(f.current);

  const cases = [
    { name: 'sai sha', opts: { tag: 'thu-gh-2.1-22222222', entries: f.goodEntries('v2'), badSha: true }, msg: /SHA-256/ },
    { name: 'sai tag', opts: { tag: 'bad-tag', entries: f.goodEntries('v2') }, msg: /tiêu đề không hợp lệ/ },
    { name: 'tag chữ hoa', opts: { tag: 'thu-gh-2.1-AAAAAAAA', entries: f.goodEntries('v2') }, msg: /tiêu đề không hợp lệ/ },
    { name: 'tag chứa ..', opts: { tag: '../evil', entries: f.goodEntries('v2') }, msg: /tiêu đề không hợp lệ/ },
    {
      name: 'setuid',
      opts: {
        tag: 'thu-gh-2.1-22222222',
        entries: [...f.goodEntries('v2'), { name: './apps/gateway/suid-bin', content: 'x', mode: 0o4755 }],
      },
      msg: /bit quyền đặc biệt/,
    },
    {
      name: 'symlink thoát gốc',
      opts: {
        tag: 'thu-gh-2.1-22222222',
        entries: [...f.goodEntries('v2'), { name: './apps/gateway/escape', type: 'sym', linkname: '../../../etc/passwd' }],
      },
      msg: /symlink trỏ ra ngoài/,
    },
    {
      name: 'chuỗi symlink thoát gốc',
      opts: {
        tag: 'thu-gh-2.1-22222222',
        entries: [
          ...f.goodEntries('v2'),
          { name: './d/x', type: 'sym', linkname: '..' },
          { name: './d/y', type: 'sym', linkname: 'x/..' },
        ],
      },
      msg: /symlink trỏ ra ngoài/,
    },
    {
      name: 'chuỗi symlink thoát gốc đảo thứ tự trong tar',
      opts: {
        tag: 'thu-gh-2.1-22222222',
        entries: [
          ...f.goodEntries('v2'),
          { name: './d/y', type: 'sym', linkname: 'x/..' },
          { name: './d/x', type: 'sym', linkname: '..' },
        ],
      },
      msg: /symlink trỏ ra ngoài/,
    },
    {
      name: 'vòng lặp symlink quá 40 bước',
      opts: {
        tag: 'thu-gh-2.1-22222222',
        entries: [
          ...f.goodEntries('v2'),
          { name: './d/a', type: 'sym', linkname: 'b' },
          { name: './d/b', type: 'sym', linkname: 'a' },
        ],
      },
      msg: /40 bước/,
    },
    {
      name: 'tệp dành riêng .release.sha256',
      opts: {
        tag: 'thu-gh-2.1-22222222',
        entries: [...f.goodEntries('v2'), { name: './.release.sha256', content: 'fake' }],
      },
      msg: /\.release\.sha256/,
    },
    {
      name: 'symlink dành riêng .release.sha256',
      opts: {
        tag: 'thu-gh-2.1-22222222',
        entries: [...f.goodEntries('v2'), { name: '.release.sha256', type: 'sym', linkname: 'apps/gateway/dist/index.js' }],
      },
      msg: /\.release\.sha256/,
    },
    {
      name: 'đường dẫn ..',
      opts: {
        tag: 'thu-gh-2.1-22222222',
        entries: [...f.goodEntries('v2'), { name: './apps/../evil.txt', content: 'x' }],
      },
      msg: /'\.\.'/,
    },
    {
      name: 'mục nằm dưới symlink',
      opts: {
        tag: 'thu-gh-2.1-22222222',
        entries: [
          ...f.goodEntries('v2'),
          { name: './apps/gateway/sym', type: 'sym', linkname: './dist' },
          { name: './apps/gateway/sym/evil.js', content: 'x' },
        ],
      },
      msg: /dưới một symlink/,
    },
  ];

  for (const c of cases) {
    const res = f.run(c.opts);
    assert.notEqual(res.status, 0, `${c.name}: phải bị từ chối`);
    assert.match(res.stderr, c.msg, `${c.name}: sai thông báo lỗi`);
    assert.equal(realpathSync(f.current), original, `${c.name}: không được chạm current`);
    assert.equal(f.version(), 'v1');
  }
});

test('cap-nhat-tu-github.sh: ẩn chi tiết lỗi cấu hình, chặn tham số, chặn khi đang chạy và khôi phục gateway.env khi update hỏng', linux, (t) => {
  const f = fixture(t);
  const ok = f.run({ tag: 'thu-gh-1.1-11111111', entries: f.goodEntries('v1') });
  assert.equal(ok.status, 0, ok.stderr);

  const withArgs = f.run({ tag: 'thu-gh-2.1-22222222', entries: f.goodEntries('v2'), args: ['extra'] });
  assert.equal(withArgs.status, 2);

  const busy = f.run({ tag: 'thu-gh-2.1-22222222', entries: f.goodEntries('v2'), extraEnv: { STUB_PGREP_EXIT: '0' } });
  assert.notEqual(busy.status, 0);
  assert.equal(f.version(), 'v1');

  const cfgFail = f.run({ tag: 'thu-gh-2.1-22222222', entries: f.goodEntries('v2'), extraEnv: { STUB_CONFIG_FAIL: '1' } });
  assert.notEqual(cfgFail.status, 0);
  assert.equal(`${cfgFail.stdout}${cfgFail.stderr}`.includes('SECRET_VALUE_MUST_NOT_LEAK'), false);
  assert.equal(f.version(), 'v1');

  const updFail = f.run({
    tag: 'thu-gh-3.1-33333333',
    entries: f.goodEntries('v3'),
    extraEnv: { BECUTIT_UPDATE_SCRIPT: f.fakeUpdateFail },
  });
  assert.notEqual(updFail.status, 0);
  assert.match(f.envText(), /^SENTRY_RELEASE=11111111$/m);
  assert.match(f.calls(), /systemctl restart becutit-gateway/);
  assert.equal(f.version(), 'v1');
});

function assertCleanMetadata(info) {
  assert.deepEqual(info.global_pax, {}, 'không được còn global pax header');
  for (const m of info.members) {
    assert.ok(['0', '5', '2'].includes(m.type), `loại mục không hợp lệ: ${m.name} (${m.type})`);
    assert.equal(m.uid, 0, `uid phải là 0: ${m.name}`);
    assert.equal(m.gid, 0, `gid phải là 0: ${m.name}`);
    assert.equal(m.uname, '', `uname phải rỗng: ${m.name}`);
    assert.equal(m.gname, '', `gname phải rỗng: ${m.name}`);
    assert.equal(m.mode & 0o7000, 0, `không được có bit đặc biệt: ${m.name}`);
    assert.deepEqual(m.pax, {}, `không được còn pax header: ${m.name}`);
    assert.equal(m.name.startsWith('./'), false, `tên chưa chuẩn hóa: ${m.name}`);
    assert.equal(m.name.endsWith('/'), false, `tên còn dấu / cuối: ${m.name}`);
  }
}

test('kiem-goi.py: dựng lại gói sạch GNU_FORMAT, xóa pax/uid/gid/tên chưa chuẩn hóa và giữ mtime/linkname', hasPython, (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'kiem-goi-clean-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const inPath = join(tmp, 'in.tar.gz');
  const outPath = join(tmp, 'clean.tar.gz');

  execFileSync(
    pythonBin,
    [
      '-I',
      '-c',
      `
import io, sys, tarfile
with tarfile.open(sys.argv[1], mode='w:gz', format=tarfile.PAX_FORMAT) as tf:
    d = tarfile.TarInfo('.')
    d.type = tarfile.DIRTYPE
    d.mode = 0o755
    d.uid = 1000
    d.gid = 1000
    d.uname = 'evil'
    d.gname = 'evil'
    d.mtime = 1700000000
    tf.addfile(d)

    for name, content, mtime in [
        ('./apps/gateway/dist/index.js', b'v1', 1700000001),
        ('./apps/gateway/dist/config.js', b'export function loadConfig() { return {}; }\\n', 1700000002),
    ]:
        f = tarfile.TarInfo(name)
        f.type = tarfile.REGTYPE
        f.mode = 0o644
        f.uid = 1000
        f.gid = 1000
        f.uname = 'alice'
        f.gname = 'staff'
        f.mtime = mtime
        f.size = len(content)
        f.pax_headers = {'comment': 'drop-me'}
        tf.addfile(f, io.BytesIO(content))

    sym = tarfile.TarInfo('./apps/gateway/link.js')
    sym.type = tarfile.SYMTYPE
    sym.mode = 0o777
    sym.uid = 1000
    sym.gid = 1000
    sym.uname = 'alice'
    sym.gname = 'staff'
    sym.linkname = 'dist/index.js'
    sym.mtime = 1700000003
    tf.addfile(sym)
`,
      inPath,
    ],
    { stdio: 'pipe' }
  );

  const res = spawnSync(pythonBin, ['-I', checkerScript, inPath, join(tmp, 'no-drizzle'), outPath], {
    encoding: 'utf8',
    timeout: 15_000,
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);

  const info = inspectCleanArchive(pythonBin, outPath);
  assertCleanMetadata(info);

  const byName = Object.fromEntries(info.members.map((m) => [m.name, m]));
  assert.equal(byName['.']?.isdir, true);
  assert.equal(byName['apps/gateway/dist/index.js']?.mtime, 1700000001);
  assert.equal(byName['apps/gateway/dist/config.js']?.mtime, 1700000002);
  assert.equal(byName['apps/gateway/link.js']?.issym, true);
  assert.equal(byName['apps/gateway/link.js']?.linkname, 'dist/index.js');
});

test('kiem-goi.py: tấn công (a) tệp thường d/ và (b) header sai checksum không để lọt mục ẩn', hasPython, (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'kiem-goi-attacks-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const noDrizzle = join(tmp, 'no-drizzle');

  const attackA = join(tmp, 'attack-a.tar.gz');
  const cleanA = join(tmp, 'clean-a.tar.gz');
  buildAttackADirSlash(pythonBin, attackA, 'v2');
  const resA = spawnSync(pythonBin, ['-I', checkerScript, attackA, noDrizzle, cleanA], {
    encoding: 'utf8',
    timeout: 15_000,
  });
  if (resA.status === 0) {
    const infoA = inspectCleanArchive(pythonBin, cleanA);
    assertCleanMetadata(infoA);
    const namesA = infoA.members.map((m) => m.name);
    for (const forbidden of ['hidden.txt', 'd/hidden.txt', 'apps/gateway/hidden.txt', '.release.sha256', 'd/.release.sha256']) {
      assert.equal(namesA.includes(forbidden), false, `tấn công (a): lọt mục ${forbidden}`);
    }
    const dEntry = infoA.members.find((m) => m.name === 'd');
    if (dEntry) {
      assert.equal(dEntry.isreg, true, 'tấn công (a): mục d phải là tệp thường, không phải thư mục');
    }
  }

  const attackB = join(tmp, 'attack-b.tar.gz');
  const cleanB = join(tmp, 'clean-b.tar.gz');
  buildAttackBBadChecksum(pythonBin, attackB, 'v3');
  const resB = spawnSync(pythonBin, ['-I', checkerScript, attackB, noDrizzle, cleanB], {
    encoding: 'utf8',
    timeout: 15_000,
  });
  if (resB.status === 0) {
    const infoB = inspectCleanArchive(pythonBin, cleanB);
    assertCleanMetadata(infoB);
    const namesB = infoB.members.map((m) => m.name);
    for (const forbidden of ['apps/gateway/hidden.txt', '.release.sha256']) {
      assert.equal(namesB.includes(forbidden), false, `tấn công (b): lọt mục ${forbidden}`);
    }
  }
});

test('cap-nhat-tu-github.sh: không bao giờ giải nén mục ẩn từ tấn công lệch parser (a) và (b)', linux, (t) => {
  const f = fixture(t);
  const ok = f.run({ tag: 'thu-gh-1.1-11111111', entries: f.goodEntries('v1') });
  assert.equal(ok.status, 0, ok.stderr);
  const baseRelease = realpathSync(f.current);

  const attackAPath = join(f.tmp, 'attack-a.tar.gz');
  const bufA = buildAttackADirSlash('python3', attackAPath, 'v2');
  const shaA = createHash('sha256').update(bufA).digest('hex');
  const resA = f.runRaw({ tag: 'thu-gh-2.1-22222222', buf: bufA });
  if (resA.status === 0) {
    assert.equal(existsSync(join(f.current, 'apps/gateway/hidden.txt')), false);
    assert.equal(existsSync(join(f.current, 'd/hidden.txt')), false);
    assert.equal(existsSync(join(f.current, 'd/.release.sha256')), false);
    const dPath = join(f.current, 'd');
    if (existsSync(dPath)) {
      assert.equal(lstatSync(dPath).isFile(), true, 'tấn công (a): d phải là tệp thường');
    }
    const markerPath = join(f.current, '.release.sha256');
    assert.equal(lstatSync(markerPath).isFile(), true, 'tấn công (a): .release.sha256 phải là tệp thường');
    assert.equal(readFileSync(markerPath, 'utf8').includes(shaA), false, 'phải ghi SHA-256 của gói sạch, không phải gói thô');
  } else {
    assert.equal(realpathSync(f.current), baseRelease);
    assert.equal(f.version(), 'v1');
  }

  const prevRelease = realpathSync(f.current);
  const attackBPath = join(f.tmp, 'attack-b.tar.gz');
  const bufB = buildAttackBBadChecksum('python3', attackBPath, 'v3');
  const shaB = createHash('sha256').update(bufB).digest('hex');
  const resB = f.runRaw({ tag: 'thu-gh-3.1-33333333', buf: bufB });
  if (resB.status === 0) {
    assert.equal(existsSync(join(f.current, 'apps/gateway/hidden.txt')), false);
    const markerPath = join(f.current, '.release.sha256');
    assert.equal(lstatSync(markerPath).isFile(), true, 'tấn công (b): .release.sha256 phải là tệp thường');
    assert.equal(readFileSync(markerPath, 'utf8').includes(shaB), false, 'phải ghi SHA-256 của gói sạch, không phải gói thô');
  } else {
    assert.equal(realpathSync(f.current), prevRelease);
  }
});

function createXetFixture(t) {
  const tmp = mkdtempSync(join(tmpdir(), 'xet-trien-khai-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));

  const origin = join(tmp, 'origin.git');
  const repo = join(tmp, 'repo');
  const binDir = join(tmp, 'bin');
  const ghCalls = join(tmp, 'gh-calls.log');
  const ghData = join(tmp, 'gh-data.json');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(ghCalls, '');
  writeFileSync(ghData, JSON.stringify({ deployments: [], statuses: {} }));

  const git = (cwd, ...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
    }).trim();

  git(tmp, 'init', '--bare', origin);
  git(tmp, 'clone', origin, repo);
  git(repo, 'checkout', '-B', 'main');

  function commitFile(relPath, content, message) {
    const full = join(repo, relPath);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content);
    git(repo, 'add', relPath);
    git(repo, 'commit', '-m', message);
    return git(repo, 'rev-parse', 'HEAD');
  }

  function pushMain() {
    git(repo, 'push', 'origin', 'main');
  }

  const ghStub = join(binDir, 'gh');
  writeFileSync(
    ghStub,
    `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "${ghCalls}"
if [ "\${STUB_GH_FAIL:-0}" = "1" ]; then
  echo "simulated API error" >&2
  exit 1
fi
node -e '
  const fs = require("node:fs");
  const endpoint = process.argv[1] || "";
  const data = JSON.parse(fs.readFileSync(process.env.STUB_GH_DATA, "utf8"));
  if (endpoint.includes("/deployments?environment=")) {
    process.stdout.write(JSON.stringify(data.deployments));
    process.exit(0);
  }
  const m = endpoint.match(/\\/deployments\\/([^/]+)\\/statuses$/);
  if (m) {
    const list = data.statuses[m[1]];
    if (list === "ERROR") {
      console.error("simulated status error");
      process.exit(1);
    }
    process.stdout.write(JSON.stringify(list ?? []));
    process.exit(0);
  }
  console.error("unexpected endpoint:", endpoint);
  process.exit(1);
' "\${2:-}"
`,
    { mode: 0o755 }
  );

  function setGhData(obj) {
    writeFileSync(ghData, JSON.stringify(obj));
  }

  function runXet({ eventName = 'workflow_run', headSha, githubSha, extraEnv = {} }) {
    const outFile = join(tmp, `out-${Math.random().toString(16).slice(2)}.txt`);
    const sumFile = join(tmp, `sum-${Math.random().toString(16).slice(2)}.md`);
    writeFileSync(outFile, '');
    writeFileSync(sumFile, '');
    const res = spawnSync('bash', [xetScript], {
      cwd: repo,
      encoding: 'utf8',
      timeout: 15_000,
      env: {
        PATH: `${binDir}:${process.env.PATH}`,
        HOME: tmp,
        EVENT_NAME: eventName,
        HEAD_SHA: headSha ?? '',
        GITHUB_SHA: githubSha ?? headSha ?? '',
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_OUTPUT: outFile,
        GITHUB_STEP_SUMMARY: sumFile,
        GH_TOKEN: 'stub-token',
        STUB_GH_DATA: ghData,
        ...extraEnv,
      },
    });
    const output = readFileSync(outFile, 'utf8');
    const summary = readFileSync(sumFile, 'utf8');
    const chay = output.match(/^chay=(true|false)$/m)?.[1];
    return { ...res, output, summary, chay, ghCalls: readFileSync(ghCalls, 'utf8') };
  }

  return { repo, origin, commitFile, pushMain, setGhData, runXet, git };
}

test('xet-trien-khai.sh: đổi mã máy chủ => true, chỉ đổi docs => false', linux, (t) => {
  const f = createXetFixture(t);
  const c1 = f.commitFile('apps/gateway/src/a.ts', 'export const a = 1;\n', 'init');
  const c2 = f.commitFile('apps/gateway/src/a.ts', 'export const a = 2;\n', 'server change');
  f.pushMain();
  f.setGhData({
    deployments: [{ id: 101, sha: c1 }],
    statuses: { 101: [{ state: 'inactive' }, { state: 'success' }] },
  });

  const rServer = f.runXet({ headSha: c2 });
  assert.equal(rServer.status, 0, rServer.stderr || rServer.stdout);
  assert.equal(rServer.chay, 'true');
  assert.ok(rServer.summary.trim().length > 0);

  const c3 = f.commitFile('docs/note.md', 'hello\n', 'docs only');
  f.pushMain();
  f.setGhData({
    deployments: [{ id: 102, sha: c2 }],
    statuses: { 102: [{ state: 'success' }] },
  });

  const rDocs = f.runXet({ headSha: c3 });
  assert.equal(rDocs.status, 0, rDocs.stderr || rDocs.stdout);
  assert.equal(rDocs.chay, 'false');
  assert.ok(rDocs.summary.trim().length > 0);
});

test('xet-trien-khai.sh: lượt cũ (stale head) => false; workflow_dispatch => true không gọi gh', linux, (t) => {
  const f = createXetFixture(t);
  const c1 = f.commitFile('apps/gateway/src/a.ts', '1\n', 'c1');
  const c2 = f.commitFile('apps/gateway/src/a.ts', '2\n', 'c2');
  f.pushMain();

  // origin/main đã ở c2 nhưng headSha là c1
  const rStaleTip = f.runXet({ headSha: c1, githubSha: c1 });
  assert.equal(rStaleTip.status, 0, rStaleTip.stderr || rStaleTip.stdout);
  assert.equal(rStaleTip.chay, 'false');

  // headSha khác GITHUB_SHA
  const rMismatch = f.runXet({ headSha: c1, githubSha: c2 });
  assert.equal(rMismatch.status, 0, rMismatch.stderr || rMismatch.stdout);
  assert.equal(rMismatch.chay, 'false');

  // workflow_dispatch luôn true và không gọi gh
  const rDispatch = f.runXet({ eventName: 'workflow_dispatch', headSha: '', githubSha: '' });
  assert.equal(rDispatch.status, 0, rDispatch.stderr || rDispatch.stdout);
  assert.equal(rDispatch.chay, 'true');
  assert.equal(rDispatch.ghCalls.trim(), '');
});

test('xet-trien-khai.sh: chưa có deployment thì so HEAD^1; bỏ qua deployment chỉ lỗi; base thiếu => true; lỗi API phải fail', linux, (t) => {
  const f = createXetFixture(t);
  f.commitFile('apps/gateway/src/a.ts', '1\n', 'c1');
  const c2 = f.commitFile('docs/a.md', 'docs\n', 'c2 docs');
  f.pushMain();
  f.setGhData({ deployments: [], statuses: {} });

  const rNoDepDocs = f.runXet({ headSha: c2 });
  assert.equal(rNoDepDocs.status, 0, rNoDepDocs.stderr || rNoDepDocs.stdout);
  assert.equal(rNoDepDocs.chay, 'false');

  const c3 = f.commitFile('apps/gateway/src/b.ts', '2\n', 'c3 server');
  f.pushMain();

  const rNoDepServer = f.runXet({ headSha: c3 });
  assert.equal(rNoDepServer.status, 0, rNoDepServer.stderr || rNoDepServer.stdout);
  assert.equal(rNoDepServer.chay, 'true');

  // Deployment mới nhất chỉ có failure => bỏ qua, lùi về HEAD^1 (c4 chỉ đổi docs => false)
  const c4 = f.commitFile('docs/b.md', 'more docs\n', 'c4 docs');
  f.pushMain();
  f.setGhData({
    deployments: [{ id: 201, sha: c2 }],
    statuses: { 201: [{ state: 'failure' }, { state: 'error' }] },
  });

  const rFailedOnly = f.runXet({ headSha: c4 });
  assert.equal(rFailedOnly.status, 0, rFailedOnly.stderr || rFailedOnly.stdout);
  assert.equal(rFailedOnly.chay, 'false');

  // Deployment cũ thành công ở c2, mới lỗi ở c4 => vẫn so với c2 (có thay đổi b.ts => true)
  f.setGhData({
    deployments: [
      { id: 202, sha: c4 },
      { id: 201, sha: c2 },
    ],
    statuses: {
      202: [{ state: 'failure' }],
      201: [{ state: 'success' }],
    },
  });
  const rSkipFailed = f.runXet({ headSha: c4 });
  assert.equal(rSkipFailed.status, 0, rSkipFailed.stderr || rSkipFailed.stdout);
  assert.equal(rSkipFailed.chay, 'true');

  // Mốc base không có trong lịch sử git => true
  f.setGhData({
    deployments: [{ id: 203, sha: 'f'.repeat(40) }],
    statuses: { 203: [{ state: 'success' }] },
  });
  const rMissingBase = f.runXet({ headSha: c4 });
  assert.equal(rMissingBase.status, 0, rMissingBase.stderr || rMissingBase.stdout);
  assert.equal(rMissingBase.chay, 'true');

  // Lỗi GitHub API phải làm job đỏ
  const rApiErr = f.runXet({ headSha: c4, extraEnv: { STUB_GH_FAIL: '1' } });
  assert.notEqual(rApiErr.status, 0);
});

test('xet-trien-khai.sh: chỉ đổi test, README, *.test.*, *.md và chính xet-trien-khai.sh => false; kèm mã máy chủ => true', linux, (t) => {
  const f = createXetFixture(t);
  const base = f.commitFile('apps/gateway/src/a.ts', 'export const a = 1;\n', 'init');
  f.pushMain();

  const writeAndStage = (relPath, content) => {
    const full = join(f.repo, relPath);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content);
    f.git(f.repo, 'add', relPath);
  };

  // Một commit chỉ chạm thư mục test, tệp *.test.*, tệp *.md/README và chính xet-trien-khai.sh
  writeAndStage('apps/gateway/test/helper.mjs', 'export const h = 1;\n');
  writeAndStage('apps/gateway/test/sub/case.test.mjs', 'export const t = 1;\n');
  writeAndStage('packages/shared/test/sm2.mjs', 'export const s = 1;\n');
  writeAndStage('packages/shared/test/sub/edge.ts', 'export const e = 1;\n');
  writeAndStage('apps/gateway/src/foo.test.ts', 'export const ft = 1;\n');
  writeAndStage('packages/contracts/src/bar.test.js', 'export const bt = 1;\n');
  writeAndStage('deploy/azure/README.md', '# readme\n');
  writeAndStage('apps/gateway/README.md', '# gateway\n');
  writeAndStage('deploy/azure/xet-trien-khai.sh', '#!/usr/bin/env bash\n# ci only\n');
  f.git(f.repo, 'commit', '-m', 'tests, readme and xet script only');
  const cIgnored = f.git(f.repo, 'rev-parse', 'HEAD');
  f.pushMain();
  f.setGhData({
    deployments: [{ id: 301, sha: base }],
    statuses: { 301: [{ state: 'success' }] },
  });

  const rIgnored = f.runXet({ headSha: cIgnored });
  assert.equal(rIgnored.status, 0, rIgnored.stderr || rIgnored.stdout);
  assert.equal(rIgnored.chay, 'false');
  assert.ok(rIgnored.summary.trim().length > 0);

  // Thư mục src/test (không phải packages/*/test) không bị loại trừ
  const cNonExcluded = f.commitFile('packages/shared/src/test/helper.ts', 'export const real = 1;\n', 'non-excluded src/test');
  f.pushMain();
  f.setGhData({
    deployments: [{ id: 302, sha: cIgnored }],
    statuses: { 302: [{ state: 'success' }] },
  });

  const rNonExcluded = f.runXet({ headSha: cNonExcluded });
  assert.equal(rNonExcluded.status, 0, rNonExcluded.stderr || rNonExcluded.stdout);
  assert.equal(rNonExcluded.chay, 'true');

  // Commit vừa chạm tệp loại trừ vừa chạm mã máy chủ vẫn phải => true
  writeAndStage('apps/gateway/test/another.mjs', 'export const h = 2;\n');
  writeAndStage('deploy/azure/README.md', '# readme 2\n');
  writeAndStage('apps/gateway/src/a.ts', 'export const a = 2;\n');
  f.git(f.repo, 'commit', '-m', 'mixed ignored and server change');
  const cMixed = f.git(f.repo, 'rev-parse', 'HEAD');
  f.pushMain();
  f.setGhData({
    deployments: [{ id: 303, sha: cNonExcluded }],
    statuses: { 303: [{ state: 'success' }] },
  });

  const rMixed = f.runXet({ headSha: cMixed });
  assert.equal(rMixed.status, 0, rMixed.stderr || rMixed.stdout);
  assert.equal(rMixed.chay, 'true');
});
