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

test('workflow cap-nhat-may-chu-thu.yml: chỉ chạy tay trên main, environment/secret chỉ ở job triển khai, ghim SHA', () => {
  const raw = read('.github/workflows/cap-nhat-may-chu-thu.yml');
  const yml = stripComments(raw);

  // Trigger chỉ có workflow_dispatch
  const onMatch = yml.match(/^on:\r?\n([\s\S]*?)^permissions:/m);
  assert.ok(onMatch, 'thiếu khối on:');
  assert.match(onMatch[1], /\bworkflow_dispatch:/);
  assert.doesNotMatch(onMatch[1], /\b(push|pull_request|schedule|workflow_run)\s*:/);

  // Quyền chỉ đọc & concurrency không hủy lượt đang chạy
  assert.match(yml, /^permissions:\r?\n\s+contents:\s*read\b/m);
  assert.doesNotMatch(yml, /^permissions:[\s\S]*?write/m);
  assert.match(yml, /group:\s*cap-nhat-may-chu-thu/);
  assert.match(yml, /cancel-in-progress:\s*false/);

  // Tách 3 job theo tiêu đề cấp 2 dưới jobs:
  const jobsPart = yml.split(/^jobs:\r?\n/m)[1];
  assert.ok(jobsPart, 'thiếu khối jobs:');
  const jobDongGoi = jobsPart.match(/^  dong-goi:\r?\n([\s\S]*?)^  trien-khai:/m)?.[1];
  const jobTrienKhai = jobsPart.match(/^  trien-khai:\r?\n([\s\S]*?)^  kiem:/m)?.[1];
  const jobKiem = jobsPart.match(/^  kiem:\r?\n([\s\S]*)/m)?.[1];
  assert.ok(jobDongGoi && jobTrienKhai && jobKiem, 'thiếu một trong 3 job dong-goi / trien-khai / kiem');

  for (const [name, body] of [['dong-goi', jobDongGoi], ['trien-khai', jobTrienKhai], ['kiem', jobKiem]]) {
    assert.match(body, /if:\s*github\.ref == 'refs\/heads\/main'/, `job ${name} thiếu điều kiện nhánh main`);
  }

  // environment và secrets chỉ nằm trong job trien-khai
  assert.doesNotMatch(jobDongGoi, /\benvironment:/);
  assert.doesNotMatch(jobDongGoi, /\bsecrets\./);
  assert.doesNotMatch(jobKiem, /\benvironment:/);
  assert.doesNotMatch(jobKiem, /\bsecrets\./);
  assert.match(jobTrienKhai, /\benvironment:\s*may-chu-thu\b/);
  const secretRefs = [...yml.matchAll(/\bsecrets\.([A-Za-z0-9_]+)/g)].map((m) => m[1]);
  assert.deepEqual(secretRefs, ['MAY_CHU_THU_SSH_KEY']);

  // Mọi uses: phải ghim SHA 40 ký tự hex
  const usesList = [...yml.matchAll(/uses:\s*([^\s]+)/g)].map((m) => m[1]);
  assert.ok(usesList.length >= 4, 'thiếu bước uses:');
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
