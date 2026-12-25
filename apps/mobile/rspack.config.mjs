import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Repack from '@callstack/repack';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const apiClientDist = path.resolve(__dirname, '../../packages/api-client/dist');
const contractsDist = path.resolve(__dirname, '../../packages/contracts/dist');
const localNodeModules = path.resolve(__dirname, 'node_modules');

/**
 * Rspack configuration enhanced with Re.Pack defaults for React Native.
 *
 * Learn about Rspack configuration: https://rspack.rs/config/
 * Learn about Re.Pack configuration: https://re-pack.dev/docs/guides/configuration
 */

export default Repack.defineRspackConfig({
  context: __dirname,
  entry: './index.js',
  resolve: {
    ...Repack.getResolveOptions({ enablePackageExports: true }),
    // Luôn resolve dependency của app từ apps/mobile/node_modules (không leo lên node_modules gốc).
    modules: [localNodeModules],
    alias: {
      '@vietlearning/api-client$': path.join(apiClientDist, 'index.js'),
      '@vietlearning/api-client/session$': path.join(apiClientDist, 'session.js'),
      '@vietlearning/api-client/feedback$': path.join(apiClientDist, 'feedback.js'),
      '@vietlearning/api-client/social$': path.join(apiClientDist, 'social/index.js'),
      '@vietlearning/api-client/verifiedXp$': path.join(apiClientDist, 'verifiedXp.js'),
      '@vietlearning/api-client/diligence$': path.join(apiClientDist, 'diligence.js'),
      '@vietlearning/api-client/avatar$': path.join(apiClientDist, 'avatar.js'),
      '@vietlearning/api-client/config$': path.join(apiClientDist, 'config.js'),
      '@vietlearning/api-client/admin$': path.join(apiClientDist, 'admin.js'),
      '@vietlearning/contracts$': path.join(contractsDist, 'index.js'),
      '@vietlearning/contracts/api$': path.join(contractsDist, 'api/index.js'),
      '@vietlearning/contracts/api/private-event-sharing$': path.join(contractsDist, 'api/privateEventSharing.js'),
      '@vietlearning/contracts/api/private-event$': path.join(contractsDist, 'api/privateEvent.js'),
      '@vietlearning/contracts/api/friend-challenge$': path.join(contractsDist, 'api/friendChallenge.js'),
      '@vietlearning/contracts/api/verifiedXp$': path.join(contractsDist, 'api/verifiedXp.js'),
      '@vietlearning/contracts/api/diligence$': path.join(contractsDist, 'api/diligence.js'),
      '@vietlearning/contracts/api/avatar$': path.join(contractsDist, 'api/avatar.js'),
      '@vietlearning/contracts/api/content-import$': path.join(contractsDist, 'api/content-import.js'),
      '@vietlearning/contracts/course$': path.join(contractsDist, 'course/index.js'),
      '@vietlearning/contracts/a8$': path.join(contractsDist, 'a8/sentenceOrder.js'),
      '@vietlearning/contracts/db$': path.join(contractsDist, 'db/schema.js'),
    },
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
