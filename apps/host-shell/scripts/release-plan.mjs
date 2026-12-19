/**
 * Tính phiên bản kế tiếp và ghi app-versions.json cho luồng tự phát hành (.github/workflows/phat-hanh.yml).
 *   node scripts/release-plan.mjs plan --live <app-versions.json đang chạy>      -> in phiên bản, ghi vào package.json
 *   node scripts/release-plan.mjs metadata --live <…> --manifest <apk-release.json> --out <…>
 * minBuild luôn giữ nguyên: ép cập nhật là việc người làm, không tự động.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { versionToBuild } from './version.mjs';

/** Số lớn hơn giữa package.json và (bản đang phát hành + 1) */
export function nextVersion(pkgVersion, liveVersion) {
  if (versionToBuild(pkgVersion) > versionToBuild(liveVersion)) return pkgVersion;
  let [x, y, z] = liveVersion.split('.').map(Number);
  if (++z > 999) [y, z] = [y + 1, 0];
  if (y > 999) [x, y] = [x + 1, 0];
  const next = `${x}.${y}.${z}`;
  versionToBuild(next);
  return next;
}

export function nextMetadata(live, manifest) {
  const latestBuild = versionToBuild(manifest.version);
  if (latestBuild <= live.apk.latestBuild) throw new Error(`Phiên bản ${manifest.version} không mới hơn bản đang phát hành.`);
  const common = { latestBuild, latestVersion: manifest.version, notes: null };
  return {
    ...live,
    web: { ...live.web, ...common },
    apk: {
      ...live.apk,
      ...common,
      downloadUrl: new URL('/tai-apk', manifest.url).href,
      apkFile: { url: manifest.url, sha256: manifest.sha256, sizeBytes: manifest.bytes }
    }
  };
}

if (import.meta.main) {
  const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
  const { values: a, positionals: [cmd] } = parseArgs({
    allowPositionals: true,
    options: { live: { type: 'string' }, manifest: { type: 'string' }, out: { type: 'string' } }
  });
  const live = json(a.live);
  if (cmd === 'plan') {
    const file = new URL('../package.json', import.meta.url);
    const text = readFileSync(file, 'utf8');
    const pkg = JSON.parse(text);
    const version = nextVersion(pkg.version, live.apk.latestVersion);
    writeFileSync(file, text.replace(`"version": "${pkg.version}"`, `"version": "${version}"`));
    console.log(version);
  } else if (cmd === 'metadata') {
    writeFileSync(a.out, JSON.stringify(nextMetadata(live, json(a.manifest)), null, 2) + '\n');
  } else throw new Error('Cần lệnh plan hoặc metadata.');
}
