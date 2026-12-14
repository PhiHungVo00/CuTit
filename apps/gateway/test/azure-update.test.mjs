import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Tất cả đường dẫn đều ở thư mục tạm; không dùng mạng, systemd, sudo hay khóa.
const script = fileURLToPath(new URL('../../../deploy/azure/update.sh', import.meta.url));
const linux = { skip: process.platform !== 'linux' };
function fixture(t) {
  const tmp = mkdtempSync(join(tmpdir(), 'azure-update-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const root = join(tmp, 'server');
  const current = join(root, 'current');
  const repo = join(tmp, 'repo');
  const health = join(tmp, 'health');
  writeFileSync(health, 'healthy');
  function pack(tag, version = tag, badHash = false) {
    const src = join(tmp, 'src');
    mkdirSync(join(src, 'apps/gateway/dist'), { recursive: true });
    writeFileSync(join(src, 'apps/gateway/dist/index.js'), version);
    const dir = join(repo, tag);
    mkdirSync(dir, { recursive: true });
    const name = 'gateway-' + tag + '.tar.gz';
    const file = join(dir, name);
    execFileSync('tar', ['-czf', file, '-C', src, '.']);
    const sha = createHash('sha256').update(readFileSync(file)).digest('hex');
    writeFileSync(file + '.sha256', (badHash ? '0'.repeat(64) : sha) + '  ' + name + '\n');
  }
  function update(tag, status = 0, healthy = true) {
    const result = spawnSync('bash', [script, tag], {
      timeout: 10_000,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH, HOME: tmp,
        BECUTIT_ROOT: root, BECUTIT_SKIP_SYSTEMCTL: '1',
        BECUTIT_RELEASE_BASE_URL: pathToFileURL(repo).href,
        BECUTIT_HEALTH_URL: pathToFileURL(healthy ? health : health + '-absent').href,
        BECUTIT_HEALTH_WAIT_SEC: '1'
      }
    });
    assert.equal(result.status, status, result.stderr || result.error?.message);
  }
  return { current, pack, update, version: () => readFileSync(join(current, 'apps/gateway/dist/index.js'), 'utf8') };
}

test('nâng cấp, đảo bản, sai SHA, không có tag và health lỗi đều giữ đúng bản', linux, (t) => {
  const { current, pack, update, version } = fixture(t);
  pack('v1'); pack('v2'); pack('bad', 'sai', true);
  update('v1'); assert.equal(version(), 'v1');
  update('v2'); assert.equal(version(), 'v2');
  update('v1'); assert.equal(version(), 'v1');
  const original = realpathSync(current);
  update('bad', 1); assert.equal(version(), 'v1');
  update('missing', 1); assert.equal(version(), 'v1');
  update('v2', 1, false);
  assert.equal(realpathSync(current), original);
  assert.equal(version(), 'v1');
});

test('thử lại cùng tag không ghi đè bản đang chạy bằng gói khác', linux, (t) => {
  const { pack, update, version } = fixture(t);
  pack('same', 'gốc'); update('same'); update('same');
  pack('same', 'khác'); update('same', 1);
  assert.equal(version(), 'gốc');
});

test('lần cài đầu không qua kiểm tra sức khỏe: không để current trỏ tới bản lỗi', linux, (t) => {
  const { current, pack, update } = fixture(t);
  pack('v1'); update('v1', 1, false);
  assert.equal(existsSync(current), false);
});
