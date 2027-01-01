import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Repack from '@callstack/repack';
import rspackPkg from '@rspack/core';

const { rspack } = rspackPkg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const localNodeModules = path.resolve(__dirname, 'node_modules');

/**
 * Rspack configuration enhanced with Re.Pack defaults for React Native.
 *
 * Learn about Rspack configuration: https://rspack.rs/config/
 * Learn about Re.Pack configuration: https://re-pack.dev/docs/guides/configuration
 */

/** Dùng exports của workspace. Checkout riêng của mobile có thể chưa có dist. */
function workspaceAliases(names) {
  const aliases = {};
  for (const name of names) {
    const dir = path.resolve(__dirname, '../../packages', name);
    const { exports: map } = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
    for (const [subpath, target] of Object.entries(map)) {
      const file = typeof target === 'string' ? target : (target.import ?? target.default);
      const built = path.join(dir, file);
      const source = path.join(dir, file.replace(/^\.\/dist\//, './src/').replace(/\.js$/, '.ts'));
      aliases[`@vietlearning/${name}${subpath.slice(1)}$`] = existsSync(source) ? source : built;
    }
  }
  return aliases;
}

export default Repack.defineRspackConfig({
  context: __dirname,
  entry: './index.js',
  resolve: {
    ...Repack.getResolveOptions({ enablePackageExports: true }),
    // Luôn resolve dependency của app từ apps/mobile/node_modules (không leo lên node_modules gốc).
    modules: [localNodeModules],
    extensionAlias: { ".js": [".js", ".ts"] },
    // Sinh từ "exports" của từng gói dùng chung: main thêm subpath mới thì không phải sửa tay.
    alias: workspaceAliases(['api-client', 'contracts', 'shared']),
  },
  module: {
    rules: [
      {
        test: /\.[cm]?[jt]sx?$/,
        type: 'javascript/auto',
        use: {
          loader: '@callstack/repack/babel-swc-loader',
          parallel: true,
          options: {},
        },
      },
      ...Repack.getAssetTransformRules(),
    ],
  },
  plugins: [
    new rspack.DefinePlugin({
      // DSN công khai chỉ gửi lỗi, nhúng lúc dựng; mặc định chuỗi rỗng (dev/test/CI thường).
      'process.env.CUTIT_SENTRY_DSN': JSON.stringify((process.env.CUTIT_SENTRY_DSN ?? '').trim()),
    }),
    new Repack.RepackPlugin(),
    new Repack.plugins.ModuleFederationPluginV2({
      name: 'host',
      remotes: {
        // 'dynamic': URL do ScriptManager resolver trong src/remote/setupRemote.ts quyết định.
        exercise: 'exercise@dynamic',
      },
      shared: {
        react: {
          singleton: true,
          eager: true,
        },
        'react-native': {
          singleton: true,
          eager: true,
        },
      },
      dts: false,
      manifest: false,
    }),
  ],
});
