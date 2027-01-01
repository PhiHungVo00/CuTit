const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const rnPreset = require('@react-native/jest-preset');

function workspaceAliases(names) {
  const aliases = {};
  for (const name of names) {
    const dir = path.resolve(__dirname, '../../packages', name);
    const { exports: map } = JSON.parse(
      readFileSync(path.join(dir, 'package.json'), 'utf8'),
    );
    for (const [subpath, target] of Object.entries(map)) {
      const file =
        typeof target === 'string' ? target : (target.import ?? target.default);
      const built = path.join(dir, file);
      const source = path.join(
        dir,
        file.replace(/^\.\/dist\//, './src/').replace(/\.js$/, '.ts'),
      );
      aliases[`^@vietlearning/${name}${subpath.slice(1)}$`] = existsSync(built)
        ? built
        : source;
    }
  }
  return aliases;
}

module.exports = {
  ...rnPreset,
  setupFiles: [...rnPreset.setupFiles, path.resolve(__dirname, 'jest.setup.js')],
  moduleDirectories: ['node_modules', path.resolve(__dirname, 'node_modules')],
  moduleNameMapper: {
    ...rnPreset.moduleNameMapper,
    '^@babel/runtime($|/.*)': `${path.resolve(__dirname, 'node_modules/@babel/runtime')}$1`,
    '^zod$': path.resolve(__dirname, 'node_modules/zod'),
    ...workspaceAliases(['api-client', 'contracts', 'shared']),
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-native-async-storage)/)',
  ],
  testPathIgnorePatterns: ['/node_modules/', '/android/', '/ios/'],
  testMatch: ['**/__tests__/**/*.test.[jt]s?(x)'],
};
