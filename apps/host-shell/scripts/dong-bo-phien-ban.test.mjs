import test from 'node:test';
import assert from 'node:assert/strict';
import { rejectReason } from '../../../tools/van-hanh/dong-bo-phien-ban.mjs';

const ch = (b) => ({ latestBuild: b, latestVersion: '1.0.1', minBuild: 0 });
const good = () => ({ web: ch(2), play: ch(0), apk: { ...ch(2), apkFile: { url: 'https://becutit.me/apk/a.apk', sha256: 'b'.repeat(64), sizeBytes: 9 } } });

test('dong-bo-phien-ban: nhận bản hợp lệ, từ chối bản lùi, sai host, sai mã băm, đổi minBuild', () => {
  assert.equal(rejectReason(good(), null, 'becutit.me'), null);
  assert.equal(rejectReason(good(), good(), 'becutit.me'), null);
  assert.match(rejectReason(good(), { ...good(), apk: ch(3) }, 'becutit.me'), /lùi/);
  const host = good(); host.apk.apkFile.url = 'https://becutit.me.evil.test/a.apk';
  assert.match(rejectReason(host, null, 'becutit.me'), /host/);
  const sha = good(); sha.apk.apkFile.sha256 = 'x';
  assert.match(rejectReason(sha, null, 'becutit.me'), /băm/);
  const min = good(); min.web.minBuild = 1;
  assert.match(rejectReason(min, null, 'becutit.me'), /minBuild/);
  assert.match(rejectReason({}, null, 'becutit.me'), /web/);
});
