import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Repack from '@callstack/repack';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const localNodeModules = path.resolve(__dirname, 'node_modules');

// Rspack build mode production (thay process.env.NODE_ENV thành 'production'
// trong bundle), nên Babel/SWC cũng phải biên dịch JSX ở chế độ production.
// Nếu không, preset RN thấy NODE_ENV trống -> JSX development -> gọi jsxDEV,
// trong khi react/jsx-dev-runtime bản production có jsxDEV = undefined.
// Phải đặt trước khi loader đọc babel config.
process.env.BABEL_ENV = 'production';

/**
 * Cấu hình build remote "exercise" (Module Federation 2, Re.Pack 5.5.1).
 *
 * Remote không có entry app riêng: MF2 tự tạo container entry `exercise` và
 * chunk exposed `./Exercise` -> `remote/Exercise.tsx`.
 * Tên tệp đều có tiền tố `exercise.` để không đụng host (index.bundle).
 */
export default Repack.defineRspackConfig({
  name: 'android',
  context: __dirname,
  entry: {},
  mode: 'production',
  target: false,
  resolve: {
    ...Repack.getResolveOptions({ enablePackageExports: true }),
    modules: [localNodeModules],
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
  output: {
    path: path.resolve(__dirname, 'build/remote'),
    filename: 'exercise.container.bundle',
    chunkFilename: 'exercise.[name].chunk.bundle',
    publicPath: 'noop:///',
    uniqueName: 'exercise',
    clean: true,
    hashFunction: 'xxhash64',
  },
  optimization: {
    chunkIds: 'named',
    minimize: true,
  },
  plugins: [
    new Repack.plugins.ModuleFederationPluginV2({
      name: 'exercise',
      filename: 'exercise.container.bundle',
      exposes: {
        './Exercise': './remote/Exercise.tsx',
      },
      shared: {
        react: {
          singleton: true,
          eager: false,
          import: false,
        },
        'react-native': {
          singleton: true,
          eager: false,
          import: false,
        },
      },
      dts: false,
      manifest: false,
    }),
    new Repack.RepackPlugin({
      platform: 'android',
      logger: { console: true },
    }),
  ],
});
