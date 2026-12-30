import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import rspackPkg from '@rspack/core';
import remoteConfig from '../rspack.remote.config.mjs';

const { rspack } = rspackPkg;

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, '..');
const platform = process.env.CUTIT_REMOTE_PLATFORM ?? 'android';
const outDir = path.resolve(rootDir, platform === 'ios' ? 'build/remote-ios' : 'build/remote');
const iosApp = process.env.CUTIT_REMOTE_ASSETS_DIR;
if (platform === 'ios' && (!iosApp || !path.isAbsolute(iosApp) || !iosApp.endsWith('.app'))) {
  throw new Error('iOS remote requires an absolute .app bundle destination from Xcode.');
}
const assetsDir = platform === 'ios' ? iosApp : path.resolve(rootDir, 'android/app/src/main/assets');
const PREFIX = 'exercise.';

async function main() {
  const compiler = rspack(remoteConfig);

  const stats = await new Promise((resolve, reject) => {
    compiler.run((error, result) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(result);
    });
  });

  await new Promise(resolve => {
    compiler.close(() => resolve());
  });

  if (!stats) {
    throw new Error('rspack không trả về stats');
  }

  if (stats.hasErrors()) {
    console.error(
      stats.toString({
        colors: false,
        all: false,
        errors: true,
        errorDetails: true,
      }),
    );
    process.exitCode = 1;
    return;
  }

  console.log(
    stats.toString({
      colors: true,
      all: false,
      assets: true,
      warnings: true,
    }),
  );

  const generated = await fs.readdir(outDir);
  const bundles = generated
    .filter(
      name => name.startsWith(PREFIX) && name.endsWith('.bundle'),
    )
    .sort();

  if (bundles.length === 0) {
    throw new Error(
      `Không tìm thấy bundle remote nào (${PREFIX}*.bundle) trong ${outDir}`,
    );
  }

  await fs.mkdir(assetsDir, { recursive: true });

  // Xoá bundle remote cũ để tránh sót chunk từ lần build trước.
  const existing = await fs.readdir(assetsDir);
  for (const name of existing) {
    if (name.startsWith(PREFIX) && name.endsWith('.bundle')) {
      await fs.rm(path.join(assetsDir, name), { force: true });
    }
  }

  for (const name of bundles) {
    await fs.copyFile(
      path.join(outDir, name),
      path.join(assetsDir, name),
    );
  }

  console.log(
    `[bundle-remote] đã chép ${bundles.length} tệp vào ${path.relative(
      rootDir,
      assetsDir,
    )}: ${bundles.join(', ')}`,
  );
}

main().catch(error => {
  console.error('[bundle-remote] lỗi:', error);
  process.exitCode = 1;
});
